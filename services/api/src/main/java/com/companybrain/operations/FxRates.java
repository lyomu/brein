package com.companybrain.operations;

import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.Currency;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Currencies for Operations and procurement (ADR 0023, 0034). Each workspace has a home currency, in
 * which budgets, spending and approval limits are kept. An amount in another currency is converted at
 * the rate of the day it is entered and keeps that rate. The rate is finance's own override when there
 * is one for that day, else the European Central Bank's reference rate (crossed through the euro), which
 * {@link EcbFeed} fetches daily. With neither, entering the amount is refused rather than guessed.
 */
@Service
@Transactional
public class FxRates {
  static final MathContext RATE = new MathContext(18, RoundingMode.HALF_UP);
  private final JdbcClient jdbc;
  private final Staff staff;
  private final AuditLog audit;

  FxRates(JdbcClient jdbc, Staff staff, AuditLog audit) {
    this.jdbc = jdbc;
    this.staff = staff;
    this.audit = audit;
  }

  /**
   * The home currency, the currencies that can be used, and whether the asker may change these settings.
   * {@code currencies} holds every ISO 4217 code; {@code currencyOptions} adds each one's name and whether
   * the European Central Bank publishes a rate for it, so others need a rate from finance before use.
   */
  public record FinanceSettings(String homeCurrency, List<String> currencies, List<CurrencyOption> currencyOptions, boolean canEdit) {}

  /** A currency that can be chosen: "KES", "Kenyan Shilling", and whether a reference rate exists for it. */
  public record CurrencyOption(String code, String name, boolean referenceRate) {}

  /** Today's rate into the home currency for one currency. */
  public record FxRate(String currency, BigDecimal rateToHome, LocalDate onDate, @Schema(allowableValues = {"override", "ecb"}) String source) {}

  public record FxRateOverride(UUID id, String currency, BigDecimal rateToHome, LocalDate fromDate, String createdByName) {}

  /** An amount turned into the home currency: the rate used and the result in home cents. */
  public record Converted(String currency, BigDecimal rate, long homeCents) {}

  /**
   * Every circulating ISO 4217 currency by code, with its English name. Funds, precious metals and test
   * codes (X.., plus a few fund codes) are left out: no one invoices in them.
   */
  private static final java.util.Set<String> NOT_IN_USE = java.util.Set.of(
      // fund and accounting codes
      "BOV", "CHE", "CHW", "CLF", "COU", "MXV", "USN", "USS", "UYI", "UYW",
      // currencies that have been replaced, which the JDK still lists
      "ADP", "AFA", "ATS", "AYM", "AZM", "BEF", "BGL", "CSD", "CUC", "CYP", "DEM", "EEK", "ESP", "FIM", "FRF", "GHC", "GRD",
      "GWP", "HRK", "IEP", "ITL", "LTL", "LUF", "LVL", "MGF", "MRO", "MTL", "MZM", "NLG", "PTE", "ROL", "RUR", "SDD", "SIT",
      "SKK", "SLL", "SRG", "STD", "TMM", "TPE", "TRL", "VEB", "VEF", "YUM", "ZMK", "ZWD", "ZWN", "ZWR");

  static final Map<String, String> ISO_CURRENCIES = Currency.getAvailableCurrencies().stream()
      .filter(c -> !c.getCurrencyCode().startsWith("X") && c.getDefaultFractionDigits() >= 0
          && !NOT_IN_USE.contains(c.getCurrencyCode()))
      .collect(java.util.stream.Collectors.toMap(Currency::getCurrencyCode, c -> c.getDisplayName(Locale.ENGLISH), (a, b) -> a, java.util.TreeMap::new));

  /** A real ISO 4217 code, upper case; anything else is refused. */
  static String currency(@Nullable String code) {
    String c = code == null ? "" : code.strip().toUpperCase(Locale.ROOT);
    try {
      if (!c.matches("[A-Z]{3}")) throw new IllegalArgumentException();
      Currency.getInstance(c);
      return c;
    } catch (IllegalArgumentException e) {
      throw ApiException.badRequest("bad_currency", "Choose a currency by its three-letter code, such as EUR or USD.");
    }
  }

  @Transactional(readOnly = true)
  public String homeCurrency() {
    return jdbc.sql("select home_currency from finance_settings").query(String.class).optional().orElse("USD");
  }

  /** Units of the home currency that one unit of this currency buys on a day. */
  @Transactional(readOnly = true)
  public BigDecimal rateToHome(String code, LocalDate on) {
    String c = currency(code);
    String home = homeCurrency();
    if (c.equals(home)) return BigDecimal.ONE;
    var override = jdbc.sql("select rate_to_home from fx_rate_overrides where currency = ? and from_date <= ? order by from_date desc limit 1").params(c, on)
        .query(BigDecimal.class).optional();
    if (override.isPresent()) return override.get();
    var cross = ecbCross(c, home, on);
    if (cross == null) throw ApiException.conflict("no_rate", "There is no exchange rate from " + c + " to " + home + " yet. Ask finance to add one.");
    return cross;
  }

  /** The ECB rate from one currency to another on or before a day, through the euro; empty when either is missing. */
  private @Nullable BigDecimal ecbCross(String from, String to, LocalDate on) {
    BigDecimal fromPerEur = perEur(from, on);
    BigDecimal toPerEur = perEur(to, on);
    if (fromPerEur == null || toPerEur == null) return null;
    return toPerEur.divide(fromPerEur, RATE);
  }

  private @Nullable BigDecimal perEur(String c, LocalDate on) {
    if ("EUR".equals(c)) return BigDecimal.ONE;
    return jdbc.sql("select per_eur from fx_rates where currency = ? and on_date <= ? order by on_date desc limit 1").params(c, on).query(BigDecimal.class).optional().orElse(null);
  }

  /** Converts cents of a currency into home cents at the day's rate, rounding half up. */
  @Transactional(readOnly = true)
  public Converted convert(@Nullable String code, long cents, LocalDate on) {
    String c = code == null || code.isBlank() ? homeCurrency() : currency(code);
    BigDecimal rate = rateToHome(c, on);
    long home = BigDecimal.valueOf(cents).multiply(rate).setScale(0, RoundingMode.HALF_UP).longValueExact();
    return new Converted(c, rate, home);
  }

  @Transactional(readOnly = true)
  public FinanceSettings settings() {
    UUID me = CurrentUser.require().membershipId();
    var reference = new TreeSet<String>(jdbc.sql("select distinct currency from fx_rates").query(String.class).list());
    reference.add("EUR");
    var codes = new TreeSet<String>(ISO_CURRENCIES.keySet());
    codes.addAll(reference);
    codes.addAll(jdbc.sql("select distinct currency from fx_rate_overrides").query(String.class).list());
    String home = homeCurrency();
    codes.add(home);
    var options = codes.stream().map(c -> new CurrencyOption(c, ISO_CURRENCIES.getOrDefault(c, c), reference.contains(c))).toList();
    return new FinanceSettings(home, List.copyOf(codes), options, staff.financeManages(me));
  }

  private UUID requireFinance() {
    UUID me = CurrentUser.require().membershipId();
    if (!staff.financeManages(me)) throw ApiException.forbidden("Only finance can change currencies and rates.");
    return me;
  }

  /**
   * Changes the home currency. Allowed only while every order, invoice and expense is in the current home
   * currency and there are no rate overrides: those records are then relabelled, not converted, because
   * before currencies existed every amount was simply in the workspace's one currency.
   */
  public FinanceSettings setHomeCurrency(String code) {
    UUID me = requireFinance();
    String c = currency(code);
    String home = homeCurrency();
    if (c.equals(home)) return settings();
    int foreign = jdbc.sql("""
        select (select count(*) from purchase_orders where currency <> :home) + (select count(*) from invoices where currency <> :home)
             + (select count(*) from expense_requests where currency <> :home) + (select count(*) from fx_rate_overrides)""").param("home", home).query(Integer.class).single();
    if (foreign > 0) throw ApiException.conflict("currency_in_use", "The home currency can't change once amounts in other currencies or rate overrides exist.");
    jdbc.sql("""
        insert into finance_settings (tenant_id, home_currency, updated_by) values (?, ?, ?)
        on conflict (tenant_id) do update set home_currency = excluded.home_currency, updated_by = excluded.updated_by, updated_at = now()""")
        .params(TenantContext.require(), c, me).update();
    jdbc.sql("update purchase_orders set currency = ? where currency = ?").params(c, home).update();
    jdbc.sql("update invoices set currency = ? where currency = ?").params(c, home).update();
    jdbc.sql("update expense_requests set currency = ? where currency = ?").params(c, home).update();
    audit.record("finance.home_currency", "finance_settings", c, Map.of("from", home));
    return settings();
  }

  /** Today's rate for every currency that can be used, other than the home currency. */
  @Transactional(readOnly = true)
  public List<FxRate> rates() {
    String home = homeCurrency();
    LocalDate today = LocalDate.now();
    return settings().currencies().stream().filter(c -> !c.equals(home)).map(c -> {
      var o = jdbc.sql("select rate_to_home, from_date from fx_rate_overrides where currency = ? and from_date <= ? order by from_date desc limit 1").params(c, today)
          .query((rs, n) -> new FxRate(c, rs.getBigDecimal(1), rs.getObject(2, LocalDate.class), "override")).optional();
      if (o.isPresent()) return o.get();
      BigDecimal cross = ecbCross(c, home, today);
      if (cross == null) return null;
      LocalDate day = jdbc.sql("select max(on_date) from fx_rates where currency in (?, ?)").params(c, home).query(LocalDate.class).optional().orElse(today);
      return new FxRate(c, cross, day == null ? today : day, "ecb");
    }).filter(java.util.Objects::nonNull).toList();
  }

  @Transactional(readOnly = true)
  public List<FxRateOverride> overrides() {
    return jdbc.sql("""
            select o.id, o.currency, o.rate_to_home, o.from_date, u.name from fx_rate_overrides o join memberships m on m.id = o.created_by join users u on u.id = m.user_id
            order by o.currency, o.from_date desc""")
        .query((rs, n) -> new FxRateOverride(rs.getObject(1, UUID.class), rs.getString(2), rs.getBigDecimal(3), rs.getObject(4, LocalDate.class), rs.getString(5))).list();
  }

  public List<FxRateOverride> addOverride(String code, BigDecimal rateToHome, @Nullable LocalDate fromDate) {
    UUID me = requireFinance();
    String c = currency(code);
    if (c.equals(homeCurrency())) throw ApiException.badRequest("home_currency", "The home currency doesn't need a rate.");
    if (rateToHome == null || rateToHome.signum() <= 0 || rateToHome.compareTo(new BigDecimal("1000000")) > 0) throw ApiException.badRequest("bad_rate", "Give a rate above zero.");
    LocalDate from = fromDate == null ? LocalDate.now() : fromDate;
    jdbc.sql("""
        insert into fx_rate_overrides (id, tenant_id, currency, rate_to_home, from_date, created_by) values (?, ?, ?, ?, ?, ?)
        on conflict (tenant_id, currency, from_date) do update set rate_to_home = excluded.rate_to_home, created_by = excluded.created_by, created_at = now()""")
        .params(UUID.randomUUID(), TenantContext.require(), c, rateToHome.round(RATE), from, me).update();
    audit.record("finance.rate_override", "fx_rate_override", c, Map.of("rate", rateToHome.toPlainString(), "from", from.toString()));
    return overrides();
  }

  public List<FxRateOverride> deleteOverride(UUID id) {
    requireFinance();
    if (jdbc.sql("delete from fx_rate_overrides where id = ?").param(id).update() == 0) throw ApiException.notFound("That rate doesn't exist.");
    audit.record("finance.rate_override_removed", "fx_rate_override", id, Map.of());
    return overrides();
  }

  /** Stores one day of reference rates. Returns how many were new or changed. Not tied to any workspace. */
  int storeEcb(LocalDate day, Map<String, BigDecimal> perEur) {
    int n = 0;
    for (var e : perEur.entrySet()) {
      n += jdbc.sql("insert into fx_rates (currency, on_date, per_eur) values (?, ?, ?) on conflict (currency, on_date) do update set per_eur = excluded.per_eur where fx_rates.per_eur <> excluded.per_eur")
          .params(e.getKey(), day, e.getValue()).update();
    }
    return n;
  }
}
