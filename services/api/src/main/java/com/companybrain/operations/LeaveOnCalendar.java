package com.companybrain.operations;

import com.companybrain.calendar.OutOfOffice;
import com.companybrain.organisation.PersonAway;
import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Approved leave, as the calendar and profiles need it: who is away and when. The type and the reason stay here. */
@Component
class LeaveOnCalendar implements OutOfOffice, PersonAway {
  private final JdbcClient jdbc;

  LeaveOnCalendar(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  public List<Away> approvedBetween(Collection<UUID> people, LocalDate from, LocalDate to) {
    if (people.isEmpty()) return List.of();
    return jdbc.sql("""
            select person_id, from_date, to_date from leave_requests
            where status = 'approved' and person_id = any(?) and from_date <= ? and to_date >= ?
            order by from_date""")
        .params(people.toArray(UUID[]::new), to, from)
        .query((rs, n) -> new Away(rs.getObject(1, UUID.class), rs.getObject(2, LocalDate.class), rs.getObject(3, LocalDate.class)))
        .list();
  }

  @Override
  @Nullable
  public LocalDate awayUntil(UUID membershipId, LocalDate day) {
    return jdbc.sql("select to_date from leave_requests where status = 'approved' and person_id = ? and from_date <= ? and to_date >= ? order by to_date desc limit 1")
        .params(membershipId, day, day).query(LocalDate.class).optional().orElse(null);
  }
}
