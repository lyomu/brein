package com.companybrain.organisation;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.access.Scope;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.search.SearchIndex;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * People: the directory, profiles, self-service details, job changes with their history, skills and the org chart
 * (ADR 0045). Everyone in the workspace sees the directory part of a profile. Employment details (type, status,
 * employee number), documents and employment changes are seen only by the person, their managers up the chain and
 * holders of people.records. A person edits their own contact details, bio, photo and skills; job fields need
 * members.manage or people.records, except that anyone may still change their own job title and location.
 */
@Service
@Transactional
public class People {
  static final int MAX_SKILLS = 50;
  static final List<String> EMPLOYMENT_TYPES = List.of("full_time", "part_time", "contractor", "intern");
  static final List<String> EMPLOYMENT_STATUSES = List.of("active", "on_leave", "notice", "left");

  public record PersonRef(UUID membershipId, String name, @Nullable String jobTitle, @Nullable UUID photoFileId) {}

  public record PersonSkill(UUID skillId, String name, @Schema(minimum = "1", maximum = "4") int level) {}

  /** One row of the directory. employmentType is present only for viewers who may see employee records. */
  public record PersonCard(UUID membershipId, String name, String email, @Nullable String jobTitle, @Nullable UUID departmentId,
      @Nullable String departmentName, @Nullable UUID teamId, @Nullable String teamName, @Nullable UUID organisationId,
      @Nullable String organisationName, @Nullable UUID locationId, @Nullable String locationName, @Nullable String timeZone,
      @Nullable UUID managerId, @Nullable UUID photoFileId, @Nullable String pronouns,
      @Nullable @Schema(allowableValues = {"full_time", "part_time", "contractor", "intern"}) String employmentType, List<PersonSkill> skills) {}

  /** Employment details: only for the person, their managers up the chain and holders of people.records. */
  public record EmploymentRecord(@Nullable @Schema(allowableValues = {"full_time", "part_time", "contractor", "intern"}) String employmentType,
      @Schema(allowableValues = {"active", "on_leave", "notice", "left"}) String employmentStatus, @Nullable String employeeNumber) {}

  public record PersonProfile(PersonCard card, @Nullable String phone, String bio, @Nullable String workingHours,
      @Nullable LocalDate startDate, @Nullable PersonRef manager, List<PersonRef> reports, List<PersonRef> teams,
      @Nullable EmploymentRecord employment, @Nullable LocalDate awayUntil, boolean self, boolean canEditDetails, boolean canEditJob,
      boolean canSeeRecords, boolean canEditRecords) {}

  /** Self-service fields. A null field is left as it is; an empty string clears it. */
  public record PersonDetails(@Nullable String phone, @Nullable String pronouns, @Nullable String bio, @Nullable String workingHours,
      @Nullable String timeZone, @Nullable UUID photoFileId, @Nullable Boolean removePhoto) {}

  /** A job change, effective from a date (today when empty). Employment fields change only for holders of people.records. */
  public record JobChange(@Nullable String jobTitle, @Nullable UUID organisationId, @Nullable UUID departmentId, @Nullable UUID teamId,
      @Nullable UUID managerId, @Nullable UUID locationId, @Nullable LocalDate startDate, @Nullable String employmentType,
      @Nullable String employmentStatus, @Nullable String employeeNumber, @Nullable LocalDate effectiveOn, @Nullable String note) {}

  /** Someone's job from effectiveOn. Employment fields and the note are present only for viewers who may see records. */
  public record JobSnapshot(UUID id, LocalDate effectiveOn, @Nullable String jobTitle, @Nullable UUID departmentId,
      @Nullable String departmentName, @Nullable UUID teamId, @Nullable String teamName, @Nullable UUID managerId,
      @Nullable String managerName, @Nullable UUID organisationId, @Nullable String organisationName, @Nullable String employmentType,
      @Nullable String employmentStatus, @Nullable String note, @Nullable String recordedByName, Instant recordedAt, List<String> changed) {}

  public record SkillLevel(String name, @Schema(minimum = "1", maximum = "4") int level) {}

  public record SkillOption(UUID id, String name, int people) {}

  /** A person in the org chart, flat: the client builds the tree from managerId or departmentId. */
  public record OrgChartNode(UUID membershipId, String name, @Nullable String jobTitle, @Nullable UUID managerId,
      @Nullable UUID departmentId, @Nullable String departmentName, @Nullable UUID teamId, @Nullable UUID organisationId,
      @Nullable UUID photoFileId) {}

  public record PersonWorkSummary(List<PersonWork.PersonProject> projects, List<PersonWork.PersonTask> tasks) {}

  /** Directory filters; every part is optional. employmentType applies only for holders of people.records. */
  public record DirectoryQuery(@Nullable String q, @Nullable UUID organisationId, @Nullable UUID departmentId, @Nullable UUID teamId,
      @Nullable UUID locationId, @Nullable UUID skillId, @Nullable String employmentType) {}

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final Outbox outbox;
  private final Notifications notifications;
  private final SearchIndex search;
  private final JobHistory history;
  private final ObjectProvider<PersonWork> work;
  private final ObjectProvider<PersonAway> away;

  People(JdbcClient jdbc, PermissionService permissions, AuditLog audit, Outbox outbox, Notifications notifications, SearchIndex search,
      JobHistory history, ObjectProvider<PersonWork> work, ObjectProvider<PersonAway> away) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.outbox = outbox;
    this.notifications = notifications;
    this.search = search;
    this.history = history;
    this.work = work;
    this.away = away;
  }

  // ---- Who may do what ----

  private UUID viewer() {
    UUID me = CurrentUser.require().membershipId();
    permissions.require(Principal.membership(me), Permissions.MEMBERS_VIEW, Scope.TENANT);
    return me;
  }

  private boolean holdsRecords(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.PEOPLE_RECORDS);
  }

  private boolean canEditJobs(UUID me) {
    var held = permissions.tenantPermissions(Principal.membership(me));
    return held.contains(Permissions.MEMBERS_MANAGE) || held.contains(Permissions.PEOPLE_RECORDS);
  }

  /** True when `me` is the person's manager, or their manager's manager, and so on up. */
  public boolean managesUpTheChain(UUID me, UUID person) {
    return jdbc.sql("""
            with recursive chain(id, depth) as (
              select manager_membership_id, 1 from employee_profiles where membership_id = ?
              union all
              select p.manager_membership_id, c.depth + 1 from employee_profiles p join chain c on p.membership_id = c.id
              where c.depth < 500
            )
            select count(*) from chain where id = ?""")
        .params(person, me).query(Integer.class).single() > 0;
  }

  /** Who may see someone's employee records: themselves, their managers up the chain, and holders of people.records. */
  public boolean canSeeRecords(UUID me, UUID person) {
    return me.equals(person) || holdsRecords(me) || managesUpTheChain(me, person);
  }

  private void requireMember(UUID membershipId) {
    String kind = jdbc.sql("select kind from memberships where id = ?").param(membershipId).query(String.class).optional()
        .orElseThrow(() -> ApiException.notFound("That person isn't a member here."));
    if (!"member".equals(kind)) throw ApiException.notFound("Guests don't have a profile.");
  }

  // ---- Directory ----

  private static final String CARD_SELECT = """
      select m.id, u.name, u.email, p.job_title, p.department_id, d.name, p.team_id, t.name, p.organisation_id, o.name,
             p.location_id, l.name, coalesce(u.time_zone, l.timezone), p.manager_membership_id, p.photo_file_id, p.pronouns,
             p.employment_type
      from memberships m
      join users u on u.id = m.user_id
      left join employee_profiles p on p.membership_id = m.id
      left join departments d on d.id = p.department_id
      left join teams t on t.id = p.team_id
      left join organisations o on o.id = p.organisation_id
      left join locations l on l.id = p.location_id
      where m.kind = 'member' and m.status = 'active'
      """;

  @Transactional(readOnly = true)
  public List<PersonCard> directory(DirectoryQuery query) {
    UUID me = viewer();
    boolean records = holdsRecords(me);
    var where = new StringBuilder();
    var params = new HashMap<String, Object>();
    if (query.q() != null && !query.q().isBlank()) {
      where.append("""
           and (u.name ilike :q or u.email ilike :q or p.job_title ilike :q
             or exists (select 1 from person_skills ps join skills s on s.id = ps.skill_id where ps.membership_id = m.id and s.name ilike :q))
          """);
      params.put("q", "%" + query.q().strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
    }
    if (query.organisationId() != null) {
      where.append(" and p.organisation_id = :organisation\n");
      params.put("organisation", query.organisationId());
    }
    if (query.departmentId() != null) {
      where.append(" and p.department_id = :department\n");
      params.put("department", query.departmentId());
    }
    if (query.teamId() != null) {
      where.append(" and exists (select 1 from team_members tm where tm.team_id = :team and tm.membership_id = m.id)\n");
      params.put("team", query.teamId());
    }
    if (query.locationId() != null) {
      where.append(" and p.location_id = :location\n");
      params.put("location", query.locationId());
    }
    if (query.skillId() != null) {
      where.append(" and exists (select 1 from person_skills ps where ps.membership_id = m.id and ps.skill_id = :skill)\n");
      params.put("skill", query.skillId());
    }
    if (records && query.employmentType() != null && !query.employmentType().isBlank()) {
      where.append(" and p.employment_type = :employmentType\n");
      params.put("employmentType", query.employmentType());
    }
    var spec = jdbc.sql(CARD_SELECT + where + " order by lower(u.name) limit 2000");
    for (var e : params.entrySet()) spec = spec.param(e.getKey(), e.getValue());
    var rows = spec.query((rs, n) -> card(rs, records, List.of())).list();
    var skills = skillsOf(rows.stream().map(PersonCard::membershipId).toList());
    return rows.stream().map(c -> withSkills(c, skills.getOrDefault(c.membershipId(), List.of()))).toList();
  }

  private static PersonCard card(ResultSet rs, boolean records, List<PersonSkill> skills) throws SQLException {
    return new PersonCard(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class),
        rs.getString(6), rs.getObject(7, UUID.class), rs.getString(8), rs.getObject(9, UUID.class), rs.getString(10),
        rs.getObject(11, UUID.class), rs.getString(12), rs.getString(13), rs.getObject(14, UUID.class), rs.getObject(15, UUID.class),
        rs.getString(16), records ? rs.getString(17) : null, skills);
  }

  private static PersonCard withSkills(PersonCard c, List<PersonSkill> skills) {
    return new PersonCard(c.membershipId(), c.name(), c.email(), c.jobTitle(), c.departmentId(), c.departmentName(), c.teamId(),
        c.teamName(), c.organisationId(), c.organisationName(), c.locationId(), c.locationName(), c.timeZone(), c.managerId(),
        c.photoFileId(), c.pronouns(), c.employmentType(), skills);
  }

  private Map<UUID, List<PersonSkill>> skillsOf(Collection<UUID> people) {
    var out = new HashMap<UUID, List<PersonSkill>>();
    if (people.isEmpty()) return out;
    jdbc.sql("""
            select ps.membership_id, s.id, s.name, ps.level from person_skills ps join skills s on s.id = ps.skill_id
            where ps.membership_id = any(?) order by ps.level desc, lower(s.name)""")
        .param(people.toArray(UUID[]::new))
        .query((rs, n) -> {
          out.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>())
              .add(new PersonSkill(rs.getObject(2, UUID.class), rs.getString(3), rs.getInt(4)));
          return null;
        }).list();
    return out;
  }

  // ---- Profile ----

  @Transactional(readOnly = true)
  public PersonProfile profile(UUID membershipId) {
    UUID me = viewer();
    requireMember(membershipId);
    boolean records = holdsRecords(me);
    boolean seeRecords = me.equals(membershipId) || records || managesUpTheChain(me, membershipId);
    var card = jdbc.sql(CARD_SELECT.replace("where m.kind = 'member' and m.status = 'active'", "where m.kind = 'member' and m.id = :id"))
        .param("id", membershipId).query((rs, n) -> card(rs, seeRecords, List.of())).optional()
        .orElseThrow(() -> ApiException.notFound("That person isn't a member here."));
    card = withSkills(card, skillsOf(List.of(membershipId)).getOrDefault(membershipId, List.of()));
    record Extra(String phone, String bio, String hours, LocalDate start, String type, String status, String number) {}
    var extra = jdbc.sql("""
            select phone, bio, working_hours, start_date, employment_type, employment_status, employee_number
            from employee_profiles where membership_id = ?""").param(membershipId)
        .query((rs, n) -> new Extra(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, LocalDate.class), rs.getString(5),
            rs.getString(6), rs.getString(7)))
        .optional().orElse(new Extra(null, "", null, null, null, "active", null));
    PersonRef manager = card.managerId() == null ? null : ref(card.managerId());
    var reports = refs("""
        select m.id, u.name, p.job_title, p.photo_file_id from employee_profiles p join memberships m on m.id = p.membership_id
        join users u on u.id = m.user_id where p.manager_membership_id = ? and m.status = 'active' order by lower(u.name)""", membershipId);
    var teams = refs("""
        select t.id, t.name, null, null from team_members tm join teams t on t.id = tm.team_id
        where tm.membership_id = ? order by lower(t.name)""", membershipId);
    var awayProvider = away.getIfAvailable();
    LocalDate awayUntil = awayProvider == null ? null : awayProvider.awayUntil(membershipId, LocalDate.now(zoneOf(card.timeZone())));
    boolean self = me.equals(membershipId);
    boolean jobs = canEditJobs(me);
    return new PersonProfile(card, extra.phone(), extra.bio() == null ? "" : extra.bio(), extra.hours(), extra.start(), manager, reports,
        teams, seeRecords ? new EmploymentRecord(extra.type(), extra.status(), extra.number()) : null, awayUntil, self,
        self || jobs || managesUpTheChain(me, membershipId), jobs, seeRecords, records);
  }

  private static ZoneId zoneOf(@Nullable String zone) {
    try {
      return zone == null ? ZoneId.of("UTC") : ZoneId.of(zone);
    } catch (DateTimeException e) {
      return ZoneId.of("UTC");
    }
  }

  private PersonRef ref(UUID membershipId) {
    return refs("""
        select m.id, u.name, p.job_title, p.photo_file_id from memberships m join users u on u.id = m.user_id
        left join employee_profiles p on p.membership_id = m.id where m.id = ?""", membershipId).stream().findFirst().orElse(null);
  }

  private List<PersonRef> refs(String sql, UUID id) {
    return jdbc.sql(sql).param(id)
        .query((rs, n) -> new PersonRef(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class))).list();
  }

  // ---- Self-service details ----

  public PersonProfile updateDetails(UUID membershipId, PersonDetails d) {
    UUID me = viewer();
    requireMember(membershipId);
    boolean self = me.equals(membershipId);
    if (!self && !canEditJobs(me) && !managesUpTheChain(me, membershipId)) {
      throw ApiException.forbidden("You can only edit your own profile.");
    }
    ensureProfile(membershipId);
    var changed = new LinkedHashMap<String, Object>();
    if (d.phone() != null) {
      String phone = blankToNull(d.phone());
      if (phone != null && (phone.length() > 40 || !phone.matches("[0-9+()\\-. ]{3,40}"))) {
        throw ApiException.badRequest("invalid_phone", "Use digits, spaces and + ( ) - . only, up to 40 characters.");
      }
      set(membershipId, "phone", phone);
      changed.put("phone", "changed");
    }
    if (d.pronouns() != null) {
      String pronouns = limit(blankToNull(d.pronouns()), 40, "Keep pronouns under 40 characters.");
      set(membershipId, "pronouns", pronouns);
      changed.put("pronouns", "changed");
    }
    if (d.bio() != null) {
      String bio = d.bio().strip();
      if (bio.length() > 2000) throw ApiException.badRequest("too_long", "Keep the bio under 2,000 characters.");
      set(membershipId, "bio", bio);
      changed.put("bio", "changed");
    }
    if (d.workingHours() != null) {
      set(membershipId, "working_hours", limit(blankToNull(d.workingHours()), 80, "Keep working hours under 80 characters."));
      changed.put("workingHours", "changed");
    }
    if (d.timeZone() != null) {
      if (!self) throw ApiException.forbidden("Only the person can change their own time zone.");
      String zone = blankToNull(d.timeZone());
      if (zone != null) {
        try {
          ZoneId.of(zone);
        } catch (DateTimeException e) {
          throw ApiException.badRequest("bad_time_zone", "That isn't a time zone.");
        }
      }
      jdbc.sql("update users set time_zone = ? where id = (select user_id from memberships where id = ?)").params(zone, membershipId).update();
      changed.put("timeZone", String.valueOf(zone));
    }
    if (Boolean.TRUE.equals(d.removePhoto())) {
      jdbc.sql("update employee_profiles set photo_file_id = null where membership_id = ?").param(membershipId).update();
      changed.put("photo", "removed");
    } else if (d.photoFileId() != null) {
      boolean ok = jdbc.sql("""
              select count(*) from record_files where id = ? and subject_type = 'person_photo' and subject_id = ?
                and content_type in ('image/png', 'image/jpeg', 'image/gif', 'image/webp')""")
          .params(d.photoFileId(), membershipId).query(Integer.class).single() > 0;
      if (!ok) throw ApiException.badRequest("invalid_photo", "Upload a PNG, JPEG, GIF or WebP picture for this person first.");
      jdbc.sql("update employee_profiles set photo_file_id = ? where membership_id = ?").params(d.photoFileId(), membershipId).update();
      changed.put("photo", "changed");
    }
    if (!changed.isEmpty()) {
      audit.record("member.details_updated", "membership", membershipId, changed);
      search.refreshPerson(membershipId);
    }
    return profile(membershipId);
  }

  private void ensureProfile(UUID membershipId) {
    jdbc.sql("""
            insert into employee_profiles (id, tenant_id, membership_id, organisation_id)
            values (?, ?, ?, (select id from organisations where is_default)) on conflict (membership_id) do nothing""")
        .params(UUID.randomUUID(), TenantContext.require(), membershipId).update();
  }

  private void set(UUID membershipId, String column, @Nullable Object value) {
    // Column names come only from the fixed strings in this class.
    jdbc.sql("update employee_profiles set " + column + " = ? where membership_id = ?").params(value, membershipId).update();
  }

  @Nullable
  private static String blankToNull(@Nullable String s) {
    return s == null || s.isBlank() ? null : s.strip();
  }

  @Nullable
  private static String limit(@Nullable String s, int max, String message) {
    if (s != null && s.length() > max) throw ApiException.badRequest("too_long", message);
    return s;
  }

  // ---- Job changes and history ----

  private record Job(String title, UUID org, UUID dept, UUID team, UUID manager, UUID location, LocalDate start, String type, String status,
      String number) {}

  private Job currentJob(UUID membershipId) {
    return jdbc.sql("""
            select job_title, organisation_id, department_id, team_id, manager_membership_id, location_id, start_date, employment_type,
                   employment_status, employee_number
            from employee_profiles where membership_id = ?""").param(membershipId)
        .query((rs, n) -> new Job(rs.getString(1), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getObject(4, UUID.class),
            rs.getObject(5, UUID.class), rs.getObject(6, UUID.class), rs.getObject(7, LocalDate.class), rs.getString(8), rs.getString(9),
            rs.getString(10)))
        .single();
  }

  /**
   * Changes someone's job and records it in their history from the effective date. The date may be in the past but not
   * before their latest recorded change, so the history stays in order, and not in the future.
   */
  public PersonProfile changeJob(UUID membershipId, JobChange c) {
    UUID me = viewer();
    requireMember(membershipId);
    boolean jobs = canEditJobs(me);
    boolean records = holdsRecords(me);
    ensureProfile(membershipId);
    var was = currentJob(membershipId);

    String title = limit(blankToNull(c.jobTitle()), 120, "Keep the job title under 120 characters.");
    String type = records ? blankToNull(c.employmentType()) : was.type();
    String status = records ? (blankToNull(c.employmentStatus()) == null ? "active" : c.employmentStatus().strip()) : was.status();
    String number = records ? limit(blankToNull(c.employeeNumber()), 40, "Keep the employee number under 40 characters.") : was.number();
    if (type != null && !EMPLOYMENT_TYPES.contains(type)) throw ApiException.badRequest("invalid_employment_type", "Unknown employment type.");
    if (!EMPLOYMENT_STATUSES.contains(status)) throw ApiException.badRequest("invalid_employment_status", "Unknown employment status.");

    UUID dept = c.departmentId();
    UUID org = c.organisationId();
    if (dept != null) {
      UUID deptOrg = jdbc.sql("select organisation_id from departments where id = ?").param(dept).query(UUID.class).optional()
          .orElseThrow(() -> ApiException.notFound("That department doesn't exist."));
      if (org != null && !org.equals(deptOrg)) throw ApiException.badRequest("organisation_mismatch", "That department belongs to another organisation.");
      org = deptOrg;
    }
    if (org == null) org = jdbc.sql("select id from organisations where is_default").query(UUID.class).single();
    else if (count("select count(*) from organisations where id = ?", org) == 0) throw ApiException.notFound("That organisation doesn't exist.");
    if (c.teamId() != null && count("select count(*) from teams where id = ?", c.teamId()) == 0) throw ApiException.notFound("That team doesn't exist.");
    if (c.locationId() != null && count("select count(*) from locations where id = ?", c.locationId()) == 0) {
      throw ApiException.notFound("That location doesn't exist.");
    }
    var now = new Job(title, org, dept, c.teamId(), c.managerId(), c.locationId(), c.startDate(), type, status, number);

    boolean self = me.equals(membershipId);
    if (!jobs) {
      boolean onlyOwn = self && Objects.equals(was.org(), now.org()) && Objects.equals(was.dept(), now.dept())
          && Objects.equals(was.team(), now.team()) && Objects.equals(was.manager(), now.manager()) && Objects.equals(was.start(), now.start());
      if (!onlyOwn) {
        throw ApiException.forbidden(self ? "Ask an admin to change your organisation, department, team, manager or start date."
            : "Only admins and HR can change someone's job.");
      }
    }
    if (now.manager() != null && !now.manager().equals(was.manager())) checkManager(membershipId, now.manager());

    var changed = changes(was, now);
    if (changed.isEmpty()) return profile(membershipId);

    LocalDate today = LocalDate.now(ZoneId.of("UTC"));
    LocalDate effective = c.effectiveOn() == null ? today : c.effectiveOn();
    if (effective.isAfter(today.plusDays(1))) throw ApiException.badRequest("future_change", "Record a change once it has happened.");
    LocalDate latest = history.latest(membershipId);
    if (latest != null && effective.isBefore(latest)) {
      throw ApiException.badRequest("out_of_order", "Their latest recorded change is from " + latest + ". Record changes in order.");
    }
    String note = limit(blankToNull(c.note()), 500, "Keep the note under 500 characters.");

    jdbc.sql("""
            update employee_profiles set job_title = ?, organisation_id = ?, department_id = ?, team_id = ?, manager_membership_id = ?,
              location_id = ?, start_date = ?, employment_type = ?, employment_status = ?, employee_number = ?
            where membership_id = ?""")
        .params(now.title(), now.org(), now.dept(), now.team(), now.manager(), now.location(), now.start(), now.type(), now.status(),
            now.number(), membershipId).update();
    if (now.team() != null) {
      jdbc.sql("insert into team_members (tenant_id, team_id, membership_id) values (?, ?, ?) on conflict do nothing")
          .params(TenantContext.require(), now.team(), membershipId).update();
    }
    boolean jobFieldsChanged = changed.stream().anyMatch(f -> !f.equals("locationId") && !f.equals("startDate"));
    if (jobFieldsChanged) history.snapshot(membershipId, effective, note, me);

    var details = new LinkedHashMap<String, Object>();
    details.put("changed", String.join(",", changed));
    details.put("effectiveOn", effective.toString());
    audit.record("member.job_changed", "membership", membershipId, details);
    outbox.publish("member.profile_updated", Map.of("membershipId", membershipId));
    search.refreshPerson(membershipId);
    if (now.manager() != null && !now.manager().equals(was.manager())) {
      String person = nameOf(membershipId);
      String manager = nameOf(now.manager());
      notifications.notify(membershipId, NotificationType.REPORTING_CHANGED, "You now report to " + manager, null, "/people/" + membershipId, me);
      notifications.notify(now.manager(), NotificationType.REPORTING_CHANGED, person + " now reports to you", null, "/people/" + membershipId, me);
    }
    return profile(membershipId);
  }

  private static List<String> changes(Job a, Job b) {
    var out = new ArrayList<String>();
    if (!Objects.equals(a.title(), b.title())) out.add("jobTitle");
    if (!Objects.equals(a.org(), b.org())) out.add("organisationId");
    if (!Objects.equals(a.dept(), b.dept())) out.add("departmentId");
    if (!Objects.equals(a.team(), b.team())) out.add("teamId");
    if (!Objects.equals(a.manager(), b.manager())) out.add("managerId");
    if (!Objects.equals(a.location(), b.location())) out.add("locationId");
    if (!Objects.equals(a.start(), b.start())) out.add("startDate");
    if (!Objects.equals(a.type(), b.type())) out.add("employmentType");
    if (!Objects.equals(a.status(), b.status())) out.add("employmentStatus");
    if (!Objects.equals(a.number(), b.number())) out.add("employeeNumber");
    return out;
  }

  private void checkManager(UUID membershipId, UUID managerId) {
    if (managerId.equals(membershipId)) throw ApiException.badRequest("reporting_loop", "Someone can't be their own manager.");
    if (count("select count(*) from memberships where id = ? and status = 'active' and kind = 'member'", managerId) == 0) {
      throw ApiException.notFound("That manager isn't an active member here.");
    }
    if (managesUpTheChain(membershipId, managerId)) {
      throw ApiException.badRequest("reporting_loop", "That would make a reporting loop: this person already manages them, directly or further down.");
    }
  }

  private static final List<String> PUBLIC_FIELDS = List.of("jobTitle", "departmentId", "teamId", "managerId", "organisationId");

  /** Someone's job history, newest first. Entries that only changed employment details are left out for viewers who may not see records. */
  @Transactional(readOnly = true)
  public List<JobSnapshot> history(UUID membershipId) {
    UUID me = viewer();
    requireMember(membershipId);
    boolean seeRecords = canSeeRecords(me, membershipId);
    var rows = jdbc.sql("""
            select h.id, h.effective_on, h.job_title, h.department_id, d.name, h.team_id, t.name, h.manager_membership_id, mu.name,
                   h.organisation_id, o.name, h.employment_type, h.employment_status, h.note, ru.name, h.recorded_at
            from employment_history h
            left join departments d on d.id = h.department_id
            left join teams t on t.id = h.team_id
            left join memberships mm on mm.id = h.manager_membership_id left join users mu on mu.id = mm.user_id
            left join organisations o on o.id = h.organisation_id
            left join memberships rm on rm.id = h.recorded_by left join users ru on ru.id = rm.user_id
            where h.membership_id = ? order by h.effective_on, h.recorded_at""").param(membershipId)
        .query((rs, n) -> new JobSnapshot(rs.getObject(1, UUID.class), rs.getObject(2, LocalDate.class), rs.getString(3),
            rs.getObject(4, UUID.class), rs.getString(5), rs.getObject(6, UUID.class), rs.getString(7), rs.getObject(8, UUID.class),
            rs.getString(9), rs.getObject(10, UUID.class), rs.getString(11), rs.getString(12), rs.getString(13), rs.getString(14),
            rs.getString(15), rs.getTimestamp(16).toInstant(), List.of()))
        .list();
    var out = new ArrayList<JobSnapshot>();
    JobSnapshot prev = null;
    for (var h : rows) {
      var changed = new ArrayList<String>();
      if (prev == null) changed.add("started");
      else {
        if (!Objects.equals(prev.jobTitle(), h.jobTitle())) changed.add("jobTitle");
        if (!Objects.equals(prev.departmentId(), h.departmentId())) changed.add("departmentId");
        if (!Objects.equals(prev.teamId(), h.teamId())) changed.add("teamId");
        if (!Objects.equals(prev.managerId(), h.managerId())) changed.add("managerId");
        if (!Objects.equals(prev.organisationId(), h.organisationId())) changed.add("organisationId");
        if (!Objects.equals(prev.employmentType(), h.employmentType())) changed.add("employmentType");
        if (!Objects.equals(prev.employmentStatus(), h.employmentStatus())) changed.add("employmentStatus");
      }
      prev = h;
      if (!seeRecords) {
        changed.removeIf(f -> !f.equals("started") && !PUBLIC_FIELDS.contains(f));
        if (changed.isEmpty()) continue;
        out.add(new JobSnapshot(h.id(), h.effectiveOn(), h.jobTitle(), h.departmentId(), h.departmentName(), h.teamId(), h.teamName(),
            h.managerId(), h.managerName(), h.organisationId(), h.organisationName(), null, null, null, h.recordedByName(), h.recordedAt(),
            List.copyOf(changed)));
      } else {
        if (changed.isEmpty() && h.note() == null) continue;
        out.add(new JobSnapshot(h.id(), h.effectiveOn(), h.jobTitle(), h.departmentId(), h.departmentName(), h.teamId(), h.teamName(),
            h.managerId(), h.managerName(), h.organisationId(), h.organisationName(), h.employmentType(), h.employmentStatus(), h.note(),
            h.recordedByName(), h.recordedAt(), List.copyOf(changed)));
      }
    }
    java.util.Collections.reverse(out);
    return out;
  }

  // ---- Skills ----

  @Transactional(readOnly = true)
  public List<PersonSkill> skills(UUID membershipId) {
    viewer();
    requireMember(membershipId);
    return skillsOf(List.of(membershipId)).getOrDefault(membershipId, List.of());
  }

  /** Replaces someone's skills. A name nobody has used yet becomes a new skill. */
  public List<PersonSkill> setSkills(UUID membershipId, List<SkillLevel> wanted) {
    UUID me = viewer();
    requireMember(membershipId);
    if (!me.equals(membershipId) && !canEditJobs(me) && !managesUpTheChain(me, membershipId)) {
      throw ApiException.forbidden("You can only change your own skills.");
    }
    var byName = new LinkedHashMap<String, SkillLevel>();
    for (var s : wanted) {
      String name = s.name() == null ? "" : s.name().strip().replaceAll("\\s+", " ");
      if (name.isEmpty() || name.length() > 60) throw ApiException.badRequest("invalid_skill", "Skill names are 1 to 60 characters.");
      if (s.level() < 1 || s.level() > 4) throw ApiException.badRequest("invalid_level", "Levels go from 1 to 4.");
      byName.put(name.toLowerCase(java.util.Locale.ROOT), new SkillLevel(name, s.level()));
    }
    if (byName.size() > MAX_SKILLS) throw ApiException.badRequest("too_many_skills", "Keep it to " + MAX_SKILLS + " skills.");
    UUID tenant = TenantContext.require();
    var before = new LinkedHashSet<>(skillsOf(List.of(membershipId)).getOrDefault(membershipId, List.of()).stream()
        .map(p -> p.name().toLowerCase(java.util.Locale.ROOT) + ":" + p.level()).toList());
    jdbc.sql("delete from person_skills where membership_id = ?").param(membershipId).update();
    for (var s : byName.values()) {
      jdbc.sql("insert into skills (id, tenant_id, name) values (?, ?, ?) on conflict (tenant_id, lower(name)) do nothing")
          .params(UUID.randomUUID(), tenant, s.name()).update();
      UUID skill = jdbc.sql("select id from skills where lower(name) = lower(?)").param(s.name()).query(UUID.class).single();
      jdbc.sql("insert into person_skills (tenant_id, membership_id, skill_id, level) values (?, ?, ?, ?)")
          .params(tenant, membershipId, skill, s.level()).update();
    }
    var after = skillsOf(List.of(membershipId)).getOrDefault(membershipId, List.of());
    var afterKeys = new LinkedHashSet<>(after.stream().map(p -> p.name().toLowerCase(java.util.Locale.ROOT) + ":" + p.level()).toList());
    if (!before.equals(afterKeys)) {
      audit.record("member.skills_updated", "membership", membershipId, Map.of("skills", after.size()));
      search.refreshPerson(membershipId);
    }
    return after;
  }

  @Transactional(readOnly = true)
  public List<SkillOption> skillOptions(@Nullable String q) {
    viewer();
    String like = q == null || q.isBlank() ? "%" : "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
    return jdbc.sql("""
            select s.id, s.name, count(ps.membership_id) from skills s
            left join person_skills ps on ps.skill_id = s.id
            where s.name ilike ?
            group by s.id, s.name order by count(ps.membership_id) desc, lower(s.name) limit 50""")
        .param(like).query((rs, n) -> new SkillOption(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3))).list();
  }

  // ---- Work ----

  @Transactional(readOnly = true)
  public PersonWorkSummary workOf(UUID membershipId) {
    UUID me = viewer();
    requireMember(membershipId);
    var finder = work.getIfAvailable();
    if (finder == null) return new PersonWorkSummary(List.of(), List.of());
    return new PersonWorkSummary(finder.projectsOf(membershipId, me), finder.openTasksOf(membershipId, me, 25));
  }

  // ---- Org chart ----

  /** Everyone in the org chart today, or as they were on a past date (from their job history). */
  @Transactional(readOnly = true)
  public List<OrgChartNode> chart(@Nullable LocalDate asOf, @Nullable UUID organisationId) {
    viewer();
    if (asOf == null || !asOf.isBefore(LocalDate.now(ZoneId.of("UTC")))) {
      return jdbc.sql("""
              select m.id, u.name, p.job_title, p.manager_membership_id, p.department_id, d.name, p.team_id, p.organisation_id, p.photo_file_id
              from memberships m join users u on u.id = m.user_id
              left join employee_profiles p on p.membership_id = m.id
              left join departments d on d.id = p.department_id
              where m.kind = 'member' and m.status = 'active' and (cast(:org as uuid) is null or p.organisation_id = :org)
              order by lower(u.name)""")
          .param("org", organisationId).query((rs, n) -> node(rs)).list();
    }
    // As of a past date: each person's latest snapshot on or before it, for people who had joined and not left by then.
    return jdbc.sql("""
            select h.membership_id, u.name, h.job_title, h.manager_membership_id, h.department_id, d.name, h.team_id, h.organisation_id,
                   p.photo_file_id
            from (select distinct on (membership_id) * from employment_history where effective_on <= :asOf
                  order by membership_id, effective_on desc, recorded_at desc) h
            join memberships m on m.id = h.membership_id
            join users u on u.id = m.user_id
            left join employee_profiles p on p.membership_id = m.id
            left join departments d on d.id = h.department_id
            where m.kind = 'member' and h.employment_status <> 'left' and (cast(:org as uuid) is null or h.organisation_id = :org)
            order by lower(u.name)""")
        .param("asOf", asOf).param("org", organisationId).query((rs, n) -> node(rs)).list();
  }

  private static OrgChartNode node(ResultSet rs) throws SQLException {
    return new OrgChartNode(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class),
        rs.getObject(5, UUID.class), rs.getString(6), rs.getObject(7, UUID.class), rs.getObject(8, UUID.class), rs.getObject(9, UUID.class));
  }

  // ---- Helpers ----

  private String nameOf(UUID membershipId) {
    return jdbc.sql("select u.name from memberships m join users u on u.id = m.user_id where m.id = ?")
        .param(membershipId).query(String.class).single();
  }

  private int count(String sql, Object... params) {
    return jdbc.sql(sql).params(params).query(Integer.class).single();
  }
}
