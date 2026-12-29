package com.companybrain.platform;

import com.companybrain.platform.StaffAccounts.Staff;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * The few actions one person can't do alone: deleting a workspace, making or removing an Owner, lifting a legal hold.
 * A different Owner approves. When there is no other Owner to ask, the action waits 24 hours instead, and an Owner then
 * carries it out. Every request is emailed to all Owners, and everything is checked again at the moment it happens.
 */
@Service
class Approvals {
  static final Duration WAIT_ALONE = Duration.ofHours(24);
  static final Duration OPEN_FOR = Duration.ofDays(7);
  private static final JsonMapper JSON = JsonMapper.builder().build();

  record StaffApproval(UUID id,
      @Schema(allowableValues = {"delete_workspace", "make_owner", "invite_owner", "remove_owner", "disable_owner", "lift_hold", "break_glass"}) String action,
      String summary, String reason, String requestedBy, boolean mine, OffsetDateTime createdAt, boolean needsSecond, OffsetDateTime readyAt, OffsetDateTime expiresAt,
      @Schema(allowableValues = {"pending", "done", "cancelled", "expired"}) String status, @Nullable String decidedBy, @Nullable OffsetDateTime decidedAt) {}

  /** The link is only there when an Owner's invitation could not be emailed. */
  record StaffApprovalResult(StaffApproval approval, @Nullable String link) {}

  private record Pending(UUID id, String action, String subject, String payload, String summary, String reason, UUID requestedBy, String requestedName,
      boolean needsSecond, OffsetDateTime readyAt, OffsetDateTime expiresAt) {
    UUID subjectId() {
      return UUID.fromString(subject);
    }
  }

  private final PlatformDb db;
  private final StaffAccounts accounts;
  private final StaffTeam team;
  private final Deletion deletion;
  private final PlatformOps ops;
  private final FileRemovals files;
  private final StaffAudit audit;
  private final Mailer mailer;
  private final CbProperties props;
  private final PlatformSupport support;

  Approvals(PlatformDb db, StaffAccounts accounts, StaffTeam team, Deletion deletion, PlatformOps ops, FileRemovals files, StaffAudit audit, Mailer mailer,
      CbProperties props, PlatformSupport support) {
    this.support = support;
    this.db = db;
    this.accounts = accounts;
    this.team = team;
    this.deletion = deletion;
    this.ops = ops;
    this.files = files;
    this.audit = audit;
    this.mailer = mailer;
    this.props = props;
  }

  StaffApproval requestDeletion(UUID workspace, String confirmSlug, String reason) {
    var t = ops.require(workspace);
    if (!t.slug().equals(confirmSlug)) throw ApiException.badRequest("confirm_mismatch", "Type the workspace's address to confirm.");
    deletion.requireDue(workspace);
    return request("delete_workspace", workspace.toString(), Map.of(), "Delete the workspace " + t.name() + " (" + t.slug() + ") for good", reason, null, t.forAudit());
  }

  StaffApproval requestLift(UUID workspace, String reason) {
    var t = ops.require(workspace);
    UUID hold = db.jdbc().sql("select id from platform.legal_holds where workspace_id = ? and lifted_at is null").param(workspace).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.conflict("no_hold", "This workspace has no legal hold."));
    return request("lift_hold", hold.toString(), Map.of(), "Lift the legal hold on " + t.name() + " (" + t.slug() + ")", reason, null, t.forAudit());
  }

  /**
   * Break-glass (ADR 0050): read-only entry to a workspace without its grant, for a security incident. A different Owner must approve;
   * with no other active Owner it can't be asked for at all. Approved, it lasts one hour, for the Owner who asked.
   */
  StaffApproval requestBreakGlass(UUID workspace, @Nullable List<String> areas, String reason) {
    var t = ops.require(workspace);
    if (!t.active()) throw ApiException.conflict("workspace_inactive", "This workspace isn't active.");
    var chosen = PlatformSupport.breakGlassAreas(areas);
    return request("break_glass", workspace.toString(), Map.of("areas", chosen),
        "Break-glass, read-only access to " + t.name() + " (" + t.slug() + ") for one hour: " + String.join(" and ", chosen), reason, null, t.forAudit());
  }

  StaffApproval requestOwnerInvite(String rawEmail, String reason) {
    String email = StaffTeam.email(rawEmail);
    if (accounts.findByEmail(email).isPresent()) throw ApiException.conflict("already_staff", "That person already has a staff account.");
    return request("invite_owner", email, Map.of(), "Invite " + email + " as an Owner", reason, null, null);
  }

  /** A role change that makes or removes an Owner. */
  StaffApproval requestRole(UUID staffId, StaffRole to, String reason) {
    var s = team.require(staffId);
    return to == StaffRole.OWNER
        ? request("make_owner", staffId.toString(), Map.of(), "Make " + s.name() + " (" + s.email() + ") an Owner", reason, staffId, null)
        : request("remove_owner", staffId.toString(), Map.of("role", to.key()), "Change " + s.name() + " (" + s.email() + ") from Owner to " + to.key().replace('_', '-'),
            reason, staffId, null);
  }

  StaffApproval requestDisable(UUID staffId, String reason) {
    var s = team.require(staffId);
    return request("disable_owner", staffId.toString(), Map.of(), "Turn off the Owner account of " + s.name() + " (" + s.email() + ")", reason, staffId, null);
  }

  private StaffApproval request(String action, String subject, Map<String, ?> payload, String summary, String rawReason, @Nullable UUID about, @Nullable StaffAudit.Workspace w) {
    String reason = StaffAudit.reason(rawReason);
    var me = CurrentUser.require();
    UUID id = UUID.randomUUID();
    var owners = db.inTx(() -> {
      var active = accounts.lockActiveOwners();
      expireOld();
      // The person it is about can't be the only one able to approve it.
      boolean needsSecond = active.stream().anyMatch(o -> !o.id().equals(me.id()) && !o.id().equals(about));
      if (action.equals("break_glass") && !needsSecond) {
        throw ApiException.conflict("second_owner_needed", "Break-glass needs a second active Owner to approve it, and there isn't one.");
      }
      if ((action.equals("remove_owner") || action.equals("disable_owner")) && active.stream().noneMatch(o -> !o.id().equals(about))) {
        throw ApiException.conflict("last_owner", "This is the last active Owner. Make someone else an Owner first.");
      }
      if (db.jdbc().sql("select count(*) from platform.approvals where action = ? and subject = ? and status = 'pending'").params(action, subject).query(Integer.class).single() > 0) {
        throw ApiException.conflict("already_requested", "This has already been requested. See Approvals.");
      }
      var ready = needsSecond ? OffsetDateTime.now() : OffsetDateTime.now().plus(WAIT_ALONE);
      db.jdbc().sql("""
              insert into platform.approvals (id, action, subject, payload, summary, reason, requested_by, requested_name, needs_second, ready_at, expires_at)
              values (?, ?, ?, cast(? as jsonb), ?, ?, ?, ?, ?, ?, ?)""")
          .params(id, action, subject, JSON.writeValueAsString(payload), summary, reason, me.id(), me.name(), needsSecond, ready, ready.plus(OPEN_FOR)).update();
      audit.record("approval.requested", w, summary, reason, null, null);
      return active;
    });
    var made = get(id);
    tell(owners, made);
    return made;
  }

  private void tell(List<Staff> owners, StaffApproval a) {
    String next = a.needsSecond() ? "Another Owner needs to approve it within 7 days."
        : "There is no other Owner to approve it, so it can be carried out after 24 hours. Any Owner can cancel it.";
    for (var o : owners) {
      mailer.send(o.email(), "Approval requested: " + a.summary(),
          a.requestedBy() + " asked to: " + a.summary() + "\n\nReason: " + a.reason() + "\n\n" + next + "\n\nReview it: " + props.platformUrl() + "/approvals");
    }
  }

  private void expireOld() {
    db.jdbc().sql("update platform.approvals set status = 'expired', decided_at = now() where status = 'pending' and expires_at <= now()").update();
  }

  private static final String SELECT = """
      select id, action, summary, reason, requested_name, requested_by, created_at, needs_second, ready_at, expires_at,
             case when status = 'pending' and expires_at <= now() then 'expired' else status end, decided_name, decided_at
      from platform.approvals\s""";

  private StaffApproval map(java.sql.ResultSet rs, int n) throws java.sql.SQLException {
    return new StaffApproval(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
        CurrentUser.require().id().equals(rs.getObject(6, UUID.class)), rs.getObject(7, OffsetDateTime.class), rs.getBoolean(8), rs.getObject(9, OffsetDateTime.class),
        rs.getObject(10, OffsetDateTime.class), rs.getString(11), rs.getString(12), rs.getObject(13, OffsetDateTime.class));
  }

  private StaffApproval get(UUID id) {
    return db.jdbc().sql(SELECT + "where id = ?").param(id).query(this::map).single();
  }

  /** Waiting ones first, then the most recent decisions. */
  List<StaffApproval> list() {
    return db.jdbc().sql(SELECT + "order by (status = 'pending' and expires_at > now()) desc, created_at desc limit 100").query(this::map).list();
  }

  private Pending lock(UUID id) {
    return db.jdbc().sql("""
            select id, action, subject, payload::text, summary, reason, requested_by, requested_name, needs_second, ready_at, expires_at
            from platform.approvals where id = ? and status = 'pending' and expires_at > now() for update""").param(id)
        .query((rs, n) -> new Pending(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
            rs.getObject(7, UUID.class), rs.getString(8), rs.getBoolean(9), rs.getObject(10, OffsetDateTime.class), rs.getObject(11, OffsetDateTime.class)))
        .optional().orElseThrow(() -> ApiException.conflict("not_waiting", "This request has already been decided or has expired."));
  }

  private void decide(UUID id, String status) {
    var me = CurrentUser.require();
    db.jdbc().sql("update platform.approvals set status = ?, decided_by = ?, decided_name = ?, decided_at = now() where id = ?").params(status, me.id(), me.name(), id).update();
  }

  /** Approves and carries out, in one transaction: if the action can't be done any more, nothing is decided. */
  StaffApprovalResult approve(UUID id) {
    var me = CurrentUser.require();
    String link = db.inTx(() -> {
      var p = lock(id);
      if (p.requestedBy().equals(me.id())) {
        if (p.needsSecond()) throw ApiException.conflict("second_owner_needed", "Another Owner has to approve this. You asked for it.");
        if (p.readyAt().isAfter(OffsetDateTime.now())) throw ApiException.conflict("still_waiting", "This can be carried out 24 hours after it was requested.");
      }
      audit.record("approval.approved", null, p.summary(), p.reason(), null, Map.of("requestedBy", p.requestedName()));
      String l = carryOut(p, me.name());
      decide(id, "done");
      return l;
    });
    Thread.startVirtualThread(files::tick); // starts on the files of a deleted workspace; whatever fails is retried
    return new StaffApprovalResult(get(id), link);
  }

  @Nullable
  private String carryOut(Pending p, String approver) {
    switch (p.action()) {
      case "delete_workspace" -> deletion.execute(p.subjectId(), p.reason(), p.requestedName(), approver);
      case "lift_hold" -> deletion.lift(p.subjectId(), p.reason());
      case "invite_owner" -> {
        return team.invite(p.subject(), StaffRole.OWNER, p.reason()).link();
      }
      case "make_owner" -> team.changeRole(p.subjectId(), StaffRole.OWNER, p.reason());
      case "remove_owner" -> team.changeRole(p.subjectId(), StaffRole.of(JSON.readTree(p.payload()).path("role").asString()), p.reason());
      case "disable_owner" -> team.disable(p.subjectId(), p.reason());
      case "break_glass" -> {
        var areas = new java.util.ArrayList<String>();
        JSON.readTree(p.payload()).path("areas").forEach(a -> areas.add(a.asString()));
        support.breakGlass(p.subjectId(), p.requestedBy(), p.requestedName(), p.reason(), areas, p.id());
      }
      default -> throw new IllegalStateException(p.action());
    }
    return null;
  }

  StaffApproval cancel(UUID id) {
    db.inTx(() -> {
      var p = lock(id);
      decide(id, "cancelled");
      audit.record("approval.cancelled", null, p.summary(), null, null, Map.of("requestedBy", p.requestedName()));
    });
    return get(id);
  }
}
