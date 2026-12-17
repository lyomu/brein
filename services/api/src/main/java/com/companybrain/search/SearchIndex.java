package com.companybrain.search;

import com.companybrain.access.Permissions;
import com.companybrain.shared.TenantContext;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Keeps search documents in step with the items they describe. Owning modules call a refresh
 * method in the same transaction as their change, so the index commits or rolls back with it.
 * Each refresh rebuilds the item's document from its tables, or removes it when the item is gone
 * or shouldn't be found (a deactivated person).
 */
@Service
public class SearchIndex {
  /** Bump when what a document holds changes; every workspace is then rebuilt on start-up. */
  static final int VERSION = 1;

  static final String PERSON = "person";
  static final String TEAM = "team";
  static final String DEPARTMENT = "department";
  static final String LOCATION = "location";

  private final JdbcClient jdbc;
  private final TransactionTemplate eachTenant;

  SearchIndex(JdbcClient jdbc, PlatformTransactionManager tx) {
    this.jdbc = jdbc;
    this.eachTenant = new TransactionTemplate(tx);
    this.eachTenant.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
  }

  record Doc(String type, UUID sourceId, String title, String subtitle, String body, String link) {}

  @Transactional(propagation = Propagation.MANDATORY)
  public void refreshPerson(UUID membershipId) {
    var doc = jdbc.sql("""
            select u.name, u.email, p.job_title, d.name, l.name,
                   (select string_agg(t.name, ', ' order by t.name)
                    from team_members tm join teams t on t.id = tm.team_id
                    where tm.membership_id = m.id)
            from memberships m
            join users u on u.id = m.user_id
            left join employee_profiles p on p.membership_id = m.id
            left join departments d on d.id = p.department_id
            left join locations l on l.id = p.location_id
            where m.id = ? and m.status = 'active'""")
        .param(membershipId)
        .query((rs, n) -> {
          String name = rs.getString(1);
          String email = rs.getString(2);
          String subtitle = join(" · ", rs.getString(3), rs.getString(4));
          // The address as separate words, so any part of it matches as you type.
          String body = join("\n", rs.getString(5), rs.getString(6), email.replaceAll("[^\\p{L}\\p{N}]+", " "));
          return new Doc(PERSON, membershipId, name, subtitle, body, "/people/directory?q=" + encode(name));
        })
        .optional();
    save(PERSON, membershipId, doc.orElse(null));
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void refreshTeam(UUID teamId) {
    var doc = jdbc.sql("""
            select t.name, d.name from teams t join departments d on d.id = t.department_id where t.id = ?""")
        .param(teamId)
        .query((rs, n) -> new Doc(TEAM, teamId, rs.getString(1), rs.getString(2), "", "/people/teams#team-" + teamId))
        .optional();
    save(TEAM, teamId, doc.orElse(null));
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void refreshDepartment(UUID departmentId) {
    var doc = jdbc.sql("""
            select d.name, parent.name,
                   (select string_agg(t.name, ', ' order by t.name) from teams t where t.department_id = d.id)
            from departments d left join departments parent on parent.id = d.parent_id where d.id = ?""")
        .param(departmentId)
        .query((rs, n) -> new Doc(DEPARTMENT, departmentId, rs.getString(1),
            rs.getString(2) == null ? "Department" : "Part of " + rs.getString(2), join("\n", rs.getString(3)),
            "/people/teams#department-" + departmentId))
        .optional();
    save(DEPARTMENT, departmentId, doc.orElse(null));
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void refreshLocation(UUID locationId) {
    var doc = jdbc.sql("""
            select l.name, l.timezone from locations l where l.id = ?""")
        .param(locationId)
        .query((rs, n) -> new Doc(LOCATION, locationId, rs.getString(1), rs.getString(2), "",
            "/people/directory?q=" + encode(rs.getString(1))))
        .optional();
    save(LOCATION, locationId, doc.orElse(null));
  }

  /** A person's name lives on their login, shared by every workspace they belong to: refresh each one. */
  public void refreshUserEverywhere(UUID userId) {
    var tenants = jdbc.sql("select tenant_id from cb_memberships_for_user(?)").param(userId).query(UUID.class).list();
    for (UUID tenant : tenants) {
      TenantContext.callAs(tenant, () -> eachTenant.execute(status -> {
        jdbc.sql("select id from memberships where user_id = ?").param(userId).query(UUID.class).list()
            .forEach(this::refreshPerson);
        return null;
      }));
    }
  }

  /** Rebuilds every document in the current workspace and records the index version. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void rebuild() {
    jdbc.sql("delete from search_documents where source_type in (:types)")
        .param("types", List.of(PERSON, TEAM, DEPARTMENT, LOCATION)).update();
    jdbc.sql("select id from memberships").query(UUID.class).list().forEach(this::refreshPerson);
    jdbc.sql("select id from departments").query(UUID.class).list().forEach(this::refreshDepartment);
    jdbc.sql("select id from teams").query(UUID.class).list().forEach(this::refreshTeam);
    jdbc.sql("select id from locations").query(UUID.class).list().forEach(this::refreshLocation);
    jdbc.sql("""
            insert into search_index_state (tenant_id, version) values (?, ?)
            on conflict (tenant_id) do update set version = excluded.version, rebuilt_at = now()""")
        .params(TenantContext.require(), VERSION).update();
  }

  private void save(String type, UUID sourceId, Doc doc) {
    if (doc == null) {
      jdbc.sql("delete from search_documents where source_type = ? and source_id = ?").params(type, sourceId).update();
      return;
    }
    // Directory items are visible to anyone who may view members; guests can't.
    jdbc.sql("""
            insert into search_documents
              (id, tenant_id, source_type, source_id, title, subtitle, body, link, access, required_permission)
            values (:id, :tenant, :type, :source, :title, :subtitle, :body, :link, 'permission', :permission)
            on conflict (tenant_id, source_type, source_id) do update set
              title = excluded.title, subtitle = excluded.subtitle, body = excluded.body, link = excluded.link,
              access = excluded.access, required_permission = excluded.required_permission, updated_at = now()""")
        .params(Map.of("id", UUID.randomUUID(), "tenant", TenantContext.require(), "type", type,
            "source", sourceId, "title", doc.title(), "subtitle", doc.subtitle() == null ? "" : doc.subtitle(),
            "body", doc.body() == null ? "" : doc.body(), "link", doc.link(), "permission", Permissions.MEMBERS_VIEW))
        .update();
  }

  private static String join(String separator, String... parts) {
    var out = new StringJoiner(separator);
    for (String p : parts) if (p != null && !p.isBlank()) out.add(p.strip());
    return out.toString();
  }

  private static String encode(String value) {
    return java.net.URLEncoder.encode(value, java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20");
  }
}
