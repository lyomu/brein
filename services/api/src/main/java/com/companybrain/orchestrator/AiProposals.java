package com.companybrain.orchestrator;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * AI proposals from the assistant and from agents (ADR 0054). A proposal is one or more changes the
 * AI may not make itself. The person who asked approves first, then an owner of each record it
 * touches if that's someone else. Each edit makes a new version and clears earlier approvals. Once
 * everyone has approved, the change runs once, as the person who asked, after checking again that
 * they still could make it and that every other approver still owns or can open the record.
 */
@Service
public class AiProposals {
  static final int EXPIRY_DAYS = 7;
  public static final int MAX_STEPS = 10;
  static final int MAX_OWNER_TURNS = 4;
  /** After this long at "running", the card says we don't know if it happened. */
  static final int STUCK_MINUTES = 5;
  /** Change tools are never allowed to do these, whatever they are called (ADR 0054 decision 10). */
  static final List<String> NEVER = List.of("delete", "remove", "role", "permission", "security", "password", "pay", "approve", "decide");
  private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};
  private static final TypeReference<Map<String, String>> STRINGS = new TypeReference<>() {};

  /** A change the AI wants to make, before it's stored. */
  public record StepDraft(String tool, Map<String, Object> input) {}

  /** A change to one step, made on the card. Only fields that aren't ids can change. */
  public record StepEdit(int position, Map<String, Object> input, boolean included) {}

  /** One field of a step, as the card shows it. */
  public record FieldView(String key, String label, String value, @Nullable String display, boolean editable, boolean multiline) {}

  public record StepView(UUID id, int position, String tool, String title, List<FieldView> fields, boolean included,
      @Schema(allowableValues = {"waiting", "done", "failed", "skipped", "unknown"}) String status, @Nullable String outcome,
      @Nullable String link, @Nullable Map<String, String> undo, boolean canUndo, List<AiTool.Recipient> recipients, @Nullable String warning,
      @Nullable String preview) {}

  /** One turn to approve. {@code name} is null for an owner's turn nobody has decided yet. */
  public record ApproverView(int position, @Nullable String name, String reason,
      @Nullable @Schema(allowableValues = {"approved", "rejected"}) String decision, @Nullable OffsetDateTime decidedAt,
      @Nullable String comment, boolean current) {}

  public record ProposalView(UUID id, @Schema(allowableValues = {"assistant", "agent"}) String source, UUID askerId, String askerName,
      @Nullable UUID agentId, @Nullable String agentName, @Nullable UUID runId, @Nullable UUID conversationId, String summary,
      @Schema(allowableValues = {"waiting", "running", "unknown", "done", "failed", "rejected", "expired", "withdrawn"}) String status,
      int version, List<StepView> steps, List<ApproverView> approvals, boolean canEdit, boolean canDecide, boolean canWithdraw,
      boolean canFinish, boolean waitingForMe, @Nullable String outcome, OffsetDateTime createdAt, OffsetDateTime expiresAt,
      @Nullable OffsetDateTime finishedAt, boolean outside) {}

  private record Proposal(UUID id, String source, UUID askerId, String askerName, @Nullable UUID agentId, @Nullable String agentName,
      @Nullable UUID runId, @Nullable UUID conversationId, String summary, String status, int version, String fingerprint, boolean routed,
      @Nullable String outcome, @Nullable OffsetDateTime startedAt, @Nullable OffsetDateTime finishedAt, OffsetDateTime createdAt,
      OffsetDateTime expiresAt) {
    boolean expired() {
      return status.equals("waiting") && expiresAt.isBefore(OffsetDateTime.now());
    }

    boolean stuck() {
      return status.equals("running") && startedAt != null && startedAt.isBefore(OffsetDateTime.now().minusMinutes(STUCK_MINUTES));
    }

    String shownStatus() {
      return expired() ? "expired" : stuck() ? "unknown" : status.equals("approved") ? "running" : status;
    }
  }

  private record Step(UUID id, int position, String tool, Map<String, Object> input, boolean included, String status,
      @Nullable String outcome, @Nullable Map<String, String> result) {}

  private record Turn(UUID id, int position, @Nullable UUID approverId, @Nullable String approverName, @Nullable String scope, String reason,
      @Nullable String decision, @Nullable Integer version, @Nullable String fingerprint, @Nullable OffsetDateTime decidedAt, @Nullable String comment) {}

  private final JdbcClient jdbc;
  private final Registry registry;
  private final AuditLog audit;
  private final Notifications notifications;
  private final PermissionService permissions;
  private final JsonMapper json;
  private final TransactionTemplate tx;

  AiProposals(JdbcClient jdbc, Registry registry, AuditLog audit, Notifications notifications, PermissionService permissions, JsonMapper json,
      PlatformTransactionManager txManager) {
    this.jdbc = jdbc;
    this.registry = registry;
    this.audit = audit;
    this.notifications = notifications;
    this.permissions = permissions;
    this.json = json;
    this.tx = new TransactionTemplate(txManager);
    for (var t : registry.tools()) {
      if (t.kind() != AiTool.Kind.CHANGE) continue;
      for (String word : NEVER) {
        if (t.name().contains(word)) throw new IllegalStateException("AI may never be offered a change of this kind: " + t.name());
      }
    }
  }

  // ---- Proposing --------------------------------------------------------------------------------

  /**
   * Stores a proposal for the signed-in person, who is the person who asked. Each step is checked as
   * them first, so the AI can't propose what they couldn't do by hand. Nothing changes.
   */
  public ProposalView propose(String source, @Nullable UUID agentId, @Nullable String agentName, @Nullable UUID runId,
      @Nullable UUID conversationId, List<StepDraft> drafts) {
    var me = CurrentUser.require();
    if (drafts.isEmpty() || drafts.size() > MAX_STEPS) throw ApiException.badRequest("bad_steps", "A proposal has between 1 and " + MAX_STEPS + " changes.");
    var tools = new ArrayList<AiTool>();
    var targets = new ArrayList<AiTool.Target>();
    for (var d : drafts) {
      var tool = changeTool(d.tool());
      requireFields(tool, d.input());
      tool.check(d.input());
      tools.add(tool);
      targets.add(tool.target(d.input()));
    }
    if (drafts.size() > 1 && drafts.stream().anyMatch(d -> reachesOutside(changeTool(d.tool()), d.input()))) throw outsideAlone();
    UUID id = UUID.randomUUID();
    var steps = new ArrayList<Step>();
    for (int i = 0; i < drafts.size(); i++) steps.add(new Step(UUID.randomUUID(), i + 1, drafts.get(i).tool(), drafts.get(i).input(), true, "waiting", null, null));
    String summary = summarise(tools, targets);
    String fingerprint = fingerprint(steps);
    tx.executeWithoutResult(s -> {
      jdbc.sql("""
              insert into ai_proposals (id, tenant_id, source, asker_id, agent_id, run_id, conversation_id, summary, fingerprint, expires_at)
              values (?, ?, ?, ?, ?, ?, ?, ?, ?, now() + make_interval(days => ?))""")
          .params(id, TenantContext.require(), source, me.membershipId(), agentId, runId, conversationId, summary, fingerprint, EXPIRY_DAYS).update();
      for (var st : steps) {
        jdbc.sql("insert into ai_proposal_steps (id, tenant_id, proposal_id, position, tool, input) values (?, ?, ?, ?, ?, cast(? as jsonb))")
            .params(st.id(), TenantContext.require(), id, st.position(), st.tool(), json.writeValueAsString(st.input())).update();
      }
      jdbc.sql("insert into ai_proposal_approvals (id, tenant_id, proposal_id, position, approver_id, reason) values (?, ?, ?, 1, ?, 'Asked for it')")
          .params(UUID.randomUUID(), TenantContext.require(), id, me.membershipId()).update();
      addOwnerTurns(id, me.membershipId(), targets);
      audit.record("ai.proposed", "ai_proposal", id, details(source, agentName, steps));
      if ("agent".equals(source)) {
        notifications.notify(List.of(me.membershipId()), NotificationType.APPROVAL_REQUESTED,
            (agentName == null ? "An agent" : agentName) + " proposes: " + summary, null, link(id), null);
      }
    });
    return view(id).orElseThrow();
  }

  /** One turn for the owners of each record a step touches, unless the person who asked owns it or nobody does. */
  private void addOwnerTurns(UUID id, UUID askerId, List<AiTool.Target> targets) {
    var seen = new LinkedHashSet<String>();
    int position = 2;
    for (var t : targets) {
      if (t.scope() == null || t.owners().isEmpty() || t.owners().contains(askerId) || !seen.add(t.scope())) continue;
      if (position > MAX_OWNER_TURNS + 1) break;
      jdbc.sql("insert into ai_proposal_approvals (id, tenant_id, proposal_id, position, scope, reason) values (?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), id, position++, t.scope(), cut("An owner of " + t.what(), 200)).update();
    }
  }

  /** Sending outside the company is always its own approval: such a change is the only one on its card. */
  private static ApiException outsideAlone() {
    return ApiException.badRequest("outside_alone", "A message to people outside the company goes on its own card, with nothing else.");
  }

  private static List<AiTool.Recipient> recipientsOf(AiTool tool, Map<String, Object> input) {
    try {
      return tool.recipients(input);
    } catch (ApiException e) {
      return List.of();
    }
  }

  private static @Nullable String previewOf(AiTool tool, Map<String, Object> input) {
    try {
      return tool.preview(input);
    } catch (ApiException e) {
      return null;
    }
  }

  private static boolean reachesOutside(AiTool tool, Map<String, Object> input) {
    return tool.delivers() && recipientsOf(tool, input).stream().anyMatch(AiTool.Recipient::outside);
  }

  private boolean reachesOutside(List<Step> steps) {
    return steps.stream().filter(Step::included).anyMatch(st -> registry.tool(st.tool()).map(t -> reachesOutside(t, st.input())).orElse(false));
  }

  private AiTool changeTool(String name) {
    var tool = registry.tool(name).orElseThrow(() -> ApiException.badRequest("unknown_tool", "That change isn't available."));
    if (tool.kind() != AiTool.Kind.CHANGE) throw ApiException.badRequest("unknown_tool", "That change isn't available.");
    return tool;
  }

  @SuppressWarnings("unchecked")
  private static void requireFields(AiTool tool, Map<String, Object> input) {
    if (input.toString().length() > 40_000) throw ApiException.badRequest("too_long", "That change is too long.");
    Object required = tool.inputSchema().get("required");
    if (!(required instanceof List<?> list)) return;
    for (Object key : list) {
      Object v = input.get(String.valueOf(key));
      if (v == null || String.valueOf(v).isBlank()) throw ApiException.badRequest("missing_field", "Fill in " + label(tool, String.valueOf(key)).toLowerCase() + ".");
    }
  }

  // ---- Reading ----------------------------------------------------------------------------------

  private static final String SELECT = """
      select p.id, p.source, p.asker_id, au.name, p.agent_id, a.name, p.run_id, p.conversation_id, p.summary, p.status, p.version, p.fingerprint,
             p.routed, p.outcome, p.started_at, p.finished_at, p.created_at, p.expires_at
      from ai_proposals p join memberships am on am.id = p.asker_id join users au on au.id = am.user_id
      left join agents a on a.id = p.agent_id
      """;

  private Proposal proposal(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Proposal(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4), rs.getObject(5, UUID.class),
        rs.getString(6), rs.getObject(7, UUID.class), rs.getObject(8, UUID.class), rs.getString(9), rs.getString(10), rs.getInt(11),
        rs.getString(12), rs.getBoolean(13), rs.getString(14), rs.getObject(15, OffsetDateTime.class), rs.getObject(16, OffsetDateTime.class),
        rs.getObject(17, OffsetDateTime.class), rs.getObject(18, OffsetDateTime.class));
  }

  private java.util.Optional<Proposal> load(UUID id) {
    return jdbc.sql(SELECT + " where p.id = ?").param(id).query((rs, n) -> proposal(rs)).optional();
  }

  private List<Step> steps(UUID id) {
    return jdbc.sql("select id, position, tool, input::text, included, status, outcome, result::text from ai_proposal_steps where proposal_id = ? order by position")
        .param(id).query((rs, n) -> new Step(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), json.readValue(rs.getString(4), MAP),
            rs.getBoolean(5), rs.getString(6), rs.getString(7), rs.getString(8) == null ? null : json.readValue(rs.getString(8), STRINGS))).list();
  }

  private List<Turn> turns(UUID id) {
    return jdbc.sql("""
            select t.id, t.position, t.approver_id, u.name, t.scope, t.reason, t.decision, t.version, t.fingerprint, t.decided_at, t.comment
            from ai_proposal_approvals t left join memberships m on m.id = t.approver_id left join users u on u.id = m.user_id
            where t.proposal_id = ? order by t.position""").param(id)
        .query((rs, n) -> new Turn(rs.getObject(1, UUID.class), rs.getInt(2), rs.getObject(3, UUID.class), rs.getString(4), rs.getString(5),
            rs.getString(6), rs.getString(7), (Integer) rs.getObject(8), rs.getString(9), rs.getObject(10, OffsetDateTime.class), rs.getString(11)))
        .list();
  }

  /** The proposal as the signed-in person may see it; empty when they may not, exactly as if it didn't exist. */
  public java.util.Optional<ProposalView> view(UUID id) {
    var me = CurrentUser.require().membershipId();
    return tx.execute(s -> load(id).flatMap(p -> {
      var steps = steps(id);
      var turns = turns(id);
      if (!maySee(p, steps, turns, me)) return java.util.Optional.empty();
      return java.util.Optional.of(render(p, steps, turns, me));
    }));
  }

  /**
   * Proposals for the signed-in person. {@code which}: "mine" (asked for), "reviews" (waiting for
   * them as an owner), "agents" (every agent proposal, for people who manage agents), or "open"
   * (everything waiting for them).
   */
  public List<ProposalView> list(String which, int limit) {
    var me = CurrentUser.require().membershipId();
    boolean manager = manager(me);
    String where = switch (which) {
      case "mine" -> "p.asker_id = :me";
      case "agents" -> manager ? "p.source = 'agent'" : "p.source = 'agent' and p.asker_id = :me";
      case "reviews", "open" -> "p.status = 'waiting' and p.expires_at >= now()";
      default -> throw ApiException.badRequest("bad_list", "Choose mine, reviews, agents or open.");
    };
    return tx.execute(s -> {
      var out = new ArrayList<ProposalView>();
      var rows = jdbc.sql(SELECT + " where " + where + " order by p.created_at desc limit :n").param("me", me).param("n", 200)
          .query((rs, n) -> proposal(rs)).list();
      for (var p : rows) {
        if (out.size() >= limit) break;
        var steps = steps(p.id());
        var turns = turns(p.id());
        if (!maySee(p, steps, turns, me)) continue;
        var v = render(p, steps, turns, me);
        if (which.equals("reviews") && !(v.waitingForMe() && !p.askerId().equals(me))) continue;
        if (which.equals("open") && !v.waitingForMe()) continue;
        out.add(v);
      }
      return out;
    });
  }

  private boolean manager(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.AGENTS_MANAGE);
  }

  /** The asker, anyone who may decide a turn, or (for agents) people who manage agents; and only if they can open every record. */
  private boolean maySee(Proposal p, List<Step> steps, List<Turn> turns, UUID me) {
    boolean involved = p.askerId().equals(me) || turns.stream().anyMatch(t -> me.equals(t.approverId()))
        || turns.stream().anyMatch(t -> t.scope() != null && t.decision() == null && eligible(t, steps, p.askerId()).contains(me))
        || ("agent".equals(p.source()) && manager(me));
    if (!involved) return false;
    for (var st : steps) {
      var tool = registry.tool(st.tool());
      try {
        if (tool.isPresent() && !tool.get().visibleTo(st.input(), me)) return false;
      } catch (ApiException e) {
        return false;
      }
    }
    return true;
  }

  /**
   * Who may decide an owner's turn now: the record's current owners who can still open it, apart from
   * the person who asked. If none is left, the people who run the workspace, so it never passes on one approval.
   */
  private Set<UUID> eligible(Turn turn, List<Step> steps, UUID askerId) {
    var out = new LinkedHashSet<UUID>();
    for (var st : steps) {
      var tool = registry.tool(st.tool());
      if (tool.isEmpty()) continue;
      List<UUID> owners;
      try {
        owners = tool.get().ownersOf(st.input());
      } catch (ApiException e) {
        continue;
      }
      if (!Objects.equals(scopeOf(tool.get(), st.input()), turn.scope())) continue;
      for (UUID o : owners) if (!o.equals(askerId) && tool.get().visibleTo(st.input(), o)) out.add(o);
    }
    if (out.isEmpty()) {
      for (UUID admin : permissions.membersWithTenantPermission(Permissions.ROLES_MANAGE)) if (!admin.equals(askerId)) out.add(admin);
    }
    return out;
  }

  /** The step's record key, without needing the viewer to open it. */
  private static @Nullable String scopeOf(AiTool tool, Map<String, Object> input) {
    try {
      return tool.scopeOf(input);
    } catch (ApiException e) {
      return null;
    }
  }

  private @Nullable Turn current(List<Turn> turns) {
    return turns.stream().filter(t -> t.decision() == null).findFirst().orElse(null);
  }

  private boolean mayDecide(Proposal p, List<Step> steps, @Nullable Turn turn, UUID me) {
    if (turn == null || !p.status().equals("waiting") || p.expired()) return false;
    if (turn.scope() == null) return me.equals(turn.approverId());
    return eligible(turn, steps, p.askerId()).contains(me);
  }

  private ProposalView render(Proposal p, List<Step> steps, List<Turn> turns, UUID me) {
    var turn = current(turns);
    boolean decide = mayDecide(p, steps, turn, me);
    var stepViews = new ArrayList<StepView>();
    for (var st : steps) {
      var tool = registry.tool(st.tool());
      Map<String, String> labels = Map.of();
      if (tool.isPresent()) {
        try {
          labels = tool.get().target(st.input()).labels();
        } catch (ApiException e) {
          labels = Map.of();
        }
      }
      var fields = new ArrayList<FieldView>();
      if (tool.isPresent()) {
        @SuppressWarnings("unchecked")
        var props = (Map<String, Object>) tool.get().inputSchema().getOrDefault("properties", Map.of());
        for (String key : props.keySet()) {
          Object v = st.input().get(key);
          boolean isId = isId(key);
          fields.add(new FieldView(key, label(tool.get(), key), v == null ? "" : String.valueOf(v), labels.get(key), !isId,
              key.equals("body") || key.equals("description") || key.equals("fields") || key.equals("answers")));
        }
      }
      var reaches = tool.map(t -> recipientsOf(t, st.input())).orElse(List.of());
      Map<String, String> undoInfo = null;
      if (st.result() != null && st.result().get("undoKind") != null) undoInfo = Map.of("kind", st.result().get("undoKind"), "id", st.result().get("undoId"));
      stepViews.add(new StepView(st.id(), st.position(), st.tool(), tool.map(AiTool::title).orElse(st.tool()), fields, st.included(), st.status(),
          st.outcome(), st.result() == null ? null : st.result().get("link"), undoInfo, undoInfo != null && st.status().equals("done") && p.askerId().equals(me),
          reaches, tool.map(AiTool::warning).orElse(null), tool.map(t -> previewOf(t, st.input())).orElse(null)));
    }
    var approverViews = turns.stream().map(t -> new ApproverView(t.position(), t.approverName(), t.reason(), t.decision(), t.decidedAt(), t.comment(),
        turn != null && t.id().equals(turn.id()) && p.status().equals("waiting") && !p.expired())).toList();
    String status = p.shownStatus();
    boolean finish = status.equals("unknown") && p.askerId().equals(me);
    boolean withdraw = p.status().equals("waiting") && !p.expired() && (p.askerId().equals(me) || ("agent".equals(p.source()) && manager(me)));
    return new ProposalView(p.id(), p.source(), p.askerId(), p.askerName(), p.agentId(), p.agentName(), p.runId(), p.conversationId(), p.summary(),
        status, p.version(), stepViews, approverViews, decide, decide, withdraw, finish, decide, p.outcome(), p.createdAt(), p.expiresAt(), p.finishedAt(),
        reachesOutside(steps));
  }

  // ---- Editing ----------------------------------------------------------------------------------

  /**
   * Changes the proposal before it's approved. Only the person whose turn it is may. Makes a new
   * version and clears every approval, so it goes back to the person who asked (ADR 0054 decision 3).
   */
  public ProposalView edit(UUID id, int version, List<StepEdit> edits) {
    var me = CurrentUser.require();
    var p = load(id).orElseThrow(ApiProposalsMissing::notFound);
    var steps = steps(id);
    var turns = turns(id);
    if (!maySee(p, steps, turns, me.membershipId())) throw ApiProposalsMissing.notFound();
    if (!mayDecide(p, steps, current(turns), me.membershipId())) throw ApiException.forbidden("It isn't your turn to change this proposal.");
    if (version != p.version()) throw ApiException.conflict("changed", "Someone changed this proposal. Look at it again.");
    var changed = new ArrayList<Step>();
    for (var st : steps) {
      var edit = edits.stream().filter(e -> e.position() == st.position()).findFirst();
      if (edit.isEmpty()) {
        changed.add(st);
        continue;
      }
      var tool = changeTool(st.tool());
      var input = new LinkedHashMap<>(st.input());
      for (var e : edit.get().input().entrySet()) {
        if (isId(e.getKey())) continue; // the record stays the one that was approved for; ask again to change it
        if (!((Map<?, ?>) tool.inputSchema().getOrDefault("properties", Map.of())).containsKey(e.getKey())) continue;
        input.put(e.getKey(), e.getValue() == null ? "" : String.valueOf(e.getValue()).strip());
      }
      if (edit.get().included()) requireFields(tool, input);
      changed.add(new Step(st.id(), st.position(), st.tool(), input, edit.get().included(), st.status(), st.outcome(), st.result()));
    }
    if (changed.stream().noneMatch(Step::included)) throw ApiException.badRequest("nothing_left", "Keep at least one change, or reject the proposal.");
    if (changed.stream().filter(Step::included).count() > 1 && reachesOutside(changed)) throw outsideAlone();
    // Still something the person who asked could do by hand.
    var refused = actingAs(p.askerId(), () -> {
      for (var st : changed) if (st.included()) changeTool(st.tool()).check(st.input());
      return Boolean.FALSE;
    });
    if (refused == null) throw ApiException.conflict("asker_gone", "The person who asked is no longer an active member.");
    String fingerprint = fingerprint(changed);
    tx.executeWithoutResult(s -> {
      int n = jdbc.sql("update ai_proposals set version = version + 1, fingerprint = ? where id = ? and version = ? and status = 'waiting'")
          .params(fingerprint, id, version).update();
      if (n == 0) throw ApiException.conflict("changed", "Someone changed this proposal. Look at it again.");
      for (var st : changed) {
        jdbc.sql("update ai_proposal_steps set input = cast(? as jsonb), included = ? where id = ?")
            .params(json.writeValueAsString(st.input()), st.included(), st.id()).update();
      }
      jdbc.sql("""
              update ai_proposal_approvals set decision = null, version = null, fingerprint = null, decided_at = null, comment = null,
                approver_id = case when scope is null then approver_id end
              where proposal_id = ?""").param(id).update();
      audit.record("ai.proposal_edited", "ai_proposal", id, Map.of("version", version + 1));
      if (!p.askerId().equals(me.membershipId())) {
        notifications.notify(List.of(p.askerId()), NotificationType.APPROVAL_REQUESTED, me.name() + " changed a proposal you asked for. Approve it again to go on.",
            null, link(id), me.membershipId());
      }
    });
    return view(id).orElseThrow();
  }

  // ---- Deciding ---------------------------------------------------------------------------------

  /**
   * Approves or rejects the version the person saw. The last approval runs it, once, as the person
   * who asked. {@code version} is required for proposals made after ADR 0054; null accepts the current one.
   */
  public ProposalView decide(UUID id, boolean approve, @Nullable String comment, @Nullable Integer version) {
    return decide(id, approve, comment, version, false);
  }

  /**
   * As above. A proposal that sends to people outside the company is approved only with
   * {@code confirmOutside}: the approver confirms they checked the recipients and the full text.
   */
  public ProposalView decide(UUID id, boolean approve, @Nullable String comment, @Nullable Integer version, boolean confirmOutside) {
    var me = CurrentUser.require();
    if (comment != null && comment.length() > 500) throw ApiException.badRequest("comment_too_long", "Keep the comment under 500 characters.");
    String note = comment == null || comment.isBlank() ? null : comment.strip();
    var p = load(id).orElseThrow(ApiProposalsMissing::notFound);
    var steps = steps(id);
    if (!p.routed()) {
      routeLegacy(p, steps);
      p = load(id).orElseThrow();
    }
    var turns = turns(id);
    if (!maySee(p, steps, turns, me.membershipId())) throw ApiProposalsMissing.notFound();
    if (p.expired()) throw ApiException.conflict("already_decided", "That proposal expired. Ask again.");
    if (!p.status().equals("waiting")) throw ApiException.conflict("already_decided", "That proposal was already decided.");
    var turn = current(turns);
    if (!mayDecide(p, steps, turn, me.membershipId())) throw ApiException.forbidden("It isn't your turn to decide this proposal.");
    if (version != null && version != p.version()) throw ApiException.conflict("changed", "This proposal changed since you looked. Look at it again.");
    boolean outside = reachesOutside(steps);
    if (approve && outside && !confirmOutside) {
      throw ApiException.badRequest("confirm_outside", "This goes to people outside the company. Check who it goes to and the full text, then confirm.");
    }
    final var proposal = p;
    final var t = turn;
    boolean last = turns.stream().filter(x -> x.decision() == null).count() == 1;
    boolean run = tx.execute(s -> {
      int n = jdbc.sql("""
              update ai_proposal_approvals set decision = ?, approver_id = ?, version = ?, fingerprint = ?, decided_at = now(), comment = ?
              where id = ? and decision is null""")
          .params(approve ? "approved" : "rejected", me.membershipId(), proposal.version(), proposal.fingerprint(), note, t.id()).update();
      if (n == 0) throw ApiException.conflict("already_decided", "That proposal was already decided.");
      var details = Map.<String, Object>of("version", proposal.version(), "turn", t.reason(), "outside", outside);
      if (!approve) {
        int m = jdbc.sql("update ai_proposals set status = 'rejected', finished_at = now() where id = ? and status = 'waiting' and version = ?")
            .params(id, proposal.version()).update();
        if (m == 0) throw ApiException.conflict("changed", "This proposal changed since you looked. Look at it again.");
        audit.record("ai.proposal_rejected", "ai_proposal", id, details);
        if (!proposal.askerId().equals(me.membershipId())) {
          notifications.notify(List.of(proposal.askerId()), NotificationType.APPROVAL_REQUESTED, me.name() + " turned down: " + proposal.summary(),
              note, link(id), me.membershipId());
        }
        return false;
      }
      audit.record("ai.proposal_approved", "ai_proposal", id, details);
      if (!last) {
        var next = turns.stream().filter(x -> x.decision() == null && !x.id().equals(t.id())).findFirst().orElseThrow();
        var who = eligible(next, steps, proposal.askerId());
        if (!who.isEmpty()) {
          notifications.notify(who, NotificationType.APPROVAL_REQUESTED, proposal.askerName() + " asks you to approve: " + proposal.summary(),
              next.reason(), link(id), me.membershipId());
        }
        return false;
      }
      // Claim it: only one request can move it to running, so two clicks make one change.
      int m = jdbc.sql("update ai_proposals set status = 'running', started_at = now() where id = ? and status = 'waiting' and version = ?")
          .params(id, proposal.version()).update();
      if (m == 0) throw ApiException.conflict("already_decided", "That proposal was already decided.");
      return true;
    });
    if (run) execute(id);
    return view(id).orElseThrow();
  }

  /** A proposal copied from agent_approvals: add the record owners' turns now, as the person who asked would see them. */
  private void routeLegacy(Proposal p, List<Step> steps) {
    var targets = actingAs(p.askerId(), () -> {
      var out = new ArrayList<AiTool.Target>();
      for (var st : steps) registry.tool(st.tool()).ifPresent(tool -> {
        try {
          out.add(tool.target(st.input()));
        } catch (ApiException e) {
          // The record is gone or out of reach; the run will refuse it.
        }
      });
      return out;
    });
    tx.executeWithoutResult(s -> {
      if (targets != null) addOwnerTurns(p.id(), p.askerId(), targets);
      jdbc.sql("update ai_proposals set routed = true where id = ?").param(p.id()).update();
    });
  }

  /** The person who asked withdraws it; for an agent's proposal, so can people who manage agents. */
  public ProposalView withdraw(UUID id) {
    var me = CurrentUser.require().membershipId();
    var v = view(id).orElseThrow(ApiProposalsMissing::notFound);
    if (!v.canWithdraw()) throw ApiException.forbidden("You can't withdraw this proposal.");
    tx.executeWithoutResult(s -> {
      int n = jdbc.sql("update ai_proposals set status = 'withdrawn', finished_at = now() where id = ? and status = 'waiting'").param(id).update();
      if (n == 0) throw ApiException.conflict("already_decided", "That proposal was already decided.");
      audit.record("ai.proposal_withdrawn", "ai_proposal", id, Map.of());
    });
    return view(id).orElseThrow();
  }

  /**
   * After a stop mid-run: runs the steps still waiting. A step that only writes this database ran
   * inside the transaction that marks it done, so it either happened and is marked, or neither. A step
   * that leaves the database is never retried: it stays "unknown".
   */
  public ProposalView finish(UUID id) {
    var v = view(id).orElseThrow(ApiProposalsMissing::notFound);
    if (!v.canFinish()) throw ApiException.conflict("not_stuck", "This proposal isn't waiting to be finished.");
    int n = tx.execute(s -> jdbc.sql("""
            update ai_proposals set started_at = now() where id = ? and status = 'running'
              and started_at < now() - make_interval(mins => ?)""").params(id, STUCK_MINUTES).update());
    if (n == 0) throw ApiException.conflict("not_stuck", "This proposal isn't waiting to be finished.");
    tx.executeWithoutResult(s -> audit.record("ai.proposal_finished", "ai_proposal", id, Map.of()));
    execute(id);
    return view(id).orElseThrow();
  }

  // ---- Running ----------------------------------------------------------------------------------

  /** Runs the claimed proposal as the person who asked, after checking every approver and the version again. */
  private void execute(UUID id) {
    var p = load(id).orElseThrow();
    var steps = steps(id);
    var turns = turns(id);
    String problem = null;
    for (var t : turns) {
      if (!"approved".equals(t.decision()) || !p.fingerprint().equals(t.fingerprint()) || !Objects.equals(t.version(), p.version())) {
        problem = "It changed after it was approved, so nothing was done.";
      } else if (t.scope() != null && (t.approverId() == null || !eligible(t, steps, p.askerId()).contains(t.approverId()))) {
        problem = (t.approverName() == null ? "An approver" : t.approverName()) + " no longer owns or can open the record, so nothing was done.";
      }
      if (problem != null) break;
    }
    if (problem != null) {
      finishWith(p, "failed", problem, steps);
      return;
    }
    var outcome = actingAs(p.askerId(), () -> runSteps(p, steps));
    if (outcome == null) finishWith(p, "failed", "The person who asked is no longer an active member, so nothing was done.", steps);
  }

  private String runSteps(Proposal p, List<Step> steps) {
    String failure = null;
    for (var st : steps) {
      if (!st.included() || !st.status().equals("waiting")) continue;
      if (failure != null) {
        tx.executeWithoutResult(s -> jdbc.sql("update ai_proposal_steps set status = 'skipped', outcome = 'Not done, because an earlier change failed.' where id = ?")
            .param(st.id()).update());
        continue;
      }
      var tool = registry.tool(st.tool());
      if (tool.isEmpty()) {
        failure = "That change is no longer available.";
        markFailed(st, failure);
        continue;
      }
      try {
        if (tool.get().transactional()) {
          tx.executeWithoutResult(s -> {
            tool.get().check(st.input());
            var r = tool.get().change(st.input());
            markDone(st, r);
          });
        } else {
          tx.executeWithoutResult(s -> jdbc.sql("update ai_proposal_steps set status = 'unknown' where id = ?").param(st.id()).update());
          tool.get().check(st.input());
          var r = tool.get().change(st.input());
          tx.executeWithoutResult(s -> markDone(st, r));
        }
      } catch (ApiException e) {
        failure = "Refused: " + e.getMessage();
        markFailed(st, failure);
      } catch (RuntimeException e) {
        failure = "The change could not be made.";
        markFailed(st, failure);
      }
    }
    for (var st : steps) {
      if (!st.included() && st.status().equals("waiting")) {
        tx.executeWithoutResult(s -> jdbc.sql("update ai_proposal_steps set status = 'skipped', outcome = 'Left out before approval.' where id = ?")
            .param(st.id()).update());
      }
    }
    finishWith(p, failure == null ? "done" : "failed", failure, List.of());
    return failure == null ? "done" : failure;
  }

  private void markDone(Step st, AiTool.Result r) {
    var result = new LinkedHashMap<String, String>();
    if (r.link() != null) result.put("link", r.link());
    if (r.undo() != null) {
      result.put("undoKind", r.undo().getOrDefault("kind", ""));
      result.put("undoId", r.undo().getOrDefault("id", ""));
    }
    jdbc.sql("update ai_proposal_steps set status = 'done', outcome = ?, result = cast(? as jsonb) where id = ?")
        .params(cut(r.message(), 2000), json.writeValueAsString(result), st.id()).update();
  }

  private void markFailed(Step st, String why) {
    tx.executeWithoutResult(s -> jdbc.sql("update ai_proposal_steps set status = 'failed', outcome = ? where id = ?").params(cut(why, 2000), st.id()).update());
  }

  private void finishWith(Proposal p, String status, @Nullable String outcome, List<Step> skip) {
    tx.executeWithoutResult(s -> {
      for (var st : skip) {
        if (st.status().equals("waiting")) {
          jdbc.sql("update ai_proposal_steps set status = 'skipped', outcome = 'Not done.' where id = ?").param(st.id()).update();
        }
      }
      jdbc.sql("update ai_proposals set status = ?, outcome = ?, finished_at = now() where id = ?").params(status, outcome, p.id()).update();
      var who = turns(p.id()).stream().map(Turn::approverName).filter(Objects::nonNull).distinct().toList();
      audit.record(status.equals("done") ? "ai.proposal_done" : "ai.proposal_failed", "ai_proposal", p.id(),
          Map.of("proposedBy", "AI for " + p.askerName(), "approvedBy", String.join(", ", who), "result", outcome == null ? "done" : outcome));
    });
  }

  /** Runs work as a member, with their access and nothing else. Returns null if they are no longer active. */
  private <T> @Nullable T actingAs(UUID membershipId, Supplier<T> work) {
    var user = tx.execute(s -> jdbc.sql("""
         select m.user_id, u.name, u.email from memberships m join users u on u.id = m.user_id
         where m.id = ? and m.status = 'active'""").param(membershipId)
        .query((rs, n) -> SessionUser.tenantUser(rs.getObject(1, UUID.class), TenantContext.require(), membershipId, rs.getString(2), rs.getString(3)))
        .optional().orElse(null));
    if (user == null) return null;
    var previous = SecurityContextHolder.getContext();
    var context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(user, null, List.of()));
    SecurityContextHolder.setContext(context);
    try {
      return work.get();
    } finally {
      SecurityContextHolder.setContext(previous);
    }
  }

  // ---- Expiry and reminders ---------------------------------------------------------------------

  /** Marks proposals past their date as expired, telling the person who asked, and reminds people a day before. For the current tenant. */
  public void expireAndRemind() {
    tx.executeWithoutResult(s -> {
      var expired = jdbc.sql("""
              update ai_proposals set status = 'expired', finished_at = now() where status = 'waiting' and expires_at < now()
              returning id, asker_id, summary""")
          .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3)}).list();
      for (var e : expired) {
        audit.recordAs("system", null, "Company Brain", "ai.proposal_expired", "ai_proposal", e[0], Map.of());
        notifications.notify(List.of((UUID) e[1]), NotificationType.APPROVAL_REQUESTED, "Expired without approval: " + e[2], "Ask again if it's still needed.",
            link((UUID) e[0]), null);
      }
      var soon = jdbc.sql("""
              update ai_proposals set reminded_at = now() where status = 'waiting' and reminded_at is null
                and expires_at between now() and now() + interval '1 day'
              returning id""").query(UUID.class).list();
      for (UUID id : soon) {
        var p = load(id).orElseThrow();
        var steps = steps(id);
        var turn = current(turns(id));
        if (turn == null) continue;
        Set<UUID> who = turn.scope() == null ? Set.of(p.askerId()) : eligible(turn, steps, p.askerId());
        notifications.notify(who, NotificationType.APPROVAL_REQUESTED, "Expires tomorrow: " + p.summary(), turn.reason(), link(id), null);
      }
    });
  }

  // ---- Helpers ----------------------------------------------------------------------------------

  /** Fields that name records by id, such as projectId or attendeeIds: shown by name, never edited on the card. */
  private static boolean isId(String key) {
    return key.endsWith("Id") || key.endsWith("Ids");
  }

  static String link(UUID id) {
    return "/ai/proposals/" + id;
  }

  private static String label(AiTool tool, String key) {
    @SuppressWarnings("unchecked")
    var props = (Map<String, Object>) tool.inputSchema().getOrDefault("properties", Map.of());
    if (props.get(key) instanceof Map<?, ?> prop && prop.get("description") instanceof String d && !d.isBlank()) {
      String first = d.split("[.,]")[0].replaceFirst("^The ", "").strip();
      return Character.toUpperCase(first.charAt(0)) + first.substring(1);
    }
    return key;
  }

  private static String summarise(List<AiTool> tools, List<AiTool.Target> targets) {
    String s;
    if (tools.size() == 1) {
      s = tools.getFirst().title() + (targets.getFirst().what().isBlank() ? "" : " in " + targets.getFirst().what());
    } else {
      s = tools.size() + " changes: " + String.join(", ", tools.stream().map(AiTool::title).distinct().toList())
          + (targets.getFirst().what().isBlank() ? "" : " in " + targets.getFirst().what());
    }
    return cut(s, 380);
  }

  private String fingerprint(List<Step> steps) {
    var parts = new ArrayList<Map<String, Object>>();
    for (var st : steps) parts.add(Map.of("tool", st.tool(), "input", st.input(), "included", st.included()));
    try {
      var digest = MessageDigest.getInstance("SHA-256").digest(json.writeValueAsString(parts).getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(digest);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  private static Map<String, Object> details(String source, @Nullable String agentName, List<Step> steps) {
    var d = new LinkedHashMap<String, Object>();
    d.put("source", source);
    if (agentName != null) d.put("agent", agentName);
    d.put("changes", String.join(",", steps.stream().map(Step::tool).toList()));
    return d;
  }

  private static String cut(String s, int max) {
    return s.length() <= max ? s : s.substring(0, max - 1) + "…";
  }

  /** "Not found", the same answer for a proposal that doesn't exist and one this person may not see. */
  private static final class ApiProposalsMissing {
    static ApiException notFound() {
      return ApiException.notFound("That proposal doesn't exist.");
    }
  }
}
