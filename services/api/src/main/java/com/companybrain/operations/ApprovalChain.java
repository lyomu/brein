package com.companybrain.operations;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Approvals by amount for purchase orders and expenses (ADR 0023, 0034). Finance sets tiers per kind:
 * from an amount in the home currency, an approver joins the chain (the owner, finance, or an
 * organisation manager). When something is asked for, the tiers it reaches are copied into steps and
 * taken in order. The owner is the budget's owner for an expense and the cost centre's owner for an
 * order; an owner step may also be taken by an organisation manager (expenses) or finance (orders), as
 * before tiers existed. The person who asked never approves, nobody approves two steps of the same
 * thing, and one refusal ends the chain. With no tiers for a kind, the owner decides alone.
 */
@Service
@Transactional
public class ApprovalChain {
  public static final String ORDER = "order";
  public static final String EXPENSE = "expense";
  static final List<String> APPROVERS = List.of("owner", "finance", "manager");
  static final int MAX_TIERS = 3;

  private final JdbcClient jdbc;
  private final Staff staff;
  private final PermissionService permissions;
  private final AuditLog audit;

  ApprovalChain(JdbcClient jdbc, Staff staff, PermissionService permissions, AuditLog audit) {
    this.jdbc = jdbc;
    this.staff = staff;
    this.permissions = permissions;
    this.audit = audit;
  }

  /** From minCents (home currency) up, this approver joins the chain. Tiers are taken in the order given. */
  public record ApprovalTier(long minCents, @Schema(allowableValues = {"owner", "finance", "manager"}) String approver) {}

  public record ApprovalStep(UUID id, int position, @Schema(allowableValues = {"owner", "finance", "manager"}) String approver,
      @Schema(allowableValues = {"pending", "approved", "rejected", "skipped"}) String status, @Nullable UUID decidedBy, @Nullable String decidedByName,
      @Nullable Instant decidedAt, String note) {}

  private static String kind(String kind) {
    if (!ORDER.equals(kind) && !EXPENSE.equals(kind)) throw ApiException.badRequest("bad_kind", "Choose orders or expenses.");
    return kind;
  }

  // ---- Tiers ---------------------------------------------------------------------------------

  /** The tiers for a kind; when none are set, the single default tier: the owner, from zero. */
  @Transactional(readOnly = true)
  public List<ApprovalTier> tiers(String kind) {
    var set = jdbc.sql("select min_cents, approver from approval_tiers where kind = ? order by position").param(kind(kind))
        .query((rs, n) -> new ApprovalTier(rs.getLong(1), rs.getString(2))).list();
    return set.isEmpty() ? List.of(new ApprovalTier(0, "owner")) : set;
  }

  /** Replaces a kind's tiers. Each approver at most once, amounts never going down, the first from zero. Finance only. */
  public List<ApprovalTier> saveTiers(String kind, List<ApprovalTier> tiers) {
    UUID me = CurrentUser.require().membershipId();
    if (!staff.financeManages(me)) throw ApiException.forbidden("Only finance can change approval limits.");
    kind(kind);
    if (tiers == null || tiers.isEmpty() || tiers.size() > MAX_TIERS) throw ApiException.badRequest("bad_tiers", "Give one to three tiers.");
    var seen = new HashSet<String>();
    long last = -1;
    for (var t : tiers) {
      if (t == null || !APPROVERS.contains(t.approver()) || !seen.add(t.approver())) throw ApiException.badRequest("bad_tiers", "Each approver can appear once: owner, finance or manager.");
      if (t.minCents() < 0 || t.minCents() < last) throw ApiException.badRequest("bad_tiers", "Each tier starts at or above the one before it.");
      last = t.minCents();
    }
    if (tiers.get(0).minCents() != 0) throw ApiException.badRequest("bad_tiers", "The first tier starts at zero, so everything has an approver.");
    jdbc.sql("delete from approval_tiers where kind = ?").param(kind).update();
    for (int i = 0; i < tiers.size(); i++) {
      jdbc.sql("insert into approval_tiers (id, tenant_id, kind, min_cents, approver, position) values (?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), kind, tiers.get(i).minCents(), tiers.get(i).approver(), i + 1).update();
    }
    audit.record("finance.approval_tiers", "approval_tiers", kind, Map.of("tiers", tiers.size()));
    return tiers(kind);
  }

  // ---- Chains --------------------------------------------------------------------------------

  /**
   * The approvers something of this amount needs, in order. Without an owner (an expense charged to no
   * budget) an owner tier becomes a manager's. extraManager adds a manager at the end if there is none,
   * as for an expense that would overspend its budget.
   */
  List<String> plan(String kind, long homeCents, boolean hasOwner, boolean extraManager) {
    var out = new ArrayList<String>();
    for (var t : tiers(kind)) {
      if (t.minCents() > homeCents) continue;
      String who = "owner".equals(t.approver()) && !hasOwner ? "manager" : t.approver();
      if (!out.contains(who)) out.add(who);
    }
    if (out.isEmpty()) out.add(hasOwner ? "owner" : "manager");
    if (extraManager && !out.contains("manager")) out.add("manager");
    return out;
  }

  /** Copies the chain onto something just asked for. */
  public void start(String kind, UUID subjectId, long homeCents, boolean hasOwner, boolean extraManager) {
    var steps = plan(kind(kind), homeCents, hasOwner, extraManager);
    for (int i = 0; i < steps.size(); i++) {
      jdbc.sql("insert into approval_steps (id, tenant_id, subject_type, subject_id, position, approver) values (?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), kind, subjectId, i + 1, steps.get(i)).update();
    }
  }

  /**
   * Throws away the steps of something changed or asked for again and copies the chain afresh, since its
   * amount may now need different people. Earlier decisions stay in the audit log.
   */
  public void restart(String kind, UUID subjectId, long homeCents, boolean hasOwner, boolean extraManager) {
    jdbc.sql("delete from approval_steps where subject_type = ? and subject_id = ?").params(kind, subjectId).update();
    start(kind, subjectId, homeCents, hasOwner, extraManager);
  }

  /** Steps nobody needs to take any more, because what they were for was withdrawn. */
  public void skipPending(String kind, UUID subjectId) {
    jdbc.sql("update approval_steps set status = 'skipped' where subject_type = ? and subject_id = ? and status = 'pending'").params(kind, subjectId).update();
  }

  @Transactional(readOnly = true)
  public List<ApprovalStep> steps(String kind, UUID subjectId) {
    return jdbc.sql("""
            select s.id, s.position, s.approver, s.status, s.decided_by, u.name, s.decided_at, s.note from approval_steps s
            left join memberships m on m.id = s.decided_by left join users u on u.id = m.user_id
            where s.subject_type = ? and s.subject_id = ? order by s.position""").params(kind, subjectId)
        .query((rs, n) -> {
          var at = rs.getObject(7, OffsetDateTime.class);
          return new ApprovalStep(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6),
              at == null ? null : at.toInstant(), rs.getString(8));
        }).list();
  }

  /** The approver the first open step waits for, or empty when nothing waits. */
  static @Nullable String waitingOn(List<ApprovalStep> steps) {
    return steps.stream().filter(s -> "pending".equals(s.status())).findFirst().map(ApprovalStep::approver).orElse(null);
  }

  private boolean fits(String kind, String approver, UUID me, @Nullable UUID owner) {
    return switch (approver) {
      case "owner" -> me.equals(owner) || (EXPENSE.equals(kind) ? staff.manages(me) : staff.financeManages(me));
      case "finance" -> staff.financeManages(me);
      case "manager" -> staff.manages(me);
      default -> false;
    };
  }

  /** Whether the signed-in person may take the current step now. */
  public boolean canDecide(String kind, List<ApprovalStep> steps, UUID requester, @Nullable UUID owner) {
    UUID me = CurrentUser.require().membershipId();
    if (me.equals(requester)) return false;
    String next = waitingOn(steps);
    if (next == null) return false;
    if (steps.stream().anyMatch(s -> me.equals(s.decidedBy()))) return false;
    return fits(kind, next, me, owner);
  }

  /** What a decision did to the chain. */
  public enum Outcome { APPROVED, REJECTED, PENDING }

  /**
   * Takes the current step. Approving the last step approves the whole; refusing any step refuses it and
   * skips the rest. Throws when the person may not take the step.
   */
  public Outcome decide(String kind, UUID subjectId, UUID requester, @Nullable UUID owner, boolean approve, @Nullable String note) {
    UUID me = CurrentUser.require().membershipId();
    String why = note == null ? "" : note.strip();
    if (why.length() > 1000) throw ApiException.badRequest("too_long", "Keep the note under 1,000 characters.");
    jdbc.sql("select id from approval_steps where subject_type = ? and subject_id = ? for update").params(kind, subjectId).query(UUID.class).list();
    var steps = steps(kind, subjectId);
    if (me.equals(requester)) throw ApiException.forbidden("You can't decide your own request.");
    if (steps.stream().anyMatch(s -> me.equals(s.decidedBy()))) throw ApiException.forbidden("You've already approved a step of this; someone else has to take the next.");
    var current = steps.stream().filter(s -> "pending".equals(s.status())).findFirst().orElseThrow(() -> ApiException.conflict("already_decided", "This was already decided."));
    if (!fits(kind, current.approver(), me, owner)) throw ApiException.forbidden("This is waiting for " + label(current.approver()) + ".");
    jdbc.sql("update approval_steps set status = ?, decided_by = ?, decided_at = now(), note = ? where id = ?").params(approve ? "approved" : "rejected", me, why, current.id()).update();
    if (!approve) {
      jdbc.sql("update approval_steps set status = 'skipped' where subject_type = ? and subject_id = ? and status = 'pending'").params(kind, subjectId).update();
      return Outcome.REJECTED;
    }
    boolean more = steps.stream().anyMatch(s -> "pending".equals(s.status()) && s.position() > current.position());
    return more ? Outcome.PENDING : Outcome.APPROVED;
  }

  static String label(String approver) {
    return switch (approver) {
      case "owner" -> "the owner";
      case "finance" -> "finance";
      default -> "a manager";
    };
  }

  /** The people who can take a step of this approver, to tell them it waits. */
  public List<UUID> peopleFor(String approver, @Nullable UUID owner) {
    return switch (approver) {
      case "owner" -> owner == null ? List.of() : List.of(owner);
      case "finance" -> List.copyOf(permissions.membersWithTenantPermission(Permissions.FINANCE_MANAGE));
      default -> List.copyOf(permissions.membersWithTenantPermission(Permissions.ORG_MANAGE));
    };
  }

  /**
   * SQL that is true when :me (with :manager and :finance bound) may take the current step of the subject
   * now. subject is the SQL for its id, owner for its owner's membership id.
   */
  static String decidableSql(String kind, String subject, String owner) {
    String admin = EXPENSE.equals(kind) ? ":manager" : ":finance";
    return """
         exists (select 1 from approval_steps s where s.subject_type = '%1$s' and s.subject_id = %2$s and s.status = 'pending'
           and s.position = (select min(s2.position) from approval_steps s2 where s2.subject_type = '%1$s' and s2.subject_id = %2$s and s2.status = 'pending')
           and ((s.approver = 'owner' and (%3$s = :me or %4$s)) or (s.approver = 'finance' and :finance) or (s.approver = 'manager' and :manager))
           and not exists (select 1 from approval_steps d where d.subject_type = '%1$s' and d.subject_id = %2$s and d.decided_by = :me)) \
        """.formatted(kind, subject, owner, admin);
  }
}
