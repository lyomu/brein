package com.companybrain.platform;

import com.companybrain.identity.Invitations;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.SlugRules;
import com.companybrain.tenancy.TenantDirectory;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/** Staff notes, rename, a new address and a fresh owner invitation (ADR 0041, stage 2). Each change says why and is recorded. */
@Service
class WorkspaceChanges {
  static final int OLD_ADDRESS_DAYS = 90;

  private final PlatformDb db;
  private final PlatformOps ops;
  private final StaffAudit audit;
  private final TenantDirectory directory;
  private final Invitations invitations;
  private final Mailer mailer;
  private final CbProperties props;
  private final org.springframework.data.redis.core.StringRedisTemplate redis;

  WorkspaceChanges(PlatformDb db, PlatformOps ops, StaffAudit audit, TenantDirectory directory, Invitations invitations, Mailer mailer, CbProperties props,
      org.springframework.data.redis.core.StringRedisTemplate redis) {
    this.redis = redis;
    this.db = db;
    this.ops = ops;
    this.audit = audit;
    this.directory = directory;
    this.invitations = invitations;
    this.mailer = mailer;
    this.props = props;
  }

  /**
   * The way back in for an owner who locked themselves out (ADR 0033 update): lifts the workspace's IP allow list and
   * its two-step requirement. A reason is required, it is in the staff audit log, and the workspace is told.
   */
  void resetSecurity(UUID id, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    var t = ops.require(id);
    db.inTx(() -> {
      db.jdbc().sql("select cb_reset_workspace_security(?)").param(id).query(Boolean.class).single();
      audit.record("workspace.security_reset", t.forAudit(), null, reason, null, Map.of("ipAllow", "cleared", "requireMfa", false));
      audit.tellWorkspace(id, "platform.workspace_security_reset", Map.of("ipAllow", "cleared", "requireMfa", false));
    });
    try {
      redis.convertAndSend("cb:workspace-settings", id.toString());
    } catch (RuntimeException e) {
      // Other instances catch up within 30 seconds.
    }
  }

  record WorkspaceNote(UUID id, OffsetDateTime createdAt, String authorName, String body) {}

  record OwnerInviteSent(String email, boolean mailed) {}

  WorkspaceNote addNote(UUID id, @Nullable String rawBody) {
    String body = rawBody == null ? "" : rawBody.strip();
    if (body.isEmpty()) throw ApiException.badRequest("note_empty", "Write the note first.");
    if (body.length() > 4000) throw ApiException.badRequest("note_too_long", "Keep a note under 4000 characters.");
    var t = ops.require(id);
    var me = audit.me();
    UUID noteId = UUID.randomUUID();
    OffsetDateTime[] at = {null};
    db.inTx(() -> {
      at[0] = db.jdbc().sql("insert into platform.workspace_notes (id, workspace_id, author_id, author_name, body) values (?, ?, ?, ?, ?) returning created_at")
          .params(noteId, id, me.id(), me.name(), body).query(OffsetDateTime.class).single();
      audit.record("workspace.note_added", t.forAudit(), noteId.toString(), null, null, null);
    });
    return new WorkspaceNote(noteId, at[0], me.name(), body);
  }

  /** Only whoever wrote a note may take it back. */
  void deleteNote(UUID id, UUID noteId) {
    var t = ops.require(id);
    var me = audit.me();
    UUID author = db.jdbc().sql("select author_id from platform.workspace_notes where id = ? and workspace_id = ?").params(noteId, id)
        .query((rs, n) -> rs.getObject(1, UUID.class)).optional().orElseThrow(() -> ApiException.notFound("Note not found."));
    if (!author.equals(me.id())) throw ApiException.forbidden("Only whoever wrote a note can delete it.");
    db.inTx(() -> {
      db.jdbc().sql("delete from platform.workspace_notes where id = ?").param(noteId).update();
      audit.record("workspace.note_deleted", t.forAudit(), noteId.toString(), null, null, null);
    });
  }

  void rename(UUID id, @Nullable String rawName, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    String name = rawName == null ? "" : rawName.strip();
    if (name.isEmpty()) throw ApiException.badRequest("invalid_name", "Give the workspace a name.");
    if (name.length() > 100) throw ApiException.badRequest("invalid_name", "Keep the name under 100 characters.");
    var t = ops.require(id);
    if (name.equals(t.name())) return;
    db.inTx(() -> {
      db.jdbc().sql("update tenants set name = ? where id = ?").params(name, id).update();
      audit.record("workspace.renamed", new StaffAudit.Workspace(id, t.slug(), name), null, reason, Map.of("name", t.name()), Map.of("name", name));
      audit.tellWorkspace(id, "platform.workspace_renamed", Map.of("from", t.name(), "to", name));
    });
    directory.evict(t.slug());
  }

  /** Moves the workspace to a new address. The old one sends people on for 90 days and nobody else can take it meanwhile. */
  void changeAddress(UUID id, @Nullable String rawAddress, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    String slug = SlugRules.normalise(rawAddress);
    var t = ops.require(id);
    if (slug.equals(t.slug())) throw ApiException.badRequest("same_address", "That is already this workspace's address.");
    boolean ownOld = db.jdbc().sql("select exists (select 1 from platform.old_addresses where slug = ? and workspace_id = ?)").params(slug, id)
        .query(Boolean.class).single();
    if (!ownOld && directory.slugTaken(slug)) throw ApiException.conflict("subdomain_taken", "That address is taken.");
    db.inTx(() -> {
      db.jdbc().sql("delete from platform.old_addresses where slug = ?").param(slug).update();
      db.jdbc().sql("""
              insert into platform.old_addresses (slug, workspace_id, expires_at) values (?, ?, now() + make_interval(days => ?))
              on conflict (slug) do update set workspace_id = excluded.workspace_id, expires_at = excluded.expires_at""")
          .params(t.slug(), id, OLD_ADDRESS_DAYS).update();
      db.jdbc().sql("update tenants set slug = ? where id = ?").params(slug, id).update();
      audit.record("workspace.address_changed", new StaffAudit.Workspace(id, slug, t.name()), null, reason, Map.of("address", t.slug()),
          Map.of("address", slug));
      audit.tellWorkspace(id, "platform.workspace_address_changed", Map.of("from", t.slug(), "to", slug));
    });
    directory.evict(t.slug());
    directory.evict(slug);
    String url = props.tenantUrl(slug);
    for (var owner : db.jdbc().sql("select name, email from cb_tenant_owners(?)").param(id).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).list()) {
      mailer.send(owner[1], t.name() + " has a new address on Company Brain",
          "Hello " + owner[0] + ",\n\n" + t.name() + " is now at " + url + ".\n\n"
              + "The old address, " + props.tenantUrl(t.slug()) + ", sends people to the new one for " + OLD_ADDRESS_DAYS + " days. "
              + "Update your bookmarks and any links you have shared. Everyone signs in again at the new address.\n\n"
              + "If you sign in with single sign-on, change the redirect address in your identity provider to " + url + "/api/v1/auth/sso/callback.");
    }
  }

  /** While no owner has joined, sends the owner invitation again, to the same or a corrected address. Earlier owner invitations stop working. */
  OwnerInviteSent sendOwnerInvite(UUID id, @Nullable String email, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    if (email == null || email.isBlank()) throw ApiException.badRequest("invalid_email", "Give the owner's email address.");
    var t = ops.require(id);
    if (!t.active()) throw ApiException.conflict("workspace_not_active", "Reactivate the workspace first.");
    boolean joined = db.jdbc().sql("select exists (select 1 from cb_tenant_owners(?))").param(id).query(Boolean.class).single();
    if (joined) throw ApiException.conflict("owner_joined", "An owner has already joined. They can invite people themselves.");
    var created = TenantContext.callAs(id, () -> invitations.replaceOwnerInvite(email));
    String to = created.invitation().email();
    audit.record("workspace.owner_invited", t.forAudit(), to, reason, null, Map.of("email", to));
    return new OwnerInviteSent(to, created.mailed());
  }
}
