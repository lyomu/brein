package com.companybrain.supportaccess;

import com.companybrain.audit.AuditLog;
import com.companybrain.identity.SessionAuth;
import com.companybrain.identity.SupportGate;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Authorities;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Mailer;
import com.companybrain.shared.SessionUser;
import com.companybrain.shared.SupportContext;
import com.companybrain.shared.TenantContext;
import com.companybrain.tenancy.TenantDirectory;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.sql.Array;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Support sessions inside the workspace (ADR 0041 decisions 30-32). A session is checked against the database on every request, so
 * leaving, revoking or running out of time ends it on the next one. Every read it makes is kept, and the workspace's owners and
 * admins are told when it starts and ends.
 */
@Service
class SupportSessions implements SupportGate {
  private static final Logger log = LoggerFactory.getLogger(SupportSessions.class);
  private static final DateTimeFormatter WHEN = DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm 'UTC'").withZone(ZoneOffset.UTC);
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final AuditLog audit;
  private final SupportTokens tokens;
  private final SessionAuth sessions;
  private final Mailer mailer;
  private final CbProperties props;
  private final TenantDirectory tenants;

  SupportSessions(JdbcClient jdbc, PlatformTransactionManager txManager, AuditLog audit, SupportTokens tokens, SessionAuth sessions,
      Mailer mailer, CbProperties props, TenantDirectory tenants) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(txManager);
    this.audit = audit;
    this.tokens = tokens;
    this.sessions = sessions;
    this.mailer = mailer;
    this.props = props;
    this.tenants = tenants;
  }

  static String actorName(String staffName) {
    return "Company Brain support (" + staffName + ")";
  }

  // ---- The gate the security chain asks ----

  @Override
  public Optional<SupportContext.Session> check(UUID sessionId, UUID tenantId) {
    return TenantContext.callAs(tenantId, () -> tx.execute(s -> jdbc.sql("""
            select s.id, s.tenant_id, s.staff_id, s.staff_name, s.areas, s.ends_at, s.repairs, s.kind from support_sessions s
            join support_grants g on g.id = s.grant_id
            where s.id = ? and s.entered_at is not null and s.ended_at is null and s.ends_at > now()
              and g.status = 'active' and g.expires_at > now()""")
        .param(sessionId).query(SupportSessions::session).optional()));
  }

  @Override
  public boolean allows(String method, String path, SupportContext.Session session) {
    return SupportRoutes.allows(method, path, session.areas(), session.repairs());
  }

  /** Every read is kept; the first read of each address in a session also goes into both audit logs. */
  @Override
  public void viewed(SupportContext.Session session, String path) {
    try {
      TenantContext.callAs(session.tenantId(), () -> tx.execute(s -> {
        boolean first = jdbc.sql("select not exists (select 1 from support_views where session_id = ? and path = ?)")
            .params(session.id(), path).query(Boolean.class).single();
        jdbc.sql("insert into support_views (id, tenant_id, session_id, path) values (?, ?, ?, ?)")
            .params(UUID.randomUUID(), session.tenantId(), session.id(), path).update();
        if (first) {
          audit.recordAs("platform", session.staffId(), actorName(session.staffName()), "support.viewed", "support_session", session.id(),
              Map.of("path", path));
          staffAudit(session.id(), "support.viewed", path, "{}");
        }
        return null;
      }));
    } catch (RuntimeException e) {
      log.warn("A support read could not be recorded: {}", e.toString());
    }
  }

  // ---- Entering and leaving ----

  /** Uses the console's one-time link on the workspace's own address, and signs the browser in as the support session. */
  SupportContext.Session enter(String token, HttpServletRequest http, HttpServletResponse res) {
    UUID tenantId = TenantContext.current().orElseThrow(() -> ApiException.badRequest("wrong_host", "Open the link on the workspace's address."));
    var entry = tokens.consume(token).filter(e -> e.tenantId().equals(tenantId))
        .orElseThrow(() -> ApiException.badRequest("invalid_link", "This support link has been used or has run out. Start the session again from the console."));
    var session = tx.execute(s -> jdbc.sql("""
            update support_sessions set entered_at = now()
            where id = ? and entered_at is null and ended_at is null and ends_at > now()
            returning id, tenant_id, staff_id, staff_name, areas, ends_at, repairs, kind""")
        .param(entry.sessionId()).query(SupportSessions::session).optional()).orElseThrow(() -> ApiException.badRequest("invalid_link", "This support session has ended. Start a new one from the console."));
    tx.executeWithoutResult(s -> {
      audit.recordAs("platform", session.staffId(), actorName(session.staffName()), "support.started", "support_session", session.id(),
          Map.of("areas", List.copyOf(session.areas()), "endsAt", session.endsAt().toString()));
      staffAudit(session.id(), "support.started", null, "{\"areas\": \"" + String.join(",", session.areas()) + "\"}");
    });
    sessions.signIn(http, res, SessionUser.support(session.staffId(), tenantId, session.id(), session.staffName()), Authorities.SUPPORT);
    // Break-glass is for security incidents: the workspace is told when it ends, within the hour, not while it is under way (ADR 0050).
    if (SupportContext.BREAK_GLASS.equals(session.kind())) return session;
    tellAdmins(tenantId, "Company Brain support has started a session",
        session.staffName() + " from Company Brain support has started a session in your workspace. It can open: "
            + describe(session.areas()) + "."
            + (session.repairs().isEmpty() ? " It can't change anything." : " It can make only the repairs you allowed: " + describeRepairs(session.repairs()) + ".")
            + " It ends by " + WHEN.format(session.endsAt()) + " at the latest.\n\n"
            + "You can see every page support opens, and end the session at any time, in Administration > Support access:\n"
            + props.workspaceUrl(slug(tenantId)) + "/admin/support");
    return session;
  }

  /** The current support session, for the banner. */
  SupportContext.Session current() {
    return SupportContext.current().orElseThrow(() -> ApiException.unauthorized("Not in a support session."));
  }

  /** Staff leave: the session ends now and the browser is signed out. */
  void leave(HttpServletRequest http) {
    var session = current();
    end(session.tenantId(), List.of(session.id()), "left");
    sessions.signOut(http);
  }

  /**
   * Ends open sessions, writes both audit logs and tells the workspace's admins. Runs in the workspace's context. Returns how many
   * were still open.
   */
  int end(UUID tenantId, List<UUID> sessionIds, String reason) {
    if (sessionIds.isEmpty()) return 0;
    record Ended(UUID id, UUID staffId, String staffName, long views, String kind, String reason, long changes) {}
    var ended = TenantContext.callAs(tenantId, () -> tx.execute(s -> {
      var rows = jdbc.sql("""
              update support_sessions s set ended_at = now(), end_reason = :reason
              where s.id in (:ids) and s.ended_at is null
              returning s.id, s.staff_id, s.staff_name, (select count(*) from support_views v where v.session_id = s.id), s.kind,
                (select g.reason from support_grants g where g.id = s.grant_id),
                (select count(*) from support_repairs r where r.session_id = s.id)""")
          .params(Map.of("reason", reason, "ids", sessionIds))
          .query((rs, n) -> new Ended(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getLong(4), rs.getString(5),
              rs.getString(6), rs.getLong(7))).list();
      for (var e : rows) {
        audit.recordAs("platform", e.staffId(), actorName(e.staffName()), "support.ended", "support_session", e.id(),
            Map.of("reason", reason, "views", e.views()));
        staffAudit(e.id(), "support.ended", null, "{\"reason\": \"" + reason + "\"}");
      }
      return rows;
    }));
    for (var e : ended) {
      if (SupportContext.BREAK_GLASS.equals(e.kind())) {
        tellAdmins(tenantId, "Company Brain used emergency access to your workspace",
            e.staffName() + " from Company Brain support used emergency (break-glass) access to your workspace while responding to a security "
                + "incident. Two Company Brain owners approved it. It was read-only, lasted at most one hour, and has now ended. It opened "
                + e.views() + (e.views() == 1 ? " page" : " pages") + ".\n\nThe reason given: " + e.reason() + "\n\n"
                + "Every page it opened is listed in Administration > Support access:\n" + props.workspaceUrl(slug(tenantId)) + "/admin/support");
        continue;
      }
      String why = switch (reason) {
        case "left" -> "Support has left.";
        case "revoked" -> "Access was revoked.";
        default -> "Its time ran out.";
      };
      tellAdmins(tenantId, "Company Brain support's session has ended",
          "The session " + e.staffName() + " from Company Brain support had in your workspace has ended. " + why
              + " It opened " + e.views() + (e.views() == 1 ? " page" : " pages")
              + (e.changes() > 0 ? " and made " + e.changes() + (e.changes() == 1 ? " repair" : " repairs") : "")
              + ". The full list is in Administration > Support access:\n"
              + props.workspaceUrl(slug(tenantId)) + "/admin/support");
    }
    return ended.size();
  }

  /** Every minute: closes sessions and grants whose time has run out, so the workspace is told. */
  @Scheduled(fixedDelayString = "${cb.support.poll-millis:60000}", initialDelayString = "${cb.support.poll-millis:60000}")
  void expire() {
    List<UUID> due = jdbc.sql("select tenant_id from cb_support_due()").query(UUID.class).list();
    for (UUID tenantId : due) {
      try {
        record Unused(String staffName, String reason) {}
        var unused = new java.util.ArrayList<Unused>();
        var open = TenantContext.callAs(tenantId, () -> tx.execute(s -> {
          // Break-glass access that ran out without being used: the workspace is still told it was approved.
          unused.addAll(jdbc.sql("""
                  update support_grants g set status = 'expired' where g.status = 'active' and g.expires_at <= now() and g.kind = 'break_glass'
                    and not exists (select 1 from support_sessions s where s.grant_id = g.id)
                  returning g.requested_by, g.reason""").query((rs, n) -> new Unused(rs.getString(1), rs.getString(2))).list());
          jdbc.sql("update support_grants set status = 'expired' where status = 'active' and expires_at <= now()").update();
          return jdbc.sql("select id from support_sessions where ended_at is null and ends_at <= now()").query(UUID.class).list();
        }));
        end(tenantId, open, "expired");
        for (var u : unused) {
          tellAdmins(tenantId, "Company Brain approved emergency access to your workspace",
              "Two Company Brain owners approved emergency (break-glass) access to your workspace for " + u.staffName()
                  + " while responding to a security incident. It was read-only, for one hour, and was not used. It has now ended.\n\n"
                  + "The reason given: " + u.reason() + "\n\nYou can see it in Administration > Support access:\n"
                  + props.workspaceUrl(slug(tenantId)) + "/admin/support");
        }
      } catch (RuntimeException e) {
        log.warn("Closing support access that ran out failed for a workspace: {}", e.toString());
      }
    }
  }

  // ---- Helpers ----

  /** The staff audit log entry for something a support session did (written by a narrow database function). */
  void staffAudit(UUID sessionId, String action, String target, String detailsJson) {
    jdbc.sql("select cb_support_audit(?, ?, ?, cast(? as jsonb))").params(sessionId, action, target, detailsJson).query((rs, n) -> 1).list();
  }

  /** Emails the workspace's owners and admins. Mail failures never undo what happened. */
  void tellAdmins(UUID tenantId, String subject, String body) {
    try {
      List<String> to = TenantContext.callAs(tenantId, () -> tx.execute(s -> jdbc.sql("""
              select distinct lower(u.email) from memberships m join users u on u.id = m.user_id
              join role_assignments a on a.principal_type = 'membership' and a.principal_id = m.id and a.scope_type = 'tenant'
                and (a.expires_at is null or a.expires_at > now())
              join roles r on r.id = a.role_id and r.key in ('owner', 'admin')
              where m.status = 'active'""").query(String.class).list()));
      for (String email : to) mailer.send(email, subject, body + "\n\nCompany Brain");
    } catch (RuntimeException e) {
      log.warn("Telling a workspace's admins about support access failed: {}", e.toString());
    }
  }

  private String slug(UUID tenantId) {
    return tenants.findById(tenantId).map(TenantDirectory.Tenant::slug).orElse("");
  }

  static String describe(Set<String> areas) {
    var parts = new java.util.ArrayList<String>();
    if (areas.contains(SupportContext.WORK)) parts.add("projects, tasks and shared wiki pages");
    if (areas.contains(SupportContext.SETTINGS)) parts.add("workspace settings, roles and integrations (never their secrets)");
    return String.join(", and ", parts);
  }

  /** id, tenant_id, staff_id, staff_name, areas, ends_at, repairs, kind */
  static SupportContext.Session session(java.sql.ResultSet rs, int n) throws SQLException {
    return new SupportContext.Session(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4),
        areas(rs.getArray(5)), rs.getObject(6, OffsetDateTime.class), areas(rs.getArray(7)), rs.getString(8));
  }

  static String describeRepairs(Set<String> repairs) {
    var parts = new java.util.ArrayList<String>();
    if (repairs.contains("restore")) parts.add("restore archived projects and deleted wiki pages");
    if (repairs.contains("workflow")) parts.add("move tasks between statuses and reassign tasks");
    if (repairs.contains("sharing")) parts.add("change who in the workspace can see a project or wiki page");
    if (repairs.contains("integrations")) parts.add("run an integration's sync again");
    return String.join("; ", parts);
  }

  static Set<String> areas(Array array) throws SQLException {
    if (array == null) return Set.of();
    return Set.copyOf(new LinkedHashSet<>(Arrays.asList((String[]) array.getArray())));
  }

  /** The signed-in support session's id, or nothing. */
  static Optional<UUID> currentSessionId() {
    return CurrentUser.get().filter(SessionUser::isSupport).map(SessionUser::membershipId);
  }
}
