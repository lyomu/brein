package com.companybrain.operations;

import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Csv;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The rest of assets and licences (ADR 0023 update): a licence's page and history, importing assets from a
 * spreadsheet, what one person holds and taking it all back when they leave, and assets from a purchase order.
 */
@Service
@Transactional
public class AssetDesk {
  static final int IMPORT_MAX = 1000;
  static final int ORDER_MAX = 50;
  static final List<String> COLUMNS = List.of("name", "tag", "category", "make", "model", "serial", "location", "condition", "supplier", "purchased_on", "cost", "warranty_until", "assigned_to", "notes");

  private final JdbcClient jdbc;
  private final Staff staff;
  private final Finance finance;
  private final Lifecycle lifecycle;
  private final AuditLog audit;

  AssetDesk(JdbcClient jdbc, Staff staff, Finance finance, Lifecycle lifecycle, AuditLog audit) {
    this.jdbc = jdbc;
    this.staff = staff;
    this.finance = finance;
    this.lifecycle = lifecycle;
    this.audit = audit;
  }

  public record LicenceEvent(UUID id, @Schema(allowableValues = {"added", "edited", "seat_given", "seat_taken"}) String kind, String detail, @Nullable String personName, String actorName,
      Instant createdAt) {}

  /** holders and history are for managers; someone with a seat sees the licence alone. */
  public record LicenceDetail(Finance.Licence licence, List<Finance.SeatHolder> holders, List<LicenceEvent> history, boolean canEdit) {}

  /** One line of an import: line is the spreadsheet's own line number, counting the header as 1. */
  public record AssetImportRow(int line, boolean ok, String message) {}

  /** saved says whether anything was added: never in a check, and never when a line has a problem. */
  public record AssetImportResult(int created, boolean saved, List<AssetImportRow> rows) {}

  /** What one person holds. canReturn is for managers, who can take it all back. */
  public record Equipment(UUID personId, String personName, List<Finance.Asset> assets, List<Finance.Licence> licences, boolean canReturn) {}

  private UUID me() {
    return CurrentUser.require().membershipId();
  }

  private void requireManager() {
    if (!staff.manages(me())) throw ApiException.forbidden("Only people who manage the organisation can do that.");
  }

  // ---- Licences ------------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public LicenceDetail licenceDetail(UUID id) {
    var licence = finance.licence(id);
    if (!staff.manages(me())) return new LicenceDetail(licence, List.of(), List.of(), false);
    var history = jdbc.sql("""
            select e.id, e.kind, e.detail, pu.name, au.name, e.created_at from licence_events e
            join memberships am on am.id = e.actor_id join users au on au.id = am.user_id
            left join memberships pm on pm.id = e.person_id left join users pu on pu.id = pm.user_id
            where e.licence_id = ? order by e.created_at desc, e.id limit 200""").param(id)
        .query((rs, n) -> new LicenceEvent(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getObject(6, OffsetDateTime.class).toInstant())).list();
    return new LicenceDetail(licence, finance.seatHolders(id), history, true);
  }

  // ---- Import --------------------------------------------------------------------------------

  /** The header line of an import file, for people to fill in. */
  public String importTemplate() {
    return String.join(",", COLUMNS) + "\r\n";
  }

  /**
   * Adds assets from CSV. Every line is checked first; if any has a problem, nothing is added and each
   * problem is said. With check, nothing is added either way.
   */
  public AssetImportResult importAssets(String csv, boolean check) {
    requireManager();
    var rows = Csv.parse(csv);
    if (rows.isEmpty()) throw ApiException.badRequest("empty_file", "The file is empty.");
    var index = new HashMap<String, Integer>();
    var header = rows.get(0);
    for (int i = 0; i < header.size(); i++) {
      String col = header.get(i).strip().toLowerCase(Locale.ROOT).replace(' ', '_');
      if (col.equals("purchased") || col.equals("bought_on")) col = "purchased_on";
      if (col.equals("warranty")) col = "warranty_until";
      if (col.equals("serial_number")) col = "serial";
      if (col.equals("assigned") || col.equals("holder")) col = "assigned_to";
      if (COLUMNS.contains(col)) index.putIfAbsent(col, i);
    }
    if (!index.containsKey("name")) throw ApiException.badRequest("bad_header", "The first line must name the columns, and one of them must be name. Download the template to see them all.");
    if (rows.size() - 1 > IMPORT_MAX) throw ApiException.badRequest("too_many", "Import at most " + IMPORT_MAX + " assets at a time.");
    if (rows.size() == 1) throw ApiException.badRequest("empty_file", "The file has a header but no assets under it.");

    var taken = new HashSet<String>();
    for (String t : jdbc.sql("select lower(tag) from assets").query(String.class).list()) taken.add(t);
    var inFile = new HashSet<String>();
    var report = new ArrayList<AssetImportRow>();
    var ready = new ArrayList<Map.Entry<Finance.AssetFields, UUID>>();
    for (int r = 1; r < rows.size(); r++) {
      var row = rows.get(r);
      int line = r + 1;
      java.util.function.Function<String, String> cell = c -> {
        Integer i = index.get(c);
        return i == null || i >= row.size() ? "" : row.get(i).strip();
      };
      try {
        var fields = new Finance.AssetFields(cell.apply("name"), cell.apply("tag"), cell.apply("category").isEmpty() ? "device" : cell.apply("category"), cell.apply("make"),
            cell.apply("model"), cell.apply("serial"), cell.apply("location"), cell.apply("condition"), cell.apply("supplier"), date(cell.apply("purchased_on"), "purchased_on"),
            cents(cell.apply("cost")), date(cell.apply("warranty_until"), "warranty_until"), cell.apply("notes"));
        var clean = Finance.clean(fields);
        if (!clean.tag().isEmpty()) {
          String key = clean.tag().toLowerCase(Locale.ROOT);
          if (taken.contains(key)) throw ApiException.conflict("tag_exists", "An asset already has the tag " + clean.tag() + ".");
          if (!inFile.add(key)) throw ApiException.conflict("tag_twice", "The tag " + clean.tag() + " is used twice in the file.");
        }
        UUID holder = person(cell.apply("assigned_to"));
        ready.add(Map.entry(clean, holder == null ? new UUID(0, 0) : holder));
        report.add(new AssetImportRow(line, true, clean.tag().isEmpty() ? "Ready: " + clean.name() + " (gets the next tag)" : "Ready: " + clean.name() + " (" + clean.tag() + ")"));
      } catch (ApiException e) {
        report.add(new AssetImportRow(line, false, e.getMessage()));
      }
    }
    boolean problems = report.stream().anyMatch(x -> !x.ok());
    if (check || problems) return new AssetImportResult(0, false, report);
    var none = new UUID(0, 0);
    // Lines with their own tag go first, so a tag picked for a blank line never takes one the file asks for.
    ready.sort(java.util.Comparator.comparing(e -> e.getKey().tag().isEmpty()));
    for (var entry : ready) {
      UUID id = finance.insertAsset(entry.getKey(), null, null);
      if (!entry.getValue().equals(none)) finance.assignAsset(id, entry.getValue(), null, null);
    }
    audit.record("assets.imported", "asset", "import", Map.of("count", ready.size()));
    return new AssetImportResult(ready.size(), true, report);
  }

  private static @Nullable LocalDate date(String v, String column) {
    if (v.isEmpty()) return null;
    try {
      return LocalDate.parse(v);
    } catch (java.time.format.DateTimeParseException e) {
      throw ApiException.badRequest("bad_date", column + " \"" + v + "\" isn't a date written like 2026-03-31.");
    }
  }

  /** 1,299.00 or $1299 as cents. */
  private static @Nullable Long cents(String v) {
    String s = v.replaceAll("[\\s,$€£]", "");
    if (s.isEmpty()) return null;
    try {
      var amount = new BigDecimal(s);
      if (amount.signum() < 0) throw ApiException.badRequest("bad_cost", "A cost can't be negative.");
      return amount.movePointRight(2).setScale(0, java.math.RoundingMode.HALF_UP).longValueExact();
    } catch (NumberFormatException | ArithmeticException e) {
      throw ApiException.badRequest("bad_cost", "cost \"" + v + "\" isn't an amount like 1299.00.");
    }
  }

  /** The active member with this email, if one is given. */
  private @Nullable UUID person(String email) {
    if (email.isEmpty()) return null;
    return jdbc.sql("select m.id from memberships m join users u on u.id = m.user_id where lower(u.email) = lower(?) and m.status = 'active'").param(email).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.badRequest("bad_person", "No one in this workspace has the email " + email + "."));
  }

  // ---- One person's equipment ----------------------------------------------------------------

  /** What a person holds, for them or a manager. */
  @Transactional(readOnly = true)
  public Equipment equipment(UUID personId) {
    UUID me = me();
    boolean manager = staff.manages(me);
    if (!manager && !me.equals(personId)) throw ApiException.notFound("That person doesn't exist.");
    var assets = finance.assetsWhere("a.assigned_to = ?", personId);
    return new Equipment(personId, staff.name(personId), assets, finance.licencesHeldBy(personId), manager);
  }

  /**
   * Takes back what the person holds: the assets given (or all of them) go to stock and the seats given (or
   * all of them) are freed. When they hold nothing afterwards, an open leaving checklist's "Return devices"
   * step is ticked.
   */
  public Equipment returnEquipment(UUID personId, @Nullable List<UUID> assetIds, @Nullable List<UUID> licenceIds) {
    requireManager();
    var held = equipment(personId);
    int assets = 0;
    int seats = 0;
    for (var a : held.assets()) {
      if (assetIds != null && !assetIds.contains(a.id())) continue;
      finance.assignAsset(a.id(), null, null, "in_stock");
      assets++;
    }
    for (var l : held.licences()) {
      if (licenceIds != null && !licenceIds.contains(l.id())) continue;
      finance.releaseSeat(l.id(), personId);
      seats++;
    }
    var after = equipment(personId);
    if (after.assets().isEmpty() && after.licences().isEmpty()) {
      var steps = jdbc.sql("""
              select i.id from lifecycle_items i join lifecycle_processes p on p.id = i.process_id
              where p.person_id = ? and p.kind = 'offboarding' and p.status = 'open' and not i.done and i.title ilike 'Return devices%'""").param(personId).query(UUID.class).list();
      for (UUID step : steps) lifecycle.tick(step, true);
    }
    if (assets + seats > 0) audit.record("assets.returned", "membership", personId, Map.of("assets", assets, "seats", seats));
    return after;
  }

  // ---- From a purchase order -----------------------------------------------------------------

  private void requireFinance() {
    UUID me = me();
    if (!staff.manages(me) && !staff.financeManages(me)) throw ApiException.forbidden("Only finance or people who manage the organisation can add assets.");
  }

  /**
   * Adds count assets bought on one order, each with the next tag, the supplier, the day and its share of
   * the order's cost. The business module checks the order may be turned into assets.
   */
  public List<Finance.Asset> fromOrder(UUID orderId, int orderNumber, String supplier, LocalDate boughtOn, @Nullable Long unitCostCents, int count, String name, @Nullable String category) {
    requireFinance();
    if (count < 1 || count > ORDER_MAX) throw ApiException.badRequest("bad_count", "Add 1 to " + ORDER_MAX + " assets from one order.");
    for (int i = 0; i < count; i++) {
      finance.insertAsset(new Finance.AssetFields(name, null, category == null || category.isBlank() ? "device" : category, null, null, null, null, "new",
          supplier.length() > 120 ? supplier.substring(0, 120) : supplier, boughtOn, unitCostCents, null, null), orderId, orderNumber);
    }
    audit.record("assets.from_order", "purchase_order", orderId, Map.of("count", count, "number", orderNumber));
    return forOrder(orderId);
  }

  /** The assets bought on one order. */
  @Transactional(readOnly = true)
  public List<Finance.Asset> forOrder(UUID orderId) {
    requireFinance();
    return finance.assetsWhere("a.order_id = ?", orderId);
  }
}
