package com.companybrain.platform;

import com.companybrain.identity.SignInHelp;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;

/** Finds a login by its email address and helps its owner sign in (ADR 0041, stage 2). Each step needs a reason, and the person is told. */
@Service
class Logins {
  private final PlatformDb db;
  private final PlatformOps ops;
  private final StaffAudit audit;
  private final SignInHelp help;
  private final Mailer mailer;

  Logins(PlatformDb db, PlatformOps ops, StaffAudit audit, SignInHelp help, Mailer mailer) {
    this.db = db;
    this.ops = ops;
    this.audit = audit;
    this.help = help;
    this.mailer = mailer;
  }

  record LoginWorkspace(UUID workspaceId, String slug, String name, String kind, String status) {}

  record Login(UUID userId, String email, String name, boolean twoStep, @Nullable OffsetDateTime lastSignIn, OffsetDateTime createdAt,
      List<LoginWorkspace> workspaces) {}

  Optional<Login> find(@Nullable String email) {
    if (email == null || email.isBlank()) throw ApiException.badRequest("email_required", "Give the full email address.");
    Login[] login = {null};
    var workspaces = new ArrayList<LoginWorkspace>();
    db.jdbc().sql("select * from cb_find_login(?) order by workspace_name").param(email.strip()).query((rs, n) -> {
      if (login[0] == null) {
        login[0] = new Login(rs.getObject("user_id", UUID.class), rs.getString("email"), rs.getString("name"), rs.getBoolean("mfa_enabled"),
            rs.getObject("last_login_at", OffsetDateTime.class), rs.getObject("created_at", OffsetDateTime.class), workspaces);
      }
      UUID w = rs.getObject("tenant_id", UUID.class);
      if (w != null) workspaces.add(new LoginWorkspace(w, rs.getString("slug"), rs.getString("workspace_name"), rs.getString("kind"), rs.getString("status")));
      return 0;
    }).list();
    return Optional.ofNullable(login[0]);
  }

  /** Clears the lock that too many failed sign-ins put on the address in one workspace. */
  void unlock(@Nullable String email, @Nullable UUID workspaceId, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    var found = member(email, workspaceId);
    help.clearLockout(found.workspace().workspaceId(), found.login().email());
    record(found, "login.unlocked", reason);
    mailer.send(found.login().email(), "Your Company Brain sign-in was unlocked",
        "Company Brain support cleared the lock that too many failed sign-ins put on your account in " + found.workspace().name() + ".\n\n"
            + "You can sign in again now. If you didn't ask for this, reply to this email.");
  }

  /** Sends the person a password reset link for one workspace, as if they had asked for it there. */
  void sendPasswordReset(@Nullable String email, @Nullable UUID workspaceId, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    var found = member(email, workspaceId);
    if (!"active".equals(found.workspace().status())) throw ApiException.conflict("member_not_active", "That person isn't active in this workspace.");
    help.sendPasswordReset(found.workspace().workspaceId(), found.login().email());
    record(found, "login.password_reset_sent", reason);
  }

  /** Signs the login out everywhere, in every workspace. */
  void endSessions(@Nullable String email, @Nullable String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    var login = find(email).orElseThrow(() -> ApiException.notFound("No login with that email address."));
    db.inTx(() -> {
      db.jdbc().sql("select cb_end_login_sessions(?)").param(login.userId()).query((rs, n) -> 0).list();
      audit.record("login.sessions_ended", null, login.email(), reason, null, null);
    });
    for (var w : login.workspaces()) audit.tellWorkspace(w.workspaceId(), "platform.login_sessions_ended", Map.of("email", login.email()));
    mailer.send(login.email(), "You were signed out of Company Brain",
        "Company Brain support signed you out on every device. Sign in again to carry on.\n\n"
            + "If you didn't ask for this, change your password and reply to this email.");
  }

  private record Found(Login login, LoginWorkspace workspace) {}

  private Found member(@Nullable String email, @Nullable UUID workspaceId) {
    if (workspaceId == null) throw ApiException.badRequest("workspace_required", "Choose the workspace.");
    var login = find(email).orElseThrow(() -> ApiException.notFound("No login with that email address."));
    var w = login.workspaces().stream().filter(x -> x.workspaceId().equals(workspaceId)).findFirst()
        .orElseThrow(() -> ApiException.notFound("That login isn't in this workspace."));
    return new Found(login, w);
  }

  private void record(Found f, String action, String reason) {
    var t = ops.require(f.workspace().workspaceId());
    db.inTx(() -> {
      audit.record(action, t.forAudit(), f.login().email(), reason, null, null);
      audit.tellWorkspace(t.id(), "platform." + action.replace('.', '_'), Map.of("email", f.login().email()));
    });
  }
}
