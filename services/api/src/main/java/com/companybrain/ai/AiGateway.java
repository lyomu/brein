package com.companybrain.ai;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * The one way in for every AI call in the product. A feature names a capability; the gateway picks
 * the provider and model from settings, drops providers the workspace does not allow, tries the
 * next model when one is briefly unavailable, and records every attempt for usage metering.
 *
 * <p>Calls must not run inside a database transaction (a slow model would hold a connection); the
 * gateway refuses if one is open. Permission checks on anything put into a prompt are the caller's
 * job and happen first (ADR 0004): the gateway never reads workspace content.
 */
@Service
public class AiGateway {
  private static final Logger log = LoggerFactory.getLogger(AiGateway.class);
  static final String DEFAULT_ROUTE = "default";

  /** Who the call is for. Capture it on the request thread before handing work to another thread. */
  public record Caller(UUID tenantId, @Nullable UUID membershipId) {
    /** The signed-in person of this request. */
    public static Caller current() {
      var user = CurrentUser.require();
      if (!user.isTenantUser()) throw ApiException.forbidden("AI is available to workspace members only.");
      return new Caller(user.tenantId(), user.membershipId());
    }
  }

  /** Whether AI can be used by this workspace right now, and with what. */
  public record Availability(boolean available, List<String> providers, @Nullable Set<String> allowedProviders) {}

  private record Target(String provider, String model) {
    String label() {
      return provider + ":" + model;
    }
  }

  private final AiProperties props;
  private final AiProviders providers;
  private final AiPolicy policy;
  private final AiUsage usage;
  private final AiBudget budget;
  private final com.companybrain.tenancy.Entitlements entitlements;
  private final com.companybrain.tenancy.Pauses pauses;
  private final AiFeatures features;
  private final AiLimits limits;

  AiGateway(AiProperties props, AiProviders providers, AiPolicy policy, AiUsage usage, AiBudget budget, com.companybrain.tenancy.Entitlements entitlements,
      com.companybrain.tenancy.Pauses pauses, AiFeatures features, AiLimits limits) {
    this.pauses = pauses;
    this.features = features;
    this.limits = limits;
    this.budget = budget;
    this.entitlements = entitlements;
    this.props = props;
    this.providers = providers;
    this.policy = policy;
    this.usage = usage;
  }

  /** Asks for an answer on behalf of the signed-in person. */
  public AiResponse complete(AiRequest request) {
    return run(Caller.current(), request, null);
  }

  public AiResponse complete(Caller caller, AiRequest request) {
    return run(caller, request, null);
  }

  /** Like {@link #complete} but hands answer text to {@code onText} as it is written. */
  public AiResponse stream(AiRequest request, Consumer<String> onText) {
    return run(Caller.current(), request, onText);
  }

  public AiResponse stream(Caller caller, AiRequest request, Consumer<String> onText) {
    return run(caller, request, onText);
  }

  /** What the signed-in workspace can use; for the UI to show or hide AI features. */
  public Availability availability() {
    Set<String> allowed = policy.allowedProviders().orElse(null);
    var usable = new ArrayList<String>();
    for (String id : providers.ids()) {
      if (allowed == null || allowed.contains(id)) usable.add(id);
    }
    return new Availability(!usable.isEmpty() && hasRoute(usable), usable, allowed);
  }

  private boolean hasRoute(List<String> usable) {
    return props.routes().values().stream().flatMap(List::stream).map(AiGateway::target)
        .anyMatch(t -> t != null && usable.contains(t.provider()));
  }

  // --- Running a call ---

  private AiResponse run(Caller caller, AiRequest request, @Nullable Consumer<String> onText) {
    if (TransactionSynchronizationManager.isActualTransactionActive()) {
      throw new IllegalStateException("AI calls must not run inside a database transaction.");
    }
    return TenantContext.callAs(caller.tenantId(), () -> {
      var sized = request.maxTokens() > 0 ? request : new AiRequest(request.capability(), request.feature(), request.system(),
          request.messages(), request.tools(), props.maxTokens(), request.agentId());
      var route = route(request.capability());
      // Paused by the platform team for this workspace or for everyone (ADR 0041, stage 4): a clear answer, not an error.
      if (pauses.aiPaused(caller.tenantId())) {
        record(caller, request, route.isEmpty() ? new Target("none", "") : route.getFirst(), AiResponse.Usage.NONE, 0, "blocked", "paused");
        throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ai_paused", "AI is paused for this workspace for now. Everything else works as usual. Try again later.");
      }
      // The person's AI ability or the guest switch, then the feature's switch (AC-1, AC-3).
      var refused = features.refusal(caller.membershipId(), request.feature());
      if (refused.isPresent()) {
        record(caller, request, route.isEmpty() ? new Target("none", "") : route.getFirst(), AiResponse.Usage.NONE, 0, "blocked", refused.get().code());
        throw refused.get();
      }
      Set<String> allowed = policy.allowedProviders().orElse(null);
      var targets = new ArrayList<Target>();
      boolean configured = false;
      boolean switchedOff = false;
      for (Target t : route) {
        if (providers.get(t.provider()).isEmpty()) continue;
        configured = true;
        // A model switched off everywhere by the platform team is skipped; the next one in the route takes over.
        if (entitlements.modelOff(t.provider(), t.model())) {
          switchedOff = true;
          continue;
        }
        if (allowed == null || allowed.contains(t.provider())) targets.add(t);
      }
      if (targets.isEmpty() && switchedOff) {
        record(caller, request, route.getFirst(), AiResponse.Usage.NONE, 0, "blocked", "model_off");
        throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ai_model_off", "This AI model is switched off for now. Try again later.");
      }
      if (targets.isEmpty()) {
        String code = configured ? "ai_blocked_by_policy" : "ai_not_configured";
        var first = route.isEmpty() ? new Target("none", "") : route.getFirst();
        record(caller, request, first, AiResponse.Usage.NONE, 0, "blocked", code);
        throw configured
            ? new ApiException(HttpStatus.FORBIDDEN, code, "This workspace has not approved any provider that can do this.")
            : new ApiException(HttpStatus.SERVICE_UNAVAILABLE, code, "AI is not set up yet. Ask an admin to connect a model.");
      }

      if (budget.allowanceReached()) {
        record(caller, request, targets.getFirst(), AiResponse.Usage.NONE, 0, "blocked", "allowance_reached");
        throw new ApiException(HttpStatus.FORBIDDEN, "ai_allowance_reached", "This workspace has used the AI included in its plan this month. An owner can change the plan.");
      }
      if (budget.blocked()) {
        record(caller, request, targets.getFirst(), AiResponse.Usage.NONE, 0, "blocked", "budget_reached");
        throw new ApiException(HttpStatus.FORBIDDEN, "ai_budget_reached", "This workspace has used its AI budget for the month. An admin can raise it.");
      }
      // The person's and the agent's own monthly limits (AC-2): the strictest limit wins.
      var overLimit = limits.refusal(caller.membershipId(), request.agentId());
      if (overLimit.isPresent()) {
        record(caller, request, targets.getFirst(), AiResponse.Usage.NONE, 0, "blocked", overLimit.get().code());
        throw overLimit.get();
      }
      try (var hold = limits.limited(caller.membershipId(), request.agentId())
          ? limits.hold(caller.tenantId(), caller.membershipId(), request.agentId()) : (AiLimits.Hold) () -> { }) {
        return attempt(caller, request, sized, targets, onText);
      }
    });
  }

  private AiResponse attempt(Caller caller, AiRequest request, AiRequest sized, List<Target> targets, @Nullable Consumer<String> onText) {
      AiProviderException last = null;
      boolean[] sentText = {false};
      for (Target t : targets) {
        long started = System.nanoTime();
        try {
          var provider = providers.get(t.provider()).orElseThrow();
          AiResponse response = onText == null
              ? provider.complete(t.model(), sized)
              : provider.stream(t.model(), sized, text -> {
                sentText[0] = true;
                onText.accept(text);
              });
          // A refusal is a normal answer, not a failure; it is noted so it can be counted.
          record(caller, request, new Target(t.provider(), response.model()), response.usage(), elapsedMs(started), "ok",
              response.refused() ? "refusal" : null);
          try {
            budget.afterCall();
          } catch (RuntimeException e) {
            log.error("AI budget check failed: {}", e.toString());
          }
          try {
            limits.afterCall(caller.membershipId(), request.agentId());
          } catch (RuntimeException e) {
            log.error("AI limit warning failed: {}", e.toString());
          }
          return response;
        } catch (AiProviderException e) {
          last = e;
          record(caller, request, t, AiResponse.Usage.NONE, elapsedMs(started), "error",
              e.status() == 0 ? "unreachable" : "http_" + e.status());
          // Once the person has seen part of an answer, a second model must not start a different one.
          if (!e.retryable() || sentText[0]) break;
          log.warn("AI call {} failed ({}); trying the next model if there is one", t.label(), e.getMessage());
        }
      }
      throw last.retryable()
          ? new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ai_unavailable", "The AI service is busy or unreachable. Try again in a moment.")
          : new ApiException(HttpStatus.BAD_GATEWAY, "ai_failed", "The AI service could not complete this request.");
  }

  private void record(Caller caller, AiRequest request, Target target, AiResponse.Usage tokens, long latencyMs, String status,
      @Nullable String errorCode) {
    try {
      usage.record(new AiUsage.Row(caller.membershipId(), request.agentId(), request.feature(), request.capability(),
          target.provider(), target.model(), tokens, latencyMs, status, errorCode));
    } catch (RuntimeException e) {
      // The person's answer matters more than one metering row; the failure is loud in the logs.
      log.error("Could not record AI usage for {} ({}): {}", request.feature(), status, e.toString());
    }
  }

  private static long elapsedMs(long startedNanos) {
    return (System.nanoTime() - startedNanos) / 1_000_000;
  }

  private List<Target> route(String capability) {
    var entries = props.routes().get(capability);
    if (entries == null || entries.isEmpty()) entries = props.routes().getOrDefault(DEFAULT_ROUTE, List.of());
    return entries.stream().map(AiGateway::target).filter(t -> t != null).toList();
  }

  /** Reads a {@code provider:model} entry; model ids may contain colons, provider ids do not. */
  @Nullable
  private static Target target(String entry) {
    if (entry == null) return null;
    int colon = entry.indexOf(':');
    if (colon <= 0 || colon == entry.length() - 1) return null;
    return new Target(entry.substring(0, colon).strip().toLowerCase(), entry.substring(colon + 1).strip());
  }
}
