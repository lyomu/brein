package com.companybrain.organisation;

import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Writes a full snapshot of someone's job into employment_history whenever it changes (ADR 0045). */
@Component
class JobHistory {
  private final JdbcClient jdbc;

  JobHistory(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Copies the person's current profile as their job from effectiveOn. */
  @Transactional(propagation = Propagation.MANDATORY)
  void snapshot(UUID membershipId, LocalDate effectiveOn, @Nullable String note, @Nullable UUID recordedBy) {
    jdbc.sql("""
            insert into employment_history (id, tenant_id, membership_id, effective_on, job_title, department_id, team_id,
                                            manager_membership_id, organisation_id, employment_type, employment_status, note, recorded_by)
            select ?, p.tenant_id, p.membership_id, ?, p.job_title, p.department_id, p.team_id, p.manager_membership_id,
                   p.organisation_id, p.employment_type, p.employment_status, ?, ?
            from employee_profiles p where p.membership_id = ?""")
        .params(UUID.randomUUID(), effectiveOn, note, recordedBy, membershipId).update();
  }

  /** The effective date of the person's latest snapshot, or null when there is none. */
  @Nullable
  @Transactional(propagation = Propagation.MANDATORY)
  LocalDate latest(UUID membershipId) {
    return jdbc.sql("select effective_on from employment_history where membership_id = ? order by effective_on desc limit 1")
        .param(membershipId).query(LocalDate.class).optional().orElse(null);
  }
}
