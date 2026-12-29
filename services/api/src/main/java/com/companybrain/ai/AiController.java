package com.companybrain.ai;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.access.Scope;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** What AI this workspace can use, and the admin's limit on which providers it may use. */
@RestController
@RequestMapping("/api/v1/ai")
class AiController {
  private final AiGateway gateway;
  private final AiPolicy policy;
  private final AiProviders providers;
  private final PermissionService permissions;
  private final AiFeatures features;

  AiController(AiGateway gateway, AiPolicy policy, AiProviders providers, PermissionService permissions, AiFeatures features) {
    this.features = features;
    this.gateway = gateway;
    this.policy = policy;
    this.providers = providers;
    this.permissions = permissions;
  }

  /** @param available whether AI features can run now; the UI hides them when false */
  public record AiStatus(boolean available) {}

  /**
   * @param configuredProviders providers set up on the server
   * @param allowedProviders the providers this workspace limited itself to; null when it has set no limit
   */
  public record AiPolicyView(List<String> configuredProviders, @Nullable List<String> allowedProviders) {}

  /** @param allowedProviders provider ids to allow; null lifts the limit, an empty list turns AI off */
  public record AiPolicyUpdate(@Nullable List<String> allowedProviders) {}

  @GetMapping("/status")
  AiStatus status() {
    CurrentUser.require();
    return new AiStatus(gateway.availability().available());
  }

  /** What the signed-in person may use: their AI abilities and the features switched on for them (AC-1, AC-3). */
  @GetMapping("/me")
  AiFeatures.MyAi me() {
    return features.mine();
  }

  /** The feature switches and the guest switch, for people who manage AI (AC-3). */
  @GetMapping("/features")
  AiFeatures.AiFeaturesView features() {
    return features.view();
  }

  @PutMapping("/features")
  AiFeatures.AiFeaturesView updateFeatures(@RequestBody AiFeatures.AiFeaturesUpdate update) {
    return features.update(update);
  }

  @GetMapping("/policy")
  AiPolicyView policy() {
    requireAdmin();
    return view();
  }

  @PutMapping("/policy")
  AiPolicyView updatePolicy(@RequestBody AiPolicyUpdate update) {
    var me = requireAdmin();
    policy.setAllowedProviders(update.allowedProviders(), me.membershipId());
    return view();
  }

  private AiPolicyView view() {
    var allowed = policy.allowedProviders().map(set -> set.stream().sorted().toList()).orElse(null);
    return new AiPolicyView(providers.ids(), allowed);
  }

  private com.companybrain.shared.SessionUser requireAdmin() {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.AGENTS_MANAGE, Scope.TENANT);
    return me;
  }
}
