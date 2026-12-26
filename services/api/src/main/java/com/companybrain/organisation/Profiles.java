package com.companybrain.organisation;

import com.companybrain.notifications.Notifications;
import com.companybrain.search.SearchIndex;
import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.access.Scope;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Employee profiles (job title, department, manager, location) and office locations.
 * Anyone can edit their own job title and location; changing someone's department or
 * manager, or anything on someone else's profile, needs members.manage.
 */
@Service
@Transactional
public class Profiles {
  public record Profile(@Nullable String jobTitle, @Nullable UUID departmentId, @Nullable UUID managerId,
      @Nullable UUID locationId) {}

  public record Location(UUID id, String name, @Nullable String timezone, int members) {}

  private final Notifications notifications;
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final Outbox outbox;
  private final SearchIndex search;
  private final JobHistory history;

  Profiles(JdbcClient jdbc, PermissionService permissions, AuditLog audit, Outbox outbox, Notifications notifications,
      SearchIndex search, JobHistory history) {
    this.history = history;
    this.notifications = notifications;
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.outbox = outbox;
    this.search = search;
  }

  public Profile update(UUID membershipId, Profile wanted) {
    var me = CurrentUser.require();
    boolean self = membershipId.equals(me.membershipId());
    boolean canManage = permissions.can(Principal.membership(me.membershipId()), Permissions.MEMBERS_MANAGE, Scope.TENANT);
    if (!self && !canManage) throw ApiException.forbidden("You can only edit your own profile.");

    String kind = jdbc.sql("select kind from memberships where id = ?").param(membershipId).query(String.class)
        .optional().orElseThrow(() -> ApiException.notFound("That person isn't a member here."));
    if (!"member".equals(kind)) throw ApiException.badRequest("guest", "Guests don't have an employee profile.");

    var current = current(membershipId);
    boolean orgChanged = !Objects.equals(current.departmentId(), wanted.departmentId())
        || !Objects.equals(current.managerId(), wanted.managerId());
    if (orgChanged && !canManage) {
      throw ApiException.forbidden("Ask an admin to change your department or manager.");
    }

    String title = wanted.jobTitle() == null || wanted.jobTitle().isBlank() ? null : wanted.jobTitle().strip();
    if (title != null && title.length() > 120) throw ApiException.badRequest("too_long", "Keep the job title under 120 characters.");
    if (wanted.departmentId() != null && !exists("departments", wanted.departmentId())) {
      throw ApiException.notFound("That department doesn't exist.");
    }
    if (wanted.locationId() != null && !exists("locations", wanted.locationId())) {
      throw ApiException.notFound("That location doesn't exist.");
    }
    if (wanted.managerId() != null) checkManager(membershipId, wanted.managerId());

    jdbc.sql("""
            insert into employee_profiles (id, tenant_id, membership_id, job_title, department_id, manager_membership_id, location_id,
                                           organisation_id)
            values (?, ?, ?, ?, ?, ?, ?, coalesce((select organisation_id from departments where id = ?),
                                                 (select id from organisations where is_default)))
            on conflict (membership_id) do update set job_title = excluded.job_title,
              department_id = excluded.department_id, manager_membership_id = excluded.manager_membership_id,
              location_id = excluded.location_id,
              organisation_id = case when excluded.department_id is distinct from employee_profiles.department_id
                                     and excluded.department_id is not null
                                     then excluded.organisation_id else employee_profiles.organisation_id end""")
        .params(UUID.randomUUID(), TenantContext.require(), membershipId, title, wanted.departmentId(),
            wanted.managerId(), wanted.locationId(), wanted.departmentId())
        .update();
    var saved = new Profile(title, wanted.departmentId(), wanted.managerId(), wanted.locationId());
    var details = new LinkedHashMap<String, Object>();
    if (!Objects.equals(current.jobTitle(), title)) details.put("jobTitle", title == null ? "" : title);
    if (!Objects.equals(current.departmentId(), saved.departmentId())) details.put("departmentId", String.valueOf(saved.departmentId()));
    if (!Objects.equals(current.managerId(), saved.managerId())) details.put("managerId", String.valueOf(saved.managerId()));
    if (!Objects.equals(current.locationId(), saved.locationId())) details.put("locationId", String.valueOf(saved.locationId()));
    if (saved.managerId() != null && !Objects.equals(current.managerId(), saved.managerId())) {
      String person = nameOf(membershipId);
      String manager = nameOf(saved.managerId());
      var type = com.companybrain.notifications.NotificationType.REPORTING_CHANGED;
      notifications.notify(membershipId, type, "You now report to " + manager, null, "/people/org-chart", me.membershipId());
      notifications.notify(saved.managerId(), type, person + " now reports to you", null, "/people/org-chart", me.membershipId());
    }
    if (details.containsKey("jobTitle") || details.containsKey("departmentId") || details.containsKey("managerId")) {
      history.snapshot(membershipId, java.time.LocalDate.now(java.time.ZoneId.of("UTC")), null, me.membershipId());
    }
    if (!details.isEmpty()) {
      audit.record("member.profile_updated", "membership", membershipId, details);
      outbox.publish("member.profile_updated", java.util.Map.of("membershipId", membershipId));
      search.refreshPerson(membershipId);
    }
    return saved;
  }

  /** The manager must be an active member, and the change must not create a reporting loop. */
  private void checkManager(UUID membershipId, UUID managerId) {
    if (managerId.equals(membershipId)) throw ApiException.badRequest("reporting_loop", "Someone can't be their own manager.");
    boolean active = jdbc.sql("select count(*) from memberships where id = ? and status = 'active' and kind = 'member'")
        .param(managerId).query(Integer.class).single() > 0;
    if (!active) throw ApiException.notFound("That manager isn't an active member here.");
    // Walk up from the new manager; reaching this person means a loop.
    boolean loop = jdbc.sql("""
            with recursive chain(id, depth) as (
              select manager_membership_id, 1 from employee_profiles where membership_id = ?
              union all
              select p.manager_membership_id, c.depth + 1 from employee_profiles p join chain c on p.membership_id = c.id
              where c.depth < 500
            )
            select count(*) from chain where id = ?""")
        .params(managerId, membershipId).query(Integer.class).single() > 0;
    if (loop) {
      throw ApiException.badRequest("reporting_loop", "That would make a reporting loop: this person already manages them, directly or further down.");
    }
  }

  private String nameOf(UUID membershipId) {
    return jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?")
        .param(membershipId).query(String.class).single();
  }

  private Profile current(UUID membershipId) {
    return jdbc.sql("select job_title, department_id, manager_membership_id, location_id from employee_profiles where membership_id = ?")
        .param(membershipId)
        .query((rs, n) -> new Profile(rs.getString(1), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
            rs.getObject(4, UUID.class)))
        .optional().orElse(new Profile(null, null, null, null));
  }

  private boolean exists(String table, UUID id) {
    return jdbc.sql("select count(*) from " + table + " where id = ?").param(id).query(Integer.class).single() > 0;
  }

  @Transactional(readOnly = true)
  public List<Location> locations() {
    return jdbc.sql("""
            select l.id, l.name, l.timezone,
                   (select count(*) from employee_profiles p where p.location_id = l.id) as members
            from locations l order by lower(l.name)""")
        .query((rs, n) -> new Location(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getInt(4)))
        .list();
  }

  public Location createLocation(String name, String timezone) {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.ORG_MANAGE, Scope.TENANT);
    String clean = name.strip();
    String tz = zoneOrNull(timezone);
    boolean taken = jdbc.sql("select count(*) from locations where lower(name) = lower(?)").param(clean)
        .query(Integer.class).single() > 0;
    if (taken) throw ApiException.conflict("location_exists", "There's already a location with that name.");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into locations (id, tenant_id, name, timezone) values (?, ?, ?, ?)")
        .params(id, TenantContext.require(), clean, tz).update();
    audit.record("location.created", "location", id, java.util.Map.of("name", clean));
    search.refreshLocation(id);
    return new Location(id, clean, tz, 0);
  }

  /** Renames a location or changes its time zone; people based there keep it. */
  public Location updateLocation(UUID id, String name, @Nullable String timezone) {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.ORG_MANAGE, Scope.TENANT);
    String clean = name.strip();
    String tz = zoneOrNull(timezone);
    var before = jdbc.sql("select name, timezone from locations where id = ?").param(id)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional()
        .orElseThrow(() -> ApiException.notFound("That location doesn't exist."));
    boolean taken = jdbc.sql("select count(*) from locations where lower(name) = lower(?) and id <> ?").params(clean, id)
        .query(Integer.class).single() > 0;
    if (taken) throw ApiException.conflict("location_exists", "There's already a location with that name.");
    jdbc.sql("update locations set name = ?, timezone = ? where id = ?").params(clean, tz, id).update();
    var changes = new java.util.LinkedHashMap<String, Object>();
    if (!before[0].equals(clean)) changes.put("name", java.util.Map.of("from", before[0], "to", clean));
    if (!java.util.Objects.equals(before[1], tz)) {
      var tzChange = new java.util.HashMap<String, Object>();
      tzChange.put("from", before[1]);
      tzChange.put("to", tz);
      changes.put("timezone", tzChange);
    }
    audit.record("location.updated", "location", id, changes);
    search.refreshLocation(id);
    var basedThere = jdbc.sql("select membership_id from employee_profiles where location_id = ?").param(id)
        .query(UUID.class).list();
    basedThere.forEach(search::refreshPerson);
    return new Location(id, clean, tz, basedThere.size());
  }

  private static @Nullable String zoneOrNull(@Nullable String timezone) {
    String tz = timezone == null || timezone.isBlank() ? null : timezone.strip();
    if (tz != null) {
      try {
        java.time.ZoneId.of(tz);
      } catch (java.time.DateTimeException e) {
        throw ApiException.badRequest("bad_timezone", "That isn't a time zone we recognise, for example Africa/Nairobi.");
      }
    }
    return tz;
  }

  /** Removes a location; people based there keep their profile with no location. */
  public void deleteLocation(UUID id) {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.ORG_MANAGE, Scope.TENANT);
    var basedThere = jdbc.sql("select membership_id from employee_profiles where location_id = ?").param(id)
        .query(UUID.class).list();
    int removed = jdbc.sql("delete from locations where id = ?").param(id).update();
    if (removed == 0) throw ApiException.notFound("That location doesn't exist.");
    audit.record("location.deleted", "location", id, java.util.Map.of());
    search.refreshLocation(id);
    basedThere.forEach(search::refreshPerson);
  }
}
