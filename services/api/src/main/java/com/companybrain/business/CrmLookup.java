package com.companybrain.business;

import com.companybrain.access.Permissions;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** What other modules (mail) may ask of the CRM: find a lead by email, and whether a person may open it. */
@Component
public class CrmLookup {
  public record LeadRef(UUID id, String name, String company) {}

  private final JdbcClient jdbc;
  private final Access access;

  CrmLookup(JdbcClient jdbc, Access access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  /** The lead with this email address, if any. Used to link mail automatically; shows nothing to anyone. */
  public Optional<LeadRef> leadByEmail(String email) {
    if (email == null || email.isBlank()) return Optional.empty();
    return jdbc.sql("select id, name, company from crm_leads where lower(email) = lower(:e) order by created_at limit 1").param("e", email.strip())
        .query((rs, n) -> new LeadRef(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).optional();
  }

  /** The lead, only if the person may work in the CRM. */
  public Optional<LeadRef> openable(UUID leadId, UUID membershipId) {
    if (!access.has(membershipId, Permissions.CRM_MANAGE)) return Optional.empty();
    return jdbc.sql("select id, name, company from crm_leads where id = :id").param("id", leadId)
        .query((rs, n) -> new LeadRef(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).optional();
  }
}
