package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.files.FileSubjects;
import com.companybrain.shared.ApiException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Whose files these are. Vendor and invoice files are for finance, customer and contract files for
 * people who work in the CRM, and an order's files for whoever can see the order.
 */
@Component
class BusinessFiles implements FileSubjects {
  private static final Map<String, String> TABLES = Map.of("vendor", "vendors", "invoice", "invoices", "customer", "crm_customers", "contract", "crm_contracts");
  private final JdbcClient jdbc;
  private final Access access;
  private final Procurement procurement;

  BusinessFiles(JdbcClient jdbc, Access access, Procurement procurement) {
    this.jdbc = jdbc;
    this.access = access;
    this.procurement = procurement;
  }

  @Override
  public Set<String> types() {
    return Set.of("vendor", "invoice", "order", "customer", "contract");
  }

  @Override
  public void requireView(String type, UUID id) {
    if ("order".equals(type)) {
      procurement.order(id);
      return;
    }
    access.require(access.me(), "vendor".equals(type) || "invoice".equals(type) ? Permissions.FINANCE_MANAGE : Permissions.CRM_MANAGE);
    // The table comes from the fixed list above, never from the request.
    if (jdbc.sql("select count(*) from " + TABLES.get(type) + " where id = ?").param(id).query(Integer.class).single() == 0) throw ApiException.notFound("That record doesn't exist.");
  }

  @Override
  public void requireEdit(String type, UUID id) {
    requireView(type, id);
    if (!"order".equals(type)) return;
    UUID me = access.me();
    if (!procurement.order(id).requestedBy().equals(me)) access.require(me, Permissions.FINANCE_MANAGE);
  }
}
