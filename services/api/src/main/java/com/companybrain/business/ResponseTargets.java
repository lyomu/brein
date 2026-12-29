package com.companybrain.business;

import com.companybrain.shared.Nullable;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A client's response targets (ADR 0055). They follow their contract: active only once a person marks
 * the contract active, and they apply only while it is active and today is within their dates. Mail
 * asks here when a client's message arrives, to start the reply clock.
 */
@Service
@Transactional
public class ResponseTargets {
  /** A set of targets, in plain words for screens and cards. */
  public record View(UUID id, UUID contractId, @Nullable UUID documentId, int firstResponseMinutes, @Nullable Integer resolutionMinutes, String firstResponse,
      @Nullable String resolution, String supportHours, LocalDate startsOn, @Nullable LocalDate endsOn, String status) {}

  /** When the first reply to a client's message is due, and whose targets set it. */
  public record Due(UUID customerId, Instant at) {}

  private final JdbcClient jdbc;

  ResponseTargets(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  private static final String SELECT = """
      select t.id, t.contract_id, t.document_id, t.first_response_minutes, t.resolution_minutes, t.time_zone, t.round_the_clock, t.support_days,
             t.support_from, t.support_to, t.starts_on, t.ends_on, t.status, t.customer_id
      from crm_response_targets t""";

  private record Row(View view, SupportHours hours, UUID customerId) {}

  private static Row row(java.sql.ResultSet rs) throws java.sql.SQLException {
    var hours = SupportHours.of(SupportHours.zone(rs.getString(6)), rs.getBoolean(7), (Object[]) rs.getArray(8).getArray(),
        rs.getObject(9, LocalTime.class), rs.getObject(10, LocalTime.class));
    Integer resolution = (Integer) rs.getObject(5);
    var view = new View(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getInt(4), resolution,
        SupportHours.say(rs.getInt(4)), resolution == null ? null : SupportHours.say(resolution), hours.describe(), rs.getObject(11, LocalDate.class),
        rs.getObject(12, LocalDate.class), rs.getString(13));
    return new Row(view, hours, rs.getObject(14, UUID.class));
  }

  /** Every set the client has had, newest first. Callers check access to the client. */
  @Transactional(readOnly = true)
  List<View> forCustomer(UUID customerId) {
    return jdbc.sql(SELECT + " where t.customer_id = ? order by t.created_at desc").param(customerId).query((rs, n) -> row(rs).view()).list();
  }

  /** Draft targets for a new contract; they wait for the contract to be marked active. */
  UUID addDraft(UUID customerId, UUID contractId, @Nullable UUID documentId, int firstResponseMinutes, @Nullable Integer resolutionMinutes, SupportHours hours,
      LocalDate startsOn, @Nullable LocalDate endsOn) {
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into crm_response_targets (id, tenant_id, customer_id, contract_id, document_id, first_response_minutes, resolution_minutes, time_zone,
              round_the_clock, support_days, support_from, support_to, starts_on, ends_on)
            values (?, cb_current_tenant(), ?, ?, ?, ?, ?, ?, ?, cast(? as smallint[]), ?, ?, ?, ?)""")
        .params(id, customerId, contractId, documentId, firstResponseMinutes, resolutionMinutes, hours.zone().getId(), hours.roundTheClock(), hours.dayNumbers(),
            hours.from(), hours.to(), startsOn, endsOn).update();
    return id;
  }

  /** Called when a person marks a contract active or terminated: its targets follow, and a new active set ends the client's last one. */
  void onContract(UUID contractId, String status) {
    if ("active".equals(status)) {
      var customer = jdbc.sql("select customer_id from crm_response_targets where contract_id = ? limit 1").param(contractId).query(UUID.class).optional();
      if (customer.isEmpty()) return;
      jdbc.sql("update crm_response_targets set status = 'ended' where customer_id = ? and status = 'active' and contract_id <> ?").params(customer.get(), contractId).update();
      jdbc.sql("update crm_response_targets set status = 'active' where contract_id = ? and status = 'draft'").param(contractId).update();
    } else {
      jdbc.sql("update crm_response_targets set status = 'ended' where contract_id = ? and status <> 'ended'").param(contractId).update();
    }
  }

  /**
   * When the first reply to a client's message received at {@code at} is due: the client's active
   * targets, while their contract is active and today is within their dates. Empty when none apply.
   */
  @Transactional(readOnly = true)
  public Optional<Due> firstResponseDue(UUID customerId, Instant at) {
    return jdbc.sql(SELECT + """
             join crm_contracts k on k.id = t.contract_id
            where t.customer_id = ? and t.status = 'active' and k.status = 'active'
              and t.starts_on <= current_date and (t.ends_on is null or t.ends_on >= current_date)
              and (k.ends_on is null or k.ends_on >= current_date)
            limit 1""").param(customerId).query((rs, n) -> row(rs)).optional()
        .map(r -> new Due(r.customerId(), r.hours().addMinutes(at, r.view().firstResponseMinutes())));
  }

  /** For the audit log. */
  static Map<String, Object> summary(int firstResponseMinutes, SupportHours hours) {
    return Map.of("firstResponse", SupportHours.say(firstResponseMinutes), "supportHours", hours.describe());
  }
}
