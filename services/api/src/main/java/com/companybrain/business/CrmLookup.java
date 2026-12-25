package com.companybrain.business;

import com.companybrain.access.Permissions;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** What other modules (mail) may ask of the CRM: find a lead or a customer by email, and whether a person may open them. */
@Component
public class CrmLookup {
  public record LeadRef(UUID id, String name, String company) {}

  public record CustomerRef(UUID id, String name) {}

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

  /** The customers with a contact at this email address. Used to link mail automatically; shows nothing to anyone. */
  public java.util.List<CustomerRef> customersByContactEmail(String email) {
    if (email == null || email.isBlank()) return java.util.List.of();
    return jdbc.sql("select distinct c.id, c.name from crm_contacts k join crm_customers c on c.id = k.customer_id where lower(k.email) = lower(:e)").param("e", email.strip())
        .query((rs, n) -> new CustomerRef(rs.getObject(1, UUID.class), rs.getString(2))).list();
  }

  /** The customer, only if the person may work in the CRM. */
  public Optional<CustomerRef> openableCustomer(UUID customerId, UUID membershipId) {
    if (!access.has(membershipId, Permissions.CRM_MANAGE)) return Optional.empty();
    return jdbc.sql("select id, name from crm_customers where id = :id").param("id", customerId)
        .query((rs, n) -> new CustomerRef(rs.getObject(1, UUID.class), rs.getString(2))).optional();
  }

  /** The lead, only if the person may work in the CRM. */
  public Optional<LeadRef> openable(UUID leadId, UUID membershipId) {
    if (!access.has(membershipId, Permissions.CRM_MANAGE)) return Optional.empty();
    return jdbc.sql("select id, name, company from crm_leads where id = :id").param("id", leadId)
        .query((rs, n) -> new LeadRef(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).optional();
  }
}
