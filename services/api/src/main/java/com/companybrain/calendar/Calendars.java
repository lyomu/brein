package com.companybrain.calendar;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The calendars a person can see or add to (ADR 0019). */
@Service
@Transactional
public class Calendars {
  public record CalendarInfo(
      UUID id,
      String name,
      @Schema(allowableValues = {"personal", "team", "department", "organisation"}) String kind,
      boolean canEdit) {}

  /** A calendar row, for access checks inside the module. */
  record Cal(UUID id, String name, String kind, @Nullable UUID ownerId, @Nullable UUID teamId, @Nullable UUID departmentId) {}

  private final JdbcClient jdbc;
  private final PermissionService permissions;

  Calendars(JdbcClient jdbc, PermissionService permissions) {
    this.jdbc = jdbc;
    this.permissions = permissions;
  }

  Optional<Cal> find(UUID id) {
    return jdbc.sql("select id, name, kind, owner_id, team_id, department_id from calendars where id = ?").param(id)
        .query((rs, n) -> new Cal(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class),
            rs.getObject(5, UUID.class), rs.getObject(6, UUID.class))).optional();
  }

  boolean isMember(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.MEMBERS_VIEW);
  }

  boolean canView(Cal c, UUID me) {
    return "personal".equals(c.kind()) ? me.equals(c.ownerId()) : isMember(me);
  }

  boolean canEdit(Cal c, UUID me) {
    return switch (c.kind()) {
      case "personal" -> me.equals(c.ownerId());
      case "team" -> jdbc.sql("select count(*) from team_members where team_id = ? and membership_id = ?").params(c.teamId(), me)
          .query(Integer.class).single() > 0;
      case "department" -> jdbc.sql("select count(*) from employee_profiles where department_id = ? and membership_id = ?")
          .params(c.departmentId(), me).query(Integer.class).single() > 0;
      default -> permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
    };
  }

  /** Creates the person's own calendar and the company one the first time they are needed. */
  UUID ensurePersonal(UUID me, String owner) {
    var found = jdbc.sql("select id from calendars where owner_id = ?").param(me).query(UUID.class).optional();
    if (found.isPresent()) return found.get();
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into calendars (id, tenant_id, name, kind, owner_id, created_by) values (?, ?, ?, 'personal', ?, ?)")
        .params(id, TenantContext.require(), "My calendar", me, me).update();
    return id;
  }

  private void ensureCompany() {
    if (jdbc.sql("select count(*) from calendars where kind = 'organisation'").query(Integer.class).single() > 0) return;
    jdbc.sql("insert into calendars (id, tenant_id, name, kind) values (?, ?, 'Company', 'organisation')")
        .params(UUID.randomUUID(), TenantContext.require()).update();
  }

  /** The calendars the person can see: their own first, then the shared ones. */
  public List<CalendarInfo> list() {
    var me = CurrentUser.require();
    if (!me.isTenantUser() || !isMember(me.membershipId())) return List.of();
    ensurePersonal(me.membershipId(), me.name());
    ensureCompany();
    var out = new ArrayList<CalendarInfo>();
    var all = jdbc.sql("""
            select id, name, kind, owner_id, team_id, department_id from calendars
            where owner_id = ? or kind <> 'personal'
            order by (kind = 'personal') desc, (kind = 'organisation') desc, lower(name)""").param(me.membershipId())
        .query((rs, n) -> new Cal(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class),
            rs.getObject(5, UUID.class), rs.getObject(6, UUID.class))).list();
    for (var c : all) out.add(new CalendarInfo(c.id(), c.name(), c.kind(), canEdit(c, me.membershipId())));
    return out;
  }

  /** A team or department calendar. Needs permission to manage the organisation. */
  public CalendarInfo create(String kind, @Nullable UUID teamId, @Nullable UUID departmentId, @Nullable String name) {
    var me = CurrentUser.require();
    if (!permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.ORG_MANAGE)) {
      throw ApiException.forbidden("Only people who manage the organisation can add shared calendars.");
    }
    String label;
    if ("team".equals(kind) && teamId != null) {
      label = jdbc.sql("select name from teams where id = ?").param(teamId).query(String.class).optional()
          .orElseThrow(() -> ApiException.notFound("That team doesn't exist."));
    } else if ("department".equals(kind) && departmentId != null) {
      label = jdbc.sql("select name from departments where id = ?").param(departmentId).query(String.class).optional()
          .orElseThrow(() -> ApiException.notFound("That department doesn't exist."));
    } else {
      throw ApiException.badRequest("bad_calendar", "Choose a team or a department for the calendar.");
    }
    String title = name == null || name.isBlank() ? label : name.strip();
    if (title.length() > 80) throw ApiException.badRequest("bad_name", "Keep the name under 80 characters.");
    UUID existing = jdbc.sql("select id from calendars where team_id is not distinct from ? and department_id is not distinct from ?")
        .params(teamId, departmentId).query(UUID.class).optional().orElse(null);
    if (existing != null) throw ApiException.conflict("calendar_exists", "That team or department already has a calendar.");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into calendars (id, tenant_id, name, kind, team_id, department_id, created_by) values (?, ?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), title, kind, teamId, departmentId, me.membershipId()).update();
    return new CalendarInfo(id, title, kind, canEdit(find(id).orElseThrow(), me.membershipId()));
  }
}
