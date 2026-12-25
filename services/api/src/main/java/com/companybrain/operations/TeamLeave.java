package com.companybrain.operations;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Leave seen across the team (ADR 0023): who is out on which days, and everyone's balances for the
 * people who look after them. Every member may see who is away and when, as the calendar already shows
 * "Out of office"; the kind of leave and the reason stay with the person, their approver, their manager
 * and the organisation's managers. Pending leave is shown only to those same people.
 */
@Service
@Transactional(readOnly = true)
public class TeamLeave {
  static final int MAX_DAYS = 366;
  private final JdbcClient jdbc;
  private final Staff staff;

  TeamLeave(JdbcClient jdbc, Staff staff) {
    this.jdbc = jdbc;
    this.staff = staff;
  }

  /** Someone away between two dates. type and reason are empty when the viewer may not see them. */
  public record TeamLeaveEntry(UUID id, UUID personId, String personName, LocalDate from, LocalDate to, int days,
      @Schema(allowableValues = {"pending", "approved"}) String status, @Nullable String type, @Nullable String reason, boolean mine) {}

  public record TeamBalance(UUID personId, String personName, List<Lifecycle.Balance> balances) {}

  public List<TeamLeaveEntry> whosOut(LocalDate from, LocalDate to) {
    UUID me = CurrentUser.require().membershipId();
    if (!staff.isMember(me)) return List.of();
    if (from == null || to == null || to.isBefore(from) || ChronoUnit.DAYS.between(from, to) > MAX_DAYS) {
      throw ApiException.badRequest("bad_range", "Choose a range of up to a year, the end not before the start.");
    }
    boolean manager = staff.manages(me);
    return jdbc.sql("""
            select l.id, l.person_id, u.name, l.from_date, l.to_date, l.days, l.status, t.name, l.reason,
                   (l.person_id = :me or l.approver_id = :me or ep.manager_membership_id = :me or :manager) as close
            from leave_requests l join leave_types t on t.id = l.leave_type_id
            join memberships m on m.id = l.person_id join users u on u.id = m.user_id
            left join employee_profiles ep on ep.membership_id = l.person_id
            where l.from_date <= :to and l.to_date >= :from and m.status = 'active'
              and (l.status = 'approved' or (l.status = 'pending' and (l.person_id = :me or l.approver_id = :me or ep.manager_membership_id = :me or :manager)))
            order by l.from_date, u.name""")
        .param("me", me).param("manager", manager).param("from", from).param("to", to)
        .query((rs, n) -> {
          boolean close = rs.getBoolean(10);
          return new TeamLeaveEntry(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getObject(4, LocalDate.class), rs.getObject(5, LocalDate.class),
              rs.getInt(6), rs.getString(7), close ? rs.getString(8) : null, close ? rs.getString(9) : null, me.equals(rs.getObject(2, UUID.class)));
        }).list();
  }

  /**
   * Leave balances for this year: for the organisation's managers, everyone active; for anyone else, the
   * people who report to them. Someone with no reports gets an empty list.
   */
  public List<TeamBalance> teamBalances(@Nullable Integer wantedYear) {
    UUID me = CurrentUser.require().membershipId();
    int year = wantedYear == null ? LocalDate.now().getYear() : wantedYear;
    if (year < 2000 || year > 2200) throw ApiException.badRequest("bad_year", "Choose a year from 2000 to 2200.");
    boolean manager = staff.manages(me);
    var rows = jdbc.sql("""
            select m.id, u.name, t.id, t.name, t.days_per_year,
                   coalesce((select sum(l.days) from leave_requests l where l.person_id = m.id and l.leave_type_id = t.id
                             and l.status = 'approved' and extract(year from l.from_date) = :year), 0)
            from memberships m join users u on u.id = m.user_id
            left join employee_profiles ep on ep.membership_id = m.id
            cross join leave_types t
            where m.status = 'active' and (:manager or ep.manager_membership_id = :me)
            order by lower(u.name), m.id, lower(t.name)""")
        .param("me", me).param("manager", manager).param("year", year)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2),
            new Lifecycle.Balance(rs.getObject(3, UUID.class), rs.getString(4), rs.getInt(5), rs.getInt(6), rs.getInt(5) - rs.getInt(6))}).list();
    var byPerson = new LinkedHashMap<UUID, TeamBalance>();
    for (var r : rows) {
      byPerson.computeIfAbsent((UUID) r[0], k -> new TeamBalance(k, (String) r[1], new ArrayList<>())).balances().add((Lifecycle.Balance) r[2]);
    }
    return List.copyOf(byPerson.values());
  }
}
