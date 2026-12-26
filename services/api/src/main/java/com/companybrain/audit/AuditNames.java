package com.companybrain.audit;

import com.companybrain.shared.Nullable;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Turns the ids in audit rows into names, so the audit log reads as "Amara gave Kofi a seat on Figma" rather than
 * a list of ids. Only kinds of record whose names an auditor may see anyway: people, teams, departments, places,
 * assets, licences, money records and workspace set-up. A private project shows as "Private project"; wiki pages,
 * mail, chat and meetings keep their ids. A lookup that fails only leaves the id in place.
 */
@Component
class AuditNames {
  private static final Logger log = LoggerFactory.getLogger(AuditNames.class);
  static final Pattern UUID_TEXT = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

  /** How to name one kind of record, and where it opens in the app ({id} is replaced). */
  private record Kind(String sql, @Nullable String link) {}

  private static final Map<String, Kind> KINDS = Map.ofEntries(
      Map.entry("membership", new Kind("select m.id, u.name from memberships m join users u on u.id = m.user_id where m.id = any (?)", "/people/{id}")),
      Map.entry("team", new Kind("select id, name from teams where id = any (?)", "/people/teams/{id}")),
      Map.entry("department", new Kind("select id, name from departments where id = any (?)", "/people/departments/{id}")),
      Map.entry("location", new Kind("select id, name from locations where id = any (?)", "/admin/locations")),
      Map.entry("asset", new Kind("select id, name from assets where id = any (?)", "/operations/assets/{id}")),
      Map.entry("licence", new Kind("select id, name from licences where id = any (?)", "/operations/licences/{id}")),
      Map.entry("project", new Kind("select id, case when visibility = 'private' then 'Private project' else name end from projects where id = any (?)", "/work/projects/{id}")),
      Map.entry("goal", new Kind("select id, title from goals where id = any (?)", "/work/goals?goal={id}")),
      Map.entry("portfolio", new Kind("select id, name from portfolios where id = any (?)", "/work/portfolios?portfolio={id}")),
      Map.entry("budget", new Kind("select id, name from budgets where id = any (?)", "/operations/finance/budgets/{id}")),
      Map.entry("expense", new Kind("select id, left(coalesce(nullif(description, ''), 'Expense'), 80) from expense_requests where id = any (?)", "/operations/finance/expenses/{id}")),
      Map.entry("purchase_order", new Kind("select id, 'PO-' || number from purchase_orders where id = any (?)", "/operations/procurement/orders/{id}")),
      Map.entry("vendor", new Kind("select id, name from vendors where id = any (?)", "/operations/procurement/vendors/{id}")),
      Map.entry("cost_centre", new Kind("select id, name from cost_centres where id = any (?)", null)),
      Map.entry("crm_customer", new Kind("select id, name from crm_customers where id = any (?)", "/operations/crm/{id}")),
      Map.entry("request", new Kind("select id, title from requests where id = any (?)", "/operations/requests/{id}")),
      Map.entry("workflow", new Kind("select id, name from workflows where id = any (?)", "/operations/workflows/{id}")),
      Map.entry("automation_rule", new Kind("select id, name from automation_rules where id = any (?)", null)),
      Map.entry("agent", new Kind("select id, name from agents where id = any (?)", "/workforce/agents")));

  /** Ids inside the details are tried as these kinds, in order (people first: most ids there are people). */
  private static final List<String> DETAIL_KINDS = List.of("membership", "team", "location", "department", "asset", "licence", "budget");

  private final JdbcClient jdbc;

  AuditNames(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Nullable
  static String link(@Nullable String targetType, @Nullable String targetId) {
    if (targetType == null || targetId == null || !UUID_TEXT.matcher(targetId).matches()) return null;
    var kind = KINDS.get(targetType);
    return kind == null || kind.link() == null ? null : kind.link().replace("{id}", targetId);
  }

  /** Names for the given ids of one kind; ids it cannot name are left out. */
  Map<String, String> names(String type, Collection<String> ids) {
    var kind = KINDS.get(type);
    var uuids = ids.stream().filter(s -> s != null && UUID_TEXT.matcher(s).matches()).distinct().map(UUID::fromString).toArray(UUID[]::new);
    if (kind == null || uuids.length == 0) return Map.of();
    var out = new HashMap<String, String>();
    try {
      jdbc.sql(kind.sql()).param(uuids).query((rs, n) -> {
        out.put(rs.getObject(1, UUID.class).toString(), rs.getString(2));
        return null;
      }).list();
    } catch (RuntimeException e) {
      log.debug("Could not name audit targets of kind {}", type, e);
    }
    return out;
  }

  /** Names every id found in the details, trying each likely kind until one names it. */
  Map<String, String> detailNames(Collection<String> ids) {
    var left = new java.util.LinkedHashSet<String>();
    for (String s : ids) if (s != null && UUID_TEXT.matcher(s).matches()) left.add(s.toLowerCase(java.util.Locale.ROOT));
    var out = new HashMap<String, String>();
    for (String kind : DETAIL_KINDS) {
      if (left.isEmpty()) break;
      var found = names(kind, left);
      out.putAll(found);
      left.removeAll(found.keySet());
    }
    return out;
  }

  /** Every id written anywhere in some JSON text. */
  static Set<String> idsIn(String json) {
    var out = new java.util.HashSet<String>();
    var m = UUID_TEXT.matcher(json == null ? "" : json);
    while (m.find()) out.add(m.group().toLowerCase(java.util.Locale.ROOT));
    return out;
  }

  static List<String> kinds() {
    return new ArrayList<>(KINDS.keySet());
  }
}
