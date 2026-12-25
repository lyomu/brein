package com.companybrain.mail;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.annotation.Transactional;

/**
 * Connected mailboxes (ADR 0037). A personal mailbox is private to the person who connected it; a
 * shared one (support@, sales@) is connected once by a manager and worked by its members. The
 * mailbox's password is sealed with the workspace's key and is never returned.
 */
@Service
public class Mailboxes {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final MailVault vault;
  private final MailConnector connector;
  private final DnsResolver dns;
  private final TransactionTemplate tx;

  Mailboxes(JdbcClient jdbc, PermissionService permissions, AuditLog audit, MailVault vault, MailConnector connector, DnsResolver dns,
      PlatformTransactionManager txManager) {
    this.tx = new TransactionTemplate(txManager);
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.vault = vault;
    this.connector = connector;
    this.dns = dns;
  }

  public record ServerSettings(String imapHost, int imapPort, String imapTls, @Nullable String smtpHost, @Nullable Integer smtpPort, String smtpTls,
      @Schema(allowableValues = {"known", "dns", "guess"}) String source) {}

  public record MailboxView(UUID id, String address, @Schema(allowableValues = {"personal", "shared"}) String kind, @Nullable UUID ownerId,
      String displayName, String imapHost, int imapPort, String imapTls, @Nullable String smtpHost, @Nullable Integer smtpPort, String smtpTls,
      String username, @Schema(allowableValues = {"brain", "own_smtp"}) String sendVia,
      @Schema(allowableValues = {"new", "ok", "needs_attention"}) String health, String healthDetail, @Nullable OffsetDateTime lastSync,
      int backfillDays, int memberCount, boolean canManage, String signature) {}

  public record Connect(String address, String kind, @Nullable String displayName, ServerSettings server, @Nullable String username, String password,
      @Nullable String sendVia, @Nullable Integer backfillDays, @Nullable List<UUID> members) {}

  private static final Map<String, ServerSettings> KNOWN = Map.of(
      "gmail.com", new ServerSettings("imap.gmail.com", 993, "tls", "smtp.gmail.com", 587, "starttls", "known"),
      "outlook.com", new ServerSettings("outlook.office365.com", 993, "tls", "smtp.office365.com", 587, "starttls", "known"),
      "zoho.com", new ServerSettings("imap.zoho.com", 993, "tls", "smtp.zoho.com", 587, "starttls", "known"));

  private UUID me() {
    var me = CurrentUser.require();
    if (!me.isTenantUser() || !isMember(me.membershipId())) throw ApiException.forbidden("Mail is for workspace members.");
    return me.membershipId();
  }

  private boolean isMember(UUID membershipId) {
    return jdbc.sql("select count(*) from memberships where id = :id and kind = 'member' and status = 'active'").param("id", membershipId)
        .query(Integer.class).single() > 0;
  }

  boolean manager(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  /** Server settings for an address: a few well-known hosts, then the domain's own SRV records, then the usual names. */
  @Transactional(readOnly = true)
  public ServerSettings discover(String address) {
    me();
    int at = address == null ? -1 : address.lastIndexOf('@');
    if (at < 1) throw ApiException.badRequest("invalid_address", "Enter a full email address.");
    String domain = address.substring(at + 1).strip().toLowerCase(Locale.ROOT);
    var known = KNOWN.get(domain);
    if (known != null) return known;
    var imaps = dns.lookup("_imaps._tcp." + domain, "SRV");
    var submission = dns.lookup("_submission._tcp." + domain, "SRV");
    if (!imaps.isEmpty()) {
      String[] p = imaps.get(0).split(" ");
      if (p.length >= 4) {
        String smtp = submission.isEmpty() ? "smtp." + domain : submission.get(0).split(" ")[3].replaceAll("\\.$", "");
        int smtpPort = submission.isEmpty() ? 587 : Integer.parseInt(submission.get(0).split(" ")[2]);
        return new ServerSettings(p[3].replaceAll("\\.$", ""), Integer.parseInt(p[2]), "tls", smtp, smtpPort, "starttls", "dns");
      }
    }
    return new ServerSettings("imap." + domain, 993, "tls", "smtp." + domain, 587, "starttls", "guess");
  }

  private static final String SELECT = """
      select b.id, b.address, b.kind, b.owner_id, b.display_name, b.imap_host, b.imap_port, b.imap_tls, b.smtp_host, b.smtp_port, b.smtp_tls,
             b.username, b.send_via, b.health, b.health_detail, b.last_sync, b.backfill_days,
             (select count(*) from mailbox_members m where m.mailbox_id = b.id), b.signature
      from mailboxes b""";

  private MailboxView row(java.sql.ResultSet rs, boolean manager, UUID me) throws java.sql.SQLException {
    UUID owner = rs.getObject(4, UUID.class);
    return new MailboxView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), owner, rs.getString(5), rs.getString(6), rs.getInt(7),
        rs.getString(8), rs.getString(9), rs.getObject(10, Integer.class), rs.getString(11), rs.getString(12), rs.getString(13), rs.getString(14),
        rs.getString(15), rs.getObject(16, OffsetDateTime.class), rs.getInt(17), rs.getInt(18), manager || me.equals(owner), rs.getString(19));
  }

  /** The mailboxes the person may open: their own, shared ones they belong to, and (for managers) every shared one. */
  @Transactional(readOnly = true)
  public List<MailboxView> mine() {
    UUID me = me();
    boolean mgr = manager(me);
    return jdbc.sql(SELECT + """
         \s where b.disconnected_at is null and (b.owner_id = :me
              or (b.kind = 'shared' and (:mgr or exists (select 1 from mailbox_members m where m.mailbox_id = b.id and m.membership_id = :me))))
         order by b.kind, b.address""").param("me", me).param("mgr", mgr)
        .query((rs, n) -> row(rs, mgr && "shared".equals(rs.getString(3)), me)).list();
  }

  @Transactional(readOnly = true)
  public MailboxView get(UUID id) {
    return mine().stream().filter(b -> b.id().equals(id)).findFirst().orElseThrow(() -> ApiException.notFound("That mailbox doesn't exist."));
  }

  /** Sets the signature added under messages sent from the mailbox: by its owner, or for a shared inbox by a manager. */
  @Transactional
  public MailboxView setSignature(UUID id, @Nullable String signature) {
    var box = get(id);
    if (!box.canManage()) throw ApiException.forbidden("Only the mailbox's owner, or a manager for a shared inbox, can change its signature.");
    String sig = signature == null ? "" : signature.strip();
    if (sig.length() > 2000) throw ApiException.badRequest("invalid_signature", "Keep the signature under 2,000 characters.");
    jdbc.sql("update mailboxes set signature = :s where id = :id").param("s", sig).param("id", id).update();
    return get(id);
  }

  /** Whether the person may read and work this mailbox. Other mail code calls this before touching any message. */
  @Transactional(readOnly = true)
  public boolean canOpen(UUID mailboxId, UUID membershipId) {
    return jdbc.sql("""
         select count(*) from mailboxes b where b.id = :id and b.disconnected_at is null and (b.owner_id = :me
           or (b.kind = 'shared' and exists (select 1 from mailbox_members m where m.mailbox_id = b.id and m.membership_id = :me)))""")
        .param("id", mailboxId).param("me", membershipId).query(Integer.class).single() > 0;
  }

  /**
   * Connects a mailbox. Checks the settings against the real host first; nothing is saved if they
   * fail. The network check runs outside any database transaction.
   */
  public MailboxView connect(Connect req) {
    record Checked(UUID me, String address, boolean shared, String user, MailConnector.Settings settings) {}
    var c = tx.execute(status -> {
      UUID me = me();
      String address = req.address() == null ? "" : req.address().strip().toLowerCase(Locale.ROOT);
      if (!address.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) throw ApiException.badRequest("invalid_address", "Enter a full email address.");
      boolean shared = "shared".equals(req.kind());
      if (!shared && !"personal".equals(req.kind())) throw ApiException.badRequest("invalid_kind", "A mailbox is personal or shared.");
      if (shared && !manager(me)) throw ApiException.forbidden("Only people who manage the workspace can connect a shared inbox.");
      var s = req.server();
      if (s == null || s.imapHost() == null || s.imapHost().isBlank()) throw ApiException.badRequest("invalid_server", "Give the incoming (IMAP) server.");
      String smtpTls = s.smtpTls() == null ? "starttls" : s.smtpTls();
      for (String tls : new String[] {s.imapTls(), smtpTls})
        if (!List.of("tls", "starttls", "none").contains(tls)) throw ApiException.badRequest("invalid_tls", "Encryption is tls, starttls or none.");
      if (("none".equals(s.imapTls()) || "none".equals(smtpTls)) && !manager(me))
        throw ApiException.forbidden("Connections without encryption need a manager's approval.");
      if (req.password() == null || req.password().isEmpty()) throw ApiException.badRequest("invalid_password", "Enter the mailbox password or app password.");
      if (jdbc.sql("select count(*) from mailboxes where address = :a and disconnected_at is null").param("a", address).query(Integer.class).single() > 0)
        throw ApiException.conflict("mailbox_exists", "That address is already connected.");
      String user = req.username() == null || req.username().isBlank() ? address : req.username().strip();
      return new Checked(me, address, shared, user, new MailConnector.Settings(s.imapHost().strip(), s.imapPort(), s.imapTls(), s.smtpHost(), s.smtpPort(), smtpTls, user, req.password()));
    });
    String problem = connector.test(c.settings());
    if (problem != null) throw ApiException.badRequest("connection_failed", problem);
    return tx.execute(status -> save(c.me(), c.address(), c.shared(), req, c.user()));
  }

  private MailboxView save(UUID me, String address, boolean shared, Connect req, String user) {
    var s = req.server();
    UUID id = UUID.randomUUID();
    String sendVia = "own_smtp".equals(req.sendVia()) ? "own_smtp" : "brain";
    jdbc.sql("""
         insert into mailboxes (id, tenant_id, address, kind, owner_id, display_name, imap_host, imap_port, imap_tls, smtp_host, smtp_port, smtp_tls,
           username, credentials, send_via, backfill_days, created_by)
         values (:id, cb_current_tenant(), :a, :k, :o, :dn, :ih, :ip, :it, :sh, :sp, :st, :u, :c, :sv, :bd, :me)""")
        .param("id", id).param("a", address).param("k", shared ? "shared" : "personal").param("o", shared ? null : me)
        .param("dn", req.displayName() == null ? "" : req.displayName().strip()).param("ih", s.imapHost().strip()).param("ip", s.imapPort())
        .param("it", s.imapTls()).param("sh", s.smtpHost()).param("sp", s.smtpPort()).param("st", s.smtpTls() == null ? "starttls" : s.smtpTls())
        .param("u", user).param("c", vault.seal(req.password())).param("sv", sendVia)
        .param("bd", req.backfillDays() == null ? 90 : Math.max(0, Math.min(3650, req.backfillDays()))).param("me", me).update();
    if (shared && req.members() != null) {
      for (UUID m : req.members().stream().distinct().toList()) addMember(id, m);
    }
    audit.record("mailbox.connected", "mailbox", id, Map.of("address", address, "kind", shared ? "shared" : "personal"));
    return mine().stream().filter(b -> b.id().equals(id)).findFirst().orElseThrow();
  }

  private void addMember(UUID mailboxId, UUID membershipId) {
    if (!isMember(membershipId)) throw ApiException.badRequest("invalid_member", "Only workspace members can use a shared inbox.");
    jdbc.sql("insert into mailbox_members (tenant_id, mailbox_id, membership_id) values (cb_current_tenant(), :b, :m) on conflict do nothing")
        .param("b", mailboxId).param("m", membershipId).update();
  }

  public record MailboxMember(UUID membershipId, String name) {}

  /** The people who can work a shared inbox, for anyone who can see it. */
  @Transactional(readOnly = true)
  public List<MailboxMember> members(UUID id) {
    get(id);
    return jdbc.sql("select m.id, u.name from mailbox_members b join memberships m on m.id = b.membership_id join users u on u.id = m.user_id where b.mailbox_id = :b order by lower(u.name)")
        .param("b", id).query((rs, n) -> new MailboxMember(rs.getObject(1, UUID.class), rs.getString(2))).list();
  }

  /** Replaces the people who can work a shared inbox. Managers only. */
  @Transactional
  public MailboxView setMembers(UUID id, List<UUID> members) {
    UUID me = me();
    if (!manager(me)) throw ApiException.forbidden("Only people who manage the workspace can change who uses a shared inbox.");
    var box = get(id);
    if (!"shared".equals(box.kind())) throw ApiException.badRequest("not_shared", "Only shared inboxes have members.");
    jdbc.sql("delete from mailbox_members where mailbox_id = :b").param("b", id).update();
    for (UUID m : members.stream().distinct().toList()) addMember(id, m);
    audit.record("mailbox.members_changed", "mailbox", id, Map.of("count", members.size()));
    return get(id);
  }

  /** Disconnects a mailbox. Its synced mail is kept for 30 days (ADR 0037) and then removed by the clean-up job. */
  @Transactional
  public void disconnect(UUID id) {
    UUID me = me();
    var box = get(id);
    if (!box.canManage()) throw ApiException.forbidden("Only the mailbox's owner or a manager can disconnect it.");
    jdbc.sql("update mailboxes set disconnected_at = now(), credentials = '' where id = :id").param("id", id).update();
    audit.record("mailbox.disconnected", "mailbox", id, Map.of("address", box.address()));
  }

  /** Settings with the opened password, for the sync and send workers only. */
  @Transactional(readOnly = true)
  public MailConnector.Settings settings(UUID id) {
    return jdbc.sql("select imap_host, imap_port, imap_tls, smtp_host, smtp_port, smtp_tls, username, credentials from mailboxes where id = :id and disconnected_at is null")
        .param("id", id).query((rs, n) -> new MailConnector.Settings(rs.getString(1), rs.getInt(2), rs.getString(3), rs.getString(4),
            rs.getObject(5, Integer.class), rs.getString(6), rs.getString(7), vault.open(rs.getString(8))))
        .optional().orElseThrow(() -> ApiException.notFound("That mailbox doesn't exist."));
  }
}
