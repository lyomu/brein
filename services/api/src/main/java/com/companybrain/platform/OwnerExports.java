package com.companybrain.platform;

import com.companybrain.governance.Exports;
import com.companybrain.identity.LoginThrottle;
import com.companybrain.identity.Passwords;
import com.companybrain.identity.RecoveryCodes;
import com.companybrain.identity.SecretBox;
import com.companybrain.identity.Totp;
import com.companybrain.identity.Users;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Gives a workspace's owners their data when they can't sign in, for example while it is suspended or about to be
 * deleted. Staff can only send the link. Opening it takes an owner's own email, password and second factor.
 */
@Service
class OwnerExports {
  static final int VALID_DAYS = 7;
  private static final String SCOPE = "export-link";

  record ExportLinkSent(int owners) {}

  private record Owner(UUID userId, String name, String email) {}

  private final PlatformDb db;
  private final PlatformOps ops;
  private final StaffAudit audit;
  private final Exports exports;
  private final Users users;
  private final Passwords passwords;
  private final Totp totp;
  private final SecretBox secrets;
  private final RecoveryCodes recoveryCodes;
  private final LoginThrottle throttle;
  private final Mailer mailer;
  private final CbProperties props;

  OwnerExports(PlatformDb db, PlatformOps ops, StaffAudit audit, Exports exports, Users users, Passwords passwords, Totp totp, SecretBox secrets,
      RecoveryCodes recoveryCodes, LoginThrottle throttle, Mailer mailer, CbProperties props) {
    this.db = db;
    this.ops = ops;
    this.audit = audit;
    this.exports = exports;
    this.users = users;
    this.passwords = passwords;
    this.totp = totp;
    this.secrets = secrets;
    this.recoveryCodes = recoveryCodes;
    this.throttle = throttle;
    this.mailer = mailer;
    this.props = props;
  }

  private List<Owner> owners(UUID workspace) {
    return db.jdbc().sql("select user_id, name, email from cb_tenant_owners(?)").param(workspace)
        .query((rs, n) -> new Owner(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).list();
  }

  ExportLinkSent send(UUID workspace, String rawReason) {
    String reason = StaffAudit.reason(rawReason);
    var t = ops.require(workspace);
    var owners = owners(workspace);
    if (owners.isEmpty()) throw ApiException.conflict("no_owner", "This workspace has no active owner to send it to.");
    String token = Tokens.random();
    db.inTx(() -> {
      db.jdbc().sql("insert into platform.export_links (id, workspace_id, token_hash, created_by, expires_at) values (?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), workspace, Tokens.sha256(token), audit.me().name(), OffsetDateTime.now().plusDays(VALID_DAYS)).update();
      audit.record("workspace.export_link_sent", t.forAudit(), null, reason, null, Map.of("owners", owners.size()));
      audit.tellWorkspace(workspace, "platform.export_link_sent", Map.of("owners", owners.size()));
      int sent = 0;
      for (var o : owners) {
        if (mailer.send(o.email(), "Download your data from " + t.name(), "Hello " + o.name() + ",\n\nYou can download an export of the " + t.name()
            + " workspace here: " + props.rootUrl() + "/workspace-export?token=" + token
            + "\n\nYou will be asked for your Company Brain email, password and, if you use one, your authenticator code. The link works for " + VALID_DAYS
            + " days, and only for owners of the workspace.")) sent++;
      }
      if (sent == 0) throw new ApiException(HttpStatus.BAD_GATEWAY, "mail_failed", "The email could not be sent. Check the mail settings and try again.");
    });
    return new ExportLinkSent(owners.size());
  }

  /** Writes the export to a temporary file, which the caller streams and deletes. */
  Path open(String token, String email, String password, @Nullable String code) {
    String who = email == null ? "" : email;
    throttle.check(SCOPE, who);
    record Link(UUID id, UUID workspace) {}
    var link = db.jdbc().sql("select id, workspace_id from platform.export_links where token_hash = ? and expires_at > now()").param(Tokens.sha256(token == null ? "" : token))
        .query((rs, n) -> new Link(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class))).optional()
        .orElseThrow(() -> ApiException.badRequest("invalid_link", "This link is invalid or has expired. Ask for a new one."));
    var user = users.findByEmail(who).orElse(null);
    boolean known = passwords.matches(password, user == null ? null : user.passwordHash());
    if (!known || owners(link.workspace()).stream().noneMatch(o -> o.userId().equals(user.id()))) {
      throttle.failed(SCOPE, who);
      throw ApiException.unauthorized("That email and password don't match an owner of this workspace.");
    }
    if (user.mfaEnabled()) {
      String c = code == null ? "" : code.strip();
      if (c.isEmpty()) throw new ApiException(HttpStatus.UNAUTHORIZED, "code_required", "Enter a code from your authenticator app.");
      boolean ok = RecoveryCodes.looksLikeRecoveryCode(c) ? recoveryCodes.consume(user.id(), c) : totp.verify(secrets.open(user.mfaSecretEnc()), c);
      if (!ok) {
        throttle.failed(SCOPE, who);
        throw new ApiException(HttpStatus.UNAUTHORIZED, "invalid_code", "That code isn't right.");
      }
    }
    throttle.succeeded(SCOPE, who);
    Path file = TenantContext.callAs(link.workspace(), () -> exports.workspaceByLink(user.id(), user.name()));
    db.jdbc().sql("update platform.export_links set last_used_at = now() where id = ?").param(link.id()).update();
    return file;
  }
}
