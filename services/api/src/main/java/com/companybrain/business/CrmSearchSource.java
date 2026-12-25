package com.companybrain.business;

import com.companybrain.access.Permissions;
import com.companybrain.search.LiveSearchSource;
import com.companybrain.search.Search;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Customers, their contacts and deals, and leads in a person's search (ADR 0044). Searched live, never
 * copied into the shared index, and only for people with crm.manage, so customer data never reaches an
 * AI answer through search.
 */
@Component
class CrmSearchSource implements LiveSearchSource {
  private final JdbcClient jdbc;
  private final Access access;

  CrmSearchSource(JdbcClient jdbc, Access access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  @Override
  public String type() {
    return "customer";
  }

  @Override
  @Transactional(readOnly = true)
  public List<Search.SearchResult> find(UUID membershipId, String query, int limit) {
    if (query == null || query.isBlank() || !access.has(membershipId, Permissions.CRM_MANAGE)) return List.of();
    String like = "%" + query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
    return jdbc.sql("""
        select id, title, subtitle, link from (
          select c.id, c.name as title, case when c.archived_at is null then 'Customer' else 'Customer, archived' end as subtitle,
                 '/operations/customers/' || c.id as link, 0 as rank, lower(c.name) as sort
          from crm_customers c where c.name ilike :q or c.website ilike :q
          union all
          select k.id, k.name, 'Contact at ' || c.name || case when k.email <> '' then ' · ' || k.email else '' end,
                 '/operations/customers/' || c.id, 1, lower(k.name)
          from crm_contacts k join crm_customers c on c.id = k.customer_id where k.name ilike :q or k.email ilike :q
          union all
          select o.id, o.name, 'Opportunity with ' || c.name, '/operations/customers/' || c.id, 2, lower(o.name)
          from crm_opportunities o join crm_customers c on c.id = o.customer_id where o.name ilike :q
          union all
          select l.id, l.name, 'Lead' || case when l.company <> '' then ' · ' || l.company else '' end,
                 case when l.customer_id is not null then '/operations/customers/' || l.customer_id else '/operations/customers?tab=leads&lead=' || l.id end, 3, lower(l.name)
          from crm_leads l where l.name ilike :q or l.company ilike :q or l.email ilike :q
        ) found order by rank, sort limit :lim""")
        .param("q", like).param("lim", Math.max(1, limit))
        .query((rs, n) -> new Search.SearchResult(rs.getObject(1, UUID.class), "customer", rs.getString(2), rs.getString(3), rs.getString(4)))
        .list();
  }
}
