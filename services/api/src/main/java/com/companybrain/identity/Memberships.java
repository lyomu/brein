package com.companybrain.identity;

import io.swagger.v3.oas.annotations.media.Schema;
import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** A login's relationship with the current tenant (row-level security scopes every query). */
@Repository
@Transactional(readOnly = true)
public class Memberships {
  public record Membership(UUID id, UUID userId, String kind, String status) {}

  public record Member(UUID membershipId, UUID userId, String name, String email, @Schema(allowableValues = {"member", "guest"}) String kind,
      @Schema(allowableValues = {"active", "deactivated"}) String status, @Nullable String jobTitle,
      @Nullable UUID departmentId, @Nullable UUID managerId, @Nullable UUID locationId, List<String> roles,
      List<UUID> teamIds, @Nullable java.time.LocalDate lastActive) {}

  private final JdbcClient jdbc;

  Memberships(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public Optional<Membership> findActiveByUser(UUID userId) {
    return jdbc.sql("select id, user_id, kind, status from memberships where user_id = ? and status = 'active'")
        .param(userId)
        .query((rs, n) -> new Membership(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4)))
        .optional();
  }

  public Optional<Membership> findByUser(UUID userId) {
    return jdbc.sql("select id, user_id, kind, status from memberships where user_id = ?")
        .param(userId)
        .query((rs, n) -> new Membership(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4)))
        .optional();
  }

  @Transactional
  public UUID create(UUID tenantId, UUID userId, String kind) {
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into memberships (id, tenant_id, user_id, kind) values (?, ?, ?, ?)")
        .params(id, tenantId, userId, kind).update();
    return id;
  }

  /** Whether a session signed in at the given moment is still good: membership active, password unchanged since. */
  public boolean sessionStillValid(UUID membershipId, java.time.Instant signedInAt) {
    return jdbc.sql("""
            select count(*) from memberships m join users u on u.id = m.user_id
            where m.id = ? and m.status = 'active'
              and (u.credentials_changed_at is null or u.credentials_changed_at <= ?)""")
        .params(membershipId, java.time.OffsetDateTime.ofInstant(signedInAt, java.time.ZoneOffset.UTC))
        .query(Integer.class).single() > 0;
  }

  /** The membership with this id in the current workspace, if any. */
  public Optional<Membership> findById(UUID id) {
    return jdbc.sql("select id, user_id, kind, status from memberships where id = ?")
        .param(id)
        .query((rs, n) -> new Membership(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4)))
        .optional();
  }

  @Transactional
  public void setStatus(UUID id, String status) {
    jdbc.sql("update memberships set status = ? where id = ?").params(status, id).update();
  }

  public List<Member> list() {
    return list(false);
  }

  /** Everyone in the workspace; the last day each was active only for people who manage members. */
  public List<Member> list(boolean withActivity) {
    var teams = jdbc.sql("select membership_id, team_id from team_members")
        .query((rs, n) -> java.util.Map.entry(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)))
        .list().stream()
        .collect(java.util.stream.Collectors.groupingBy(java.util.Map.Entry::getKey,
            java.util.stream.Collectors.mapping(java.util.Map.Entry::getValue, java.util.stream.Collectors.toList())));
    var active = withActivity
        ? jdbc.sql("select membership_id, max(day) from daily_activity group by membership_id")
            .query((rs, n) -> java.util.Map.entry(rs.getObject(1, UUID.class), rs.getObject(2, java.time.LocalDate.class)))
            .list().stream().collect(java.util.stream.Collectors.toMap(java.util.Map.Entry::getKey, java.util.Map.Entry::getValue))
        : java.util.Map.<UUID, java.time.LocalDate>of();
    var roles = jdbc.sql("""
            select a.principal_id, r.key from role_assignments a join roles r on r.id = a.role_id
            where a.principal_type = 'membership' and a.scope_type = 'tenant' and (a.expires_at is null or a.expires_at > now())""")
        .query((rs, n) -> java.util.Map.entry(rs.getObject(1, UUID.class), rs.getString(2)))
        .list().stream()
        .collect(java.util.stream.Collectors.groupingBy(java.util.Map.Entry::getKey,
            java.util.stream.Collectors.mapping(java.util.Map.Entry::getValue, java.util.stream.Collectors.toList())));
    return jdbc.sql("""
            select m.id, u.id, u.name, u.email, m.kind, m.status, p.job_title, p.department_id,
                   p.manager_membership_id, p.location_id
            from memberships m
            join users u on u.id = m.user_id
            left join employee_profiles p on p.membership_id = m.id
            order by lower(u.name)""")
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          return new Member(id, rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5),
              rs.getString(6), rs.getString(7), rs.getObject(8, UUID.class), rs.getObject(9, UUID.class),
              rs.getObject(10, UUID.class), roles.getOrDefault(id, List.of()), teams.getOrDefault(id, List.of()), active.get(id));
        })
        .list();
  }
}
