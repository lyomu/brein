package com.companybrain.agents;

import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.orchestrator.AiTool;
import com.companybrain.orchestrator.Registry;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.type.TypeReference;

/**
 * The checkpoint between an agent and any change. An agent can only <em>propose</em>: the proposal
 * waits here, and when a person approves it the change is made <em>as that person</em>, through the
 * same services and permission checks as their own clicks. So an approval can never reach further
 * than the approver could by hand. Who may decide: the person the run acted for, the agent's owner,
 * or anyone who manages agents. A proposal not decided within seven days expires.
 */
@Service
public class AgentApprovals {
  static final int MAX_PER_RUN = 5;
  static final int EXPIRY_DAYS = 7;
  private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};

  /** A proposed change. */
  public record ApprovalView(UUID id, UUID agentId, String agentName, UUID runId, String tool, Map<String, Object> input, String summary,
      @Schema(allowableValues = {"pending", "approved", "rejected", "failed", "expired"}) String status, @Nullable String decidedByName,
      @Nullable OffsetDateTime decidedAt, @Nullable String comment, @Nullable String outcome, OffsetDateTime createdAt, OffsetDateTime expiresAt,
      boolean canDecide) {}

  private final JdbcClient jdbc;
  private final Registry registry;
  private final Agents agents;
  private final AuditLog audit;
  private final Notifications notifications;
  private final TransactionTemplate tx;

  AgentApprovals(JdbcClient jdbc, Registry registry, Agents agents, AuditLog audit, Notifications notifications,
      PlatformTransactionManager txManager) {
    this.jdbc = jdbc;
    this.registry = registry;
    this.agents = agents;
    this.audit = audit;
    this.notifications = notifications;
    this.tx = new TransactionTemplate(txManager);
  }

  /** Called while a run is in progress. Stores the proposal and tells the people who may decide. Returns what the model is told. */
  String propose(UUID agentId, String agentName, UUID runId, UUID actingId, UUID ownerId, AiTool tool, Map<String, Object> input) {
    String summary = summarise(tool, input);
    return tx.execute(status -> {
      int already = jdbc.sql("select count(*) from agent_approvals where run_id = ?").param(runId).query(Integer.class).single();
      if (already >= MAX_PER_RUN) return "Too many proposals in one run. Nothing more was proposed.";
      String json = Agents.JSON.writeValueAsString(input);
      boolean same = jdbc.sql("select count(*) from agent_approvals where run_id = ? and tool = ? and input = cast(? as jsonb)").params(runId, tool.name(), json)
          .query(Integer.class).single() > 0;
      if (same) return "That was already proposed in this run.";
      UUID id = UUID.randomUUID();
      jdbc.sql("""
           insert into agent_approvals (id, tenant_id, agent_id, run_id, tool, input, summary, expires_at)
           values (?, ?, ?, ?, ?, cast(? as jsonb), ?, now() + make_interval(days => ?))""")
          .params(id, TenantContext.require(), agentId, runId, tool.name(), json, summary, EXPIRY_DAYS).update();
      var who = new LinkedHashSet<UUID>(List.of(actingId, ownerId));
      notifications.notify(who, NotificationType.APPROVAL_REQUESTED, agentName + " proposes: " + summary, null, "/admin/agents", null);
      audit.recordAs("agent", agentId, agentName, "agent.proposed", "agent_approval", id, Map.of("tool", tool.name()));
      return "Proposed for approval: " + summary + ". It has not happened. A person has to approve it first.";
    });
  }

  private static String summarise(AiTool tool, Map<String, Object> input) {
    String detail = input.entrySet().stream().filter(e -> !String.valueOf(e.getValue()).isBlank())
        .map(e -> e.getKey() + ": " + String.valueOf(e.getValue()).replaceAll("\\s+", " ")).reduce((a, b) -> a + "; " + b).orElse("");
    String s = tool.name().replace('_', ' ') + (detail.isEmpty() ? "" : " (" + detail + ")");
    return s.length() <= 380 ? s : s.substring(0, 380) + "…";
  }

  private static final String SELECT = """
       select p.id, p.agent_id, a.name, p.run_id, p.tool, p.input::text, p.summary,
              case when p.status = 'pending' and p.expires_at < now() then 'expired' else p.status end, du.name, p.decided_at, p.comment, p.outcome,
              p.created_at, p.expires_at, r.acting_id, a.owner_membership_id
       from agent_approvals p join agents a on a.id = p.agent_id join agent_runs r on r.id = p.run_id
       left join memberships dm on dm.id = p.decided_by left join users du on du.id = dm.user_id
      """;

  private record Row(ApprovalView view, UUID actingId, UUID ownerId) {}

  private Row map(java.sql.ResultSet rs, UUID me, boolean manager) throws java.sql.SQLException {
    UUID acting = rs.getObject(15, UUID.class);
    UUID owner = rs.getObject(16, UUID.class);
    String status = rs.getString(8);
    boolean mayDecide = status.equals("pending") && (manager || me.equals(acting) || me.equals(owner));
    var view = new ApprovalView(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5),
        Agents.JSON.readValue(rs.getString(6), MAP), rs.getString(7), status, rs.getString(9), rs.getObject(10, OffsetDateTime.class), rs.getString(11),
        rs.getString(12), rs.getObject(13, OffsetDateTime.class), rs.getObject(14, OffsetDateTime.class), mayDecide);
    return new Row(view, acting, owner);
  }

  /** Proposals the signed-in person may see: ones from runs they started, from their agents, or all for managers. */
  public List<ApprovalView> list(boolean pendingOnly) {
    var me = CurrentUser.require().membershipId();
    boolean manager = agents.isManager();
    return tx.execute(status -> jdbc.sql(SELECT + """
            where (? or r.acting_id = ? or a.owner_membership_id = ?) and (not ? or (p.status = 'pending' and p.expires_at >= now()))
            order by (p.status = 'pending') desc, p.created_at desc limit 100""").params(manager, me, me, pendingOnly)
        .query((rs, n) -> map(rs, me, manager).view()).list());
  }

  /** Approves or rejects. Approving makes the change now, as the signed-in person. */
  public ApprovalView decide(UUID id, boolean approve, @Nullable String comment) {
    var me = CurrentUser.require();
    boolean manager = agents.isManager();
    if (comment != null && comment.length() > 500) throw ApiException.badRequest("comment_too_long", "Keep the comment under 500 characters.");
    Row row = tx.execute(status -> jdbc.sql(SELECT + " where p.id = ?").param(id).query((rs, n) -> map(rs, me.membershipId(), manager)).optional().orElse(null));
    if (row == null) throw ApiException.notFound("That proposal doesn't exist.");
    if (!row.view().canDecide() && row.view().status().equals("pending")) throw ApiException.forbidden("You can't decide this one.");
    if (!row.view().status().equals("pending")) {
      throw ApiException.conflict("already_decided", row.view().status().equals("expired") ? "That proposal expired. Ask the agent to run again." : "That proposal was already decided.");
    }
    String note = comment == null || comment.isBlank() ? null : comment.strip();
    if (!approve) {
      tx.executeWithoutResult(s -> {
        int n = jdbc.sql("update agent_approvals set status = 'rejected', decided_by = ?, decided_at = now(), comment = ? where id = ? and status = 'pending'")
            .params(me.membershipId(), note, id).update();
        if (n == 0) throw ApiException.conflict("already_decided", "That proposal was already decided.");
        audit.record("agent.proposal_rejected", "agent_approval", id, Map.of("tool", row.view().tool()));
      });
      return one(id, me.membershipId(), manager);
    }
    // Claim it first, so two people clicking at once cannot make the change twice.
    tx.executeWithoutResult(s -> {
      int n = jdbc.sql("update agent_approvals set status = 'approved', decided_by = ?, decided_at = now(), comment = ? where id = ? and status = 'pending'")
          .params(me.membershipId(), note, id).update();
      if (n == 0) throw ApiException.conflict("already_decided", "That proposal was already decided.");
    });
    String outcome;
    String finalStatus = "approved";
    var tool = registry.tool(row.view().tool());
    if (tool.isEmpty()) {
      outcome = "That tool no longer exists.";
      finalStatus = "failed";
    } else {
      try {
        outcome = tool.get().run(row.view().input());
      } catch (ApiException e) {
        outcome = "Refused: " + e.getMessage();
        finalStatus = "failed";
      } catch (RuntimeException e) {
        outcome = "The change could not be made.";
        finalStatus = "failed";
      }
    }
    String result = outcome;
    String st = finalStatus;
    tx.executeWithoutResult(s -> {
      jdbc.sql("update agent_approvals set status = ?, outcome = ? where id = ?").params(st, result, id).update();
      audit.record("agent.proposal_approved", "agent_approval", id, Map.of("tool", row.view().tool(), "result", st));
    });
    return one(id, me.membershipId(), manager);
  }

  private ApprovalView one(UUID id, UUID me, boolean manager) {
    return tx.execute(status -> jdbc.sql(SELECT + " where p.id = ?").param(id).query((rs, n) -> map(rs, me, manager).view()).single());
  }
}
