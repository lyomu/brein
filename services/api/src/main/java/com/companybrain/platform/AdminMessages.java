package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Emails the owners and admins of one workspace, or of every active workspace on a plan (ADR 0041, stage 2). The console shows
 * how many people it reaches before sending, and the send is refused if that number has changed.
 */
@Service
class AdminMessages {
  private final PlatformDb db;
  private final PlatformOps ops;
  private final StaffAudit audit;
  private final Mailer mailer;

  AdminMessages(PlatformDb db, PlatformOps ops, StaffAudit audit, Mailer mailer) {
    this.db = db;
    this.ops = ops;
    this.audit = audit;
    this.mailer = mailer;
  }

  record AdminMessageRequest(@Nullable UUID workspaceId, @Nullable String plan, @Nullable String subject, @Nullable String body,
      @Nullable Integer confirmRecipients) {}

  record AdminMessagePreview(int recipients, int workspaces, List<String> sample) {}

  record AdminMessageSent(UUID id, int recipients, int delivered) {}

  private record Recipient(UUID workspaceId, String workspaceName, String name, String email) {}

  AdminMessagePreview preview(AdminMessageRequest r) {
    validate(r);
    var to = recipients(r);
    return new AdminMessagePreview(to.size(), (int) to.stream().map(Recipient::workspaceId).distinct().count(),
        to.stream().limit(5).map(x -> x.name() + " <" + x.email() + ">, " + x.workspaceName()).toList());
  }

  AdminMessageSent send(AdminMessageRequest r) {
    validate(r);
    var to = recipients(r);
    if (to.isEmpty()) throw ApiException.badRequest("no_recipients", "Nobody would receive this.");
    if (r.confirmRecipients() == null || r.confirmRecipients() != to.size()) {
      throw ApiException.conflict("audience_changed", "The number of people this reaches has changed. Check the preview again.");
    }
    UUID id = UUID.randomUUID();
    var me = audit.me();
    StaffAudit.Workspace w = r.workspaceId() == null ? null : ops.require(r.workspaceId()).forAudit();
    db.inTx(() -> {
      db.jdbc().sql("insert into platform.admin_messages (id, workspace_id, plan, subject, body, recipients, sent_by) values (?, ?, ?, ?, ?, ?, ?)")
          .params(id, r.workspaceId(), r.workspaceId() == null ? r.plan().strip() : null, r.subject().strip(), r.body().strip(), to.size(), me.name()).update();
      audit.record("admins.messaged", w, r.workspaceId() == null ? "plan " + r.plan().strip() : null, null, null,
          Map.of("subject", r.subject().strip(), "recipients", to.size()));
    });
    int delivered = 0;
    for (var x : to) {
      boolean ok = mailer.send(x.email(), r.subject().strip(), "Hello " + x.name() + ",\n\n" + r.body().strip() + "\n\n"
          + "You're receiving this from Company Brain as an owner or admin of " + x.workspaceName() + ".");
      if (ok) delivered++;
    }
    return new AdminMessageSent(id, to.size(), delivered);
  }

  private static void validate(AdminMessageRequest r) {
    boolean one = r.workspaceId() != null, plan = r.plan() != null && !r.plan().isBlank();
    if (one == plan) throw ApiException.badRequest("audience_required", "Choose one workspace, or a plan.");
    if (r.subject() == null || r.subject().isBlank() || r.subject().strip().length() > 200) {
      throw ApiException.badRequest("subject_required", "Give a subject under 200 characters.");
    }
    if (r.body() == null || r.body().isBlank() || r.body().length() > 10_000) {
      throw ApiException.badRequest("body_required", "Write the message, under 10,000 characters.");
    }
  }

  private List<Recipient> recipients(AdminMessageRequest r) {
    if (r.workspaceId() != null) ops.require(r.workspaceId());
    return db.jdbc().sql("select tenant_id, workspace_name, name, email from cb_workspace_admins(?, ?) order by workspace_name, name")
        .params(r.workspaceId(), r.plan() == null ? null : r.plan().strip())
        .query((rs, n) -> new Recipient(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4))).list();
  }
}
