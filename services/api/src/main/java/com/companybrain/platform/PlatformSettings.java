package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.AccessStates;
import com.companybrain.tenancy.Entitlements;
import com.companybrain.tenancy.SlugRules;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/**
 * Platform settings (ADR 0041 decisions 21 to 23): who may sign up, what a new workspace starts on, addresses kept back, the terms
 * owners accept, and a workspace's trial end date.
 */
@Service
class PlatformSettings {
  private static final Pattern VERSION = Pattern.compile("^[a-z0-9.-]{1,40}$");

  record PlatformSettingsView(boolean signupOpen, String defaultPlan, int trialDays, List<String> reservedAddresses, String updatedBy, OffsetDateTime updatedAt) {}

  record SettingsChange(@Nullable Boolean signupOpen, @Nullable String defaultPlan, @Nullable Integer trialDays, @Nullable List<String> reservedAddresses,
      String reason) {}

  record TermsVersionView(String version, String summary, String body, OffsetDateTime publishedAt, String publishedBy) {}

  record TermsPublish(String version, @Nullable String summary, String body, String reason) {}

  record TrialChange(@Nullable OffsetDateTime endsAt, String reason) {}

  private final PlatformDb db;
  private final StaffAudit audit;
  private final Entitlements entitlements;
  private final PlatformOps ops;
  private final AccessStates access;

  PlatformSettings(PlatformDb db, StaffAudit audit, Entitlements entitlements, PlatformOps ops, AccessStates access) {
    this.db = db;
    this.audit = audit;
    this.entitlements = entitlements;
    this.ops = ops;
    this.access = access;
  }

  PlatformSettingsView get() {
    return db.jdbc().sql("select signup_open, default_plan, trial_days, reserved_addresses, updated_by, updated_at from platform.settings")
        .query((rs, n) -> new PlatformSettingsView(rs.getBoolean(1), rs.getString(2), rs.getInt(3), List.of((String[]) rs.getArray(4).getArray()), rs.getString(5),
            rs.getObject(6, OffsetDateTime.class)))
        .single();
  }

  PlatformSettingsView change(@Nullable SettingsChange body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    var before = get();
    boolean open = body.signupOpen() == null ? before.signupOpen() : body.signupOpen();
    String plan = body.defaultPlan() == null ? before.defaultPlan() : body.defaultPlan().strip();
    var chosen = entitlements.plan(plan).orElseThrow(() -> ApiException.badRequest("bad_plan", "Choose a plan from the catalogue."));
    if (chosen.archived()) throw ApiException.badRequest("plan_archived", "That plan is archived. Choose another one.");
    int days = body.trialDays() == null ? before.trialDays() : body.trialDays();
    if (days < 1 || days > 365) throw ApiException.badRequest("bad_trial", "A trial lasts 1 to 365 days.");
    List<String> reserved = before.reservedAddresses();
    if (body.reservedAddresses() != null) {
      if (body.reservedAddresses().size() > 500) throw ApiException.badRequest("too_many", "Keep at most 500 addresses back.");
      var clean = new ArrayList<String>();
      for (String raw : body.reservedAddresses()) {
        String s = SlugRules.normalise(raw);
        if (!clean.contains(s)) clean.add(s);
      }
      reserved = List.copyOf(clean);
    }
    var finalReserved = reserved;
    db.inTx(() -> {
      db.jdbc().sql("""
              update platform.settings set signup_open = ?, default_plan = ?, trial_days = ?, reserved_addresses = ?, updated_by = ?, updated_at = now()""")
          .params(open, plan, days, finalReserved.toArray(String[]::new), audit.me().name()).update();
      audit.record("settings.changed", null, null, reason, details(before.signupOpen(), before.defaultPlan(), before.trialDays(), before.reservedAddresses()),
          details(open, plan, days, finalReserved));
    });
    return get();
  }

  private static Map<String, Object> details(boolean open, String plan, int days, List<String> reserved) {
    var m = new LinkedHashMap<String, Object>();
    m.put("signupOpen", open);
    m.put("defaultPlan", plan);
    m.put("trialDays", days);
    m.put("reservedAddresses", reserved);
    return m;
  }

  List<TermsVersionView> terms() {
    return db.jdbc().sql("""
            select v.version, v.summary, v.body, v.published_at, v.published_by from platform.terms_versions v order by v.published_at desc, v.version desc""")
        .query((rs, n) -> new TermsVersionView(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class), rs.getString(5)))
        .list();
  }

  /** The newest version is the one owners are asked to accept at their next sign-in. */
  TermsVersionView publish(@Nullable TermsPublish body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    String version = body.version() == null ? "" : body.version().strip().toLowerCase(java.util.Locale.ROOT);
    if (!VERSION.matcher(version).matches()) throw ApiException.badRequest("bad_version", "Name the version with letters, digits, dots and dashes, like 2027-01.");
    String text = Incidents.text(body.body(), 100_000, "text");
    String summary = body.summary() == null ? "" : body.summary().strip();
    if (summary.length() > 500) throw ApiException.badRequest("summary_too_long", "Keep the summary under 500 characters.");
    db.inTx(() -> {
      int n = db.jdbc().sql("insert into platform.terms_versions (version, summary, body, published_by) values (?, ?, ?, ?) on conflict do nothing")
          .params(version, summary, text, audit.me().name()).update();
      if (n == 0) throw ApiException.conflict("version_taken", "That version already exists. Give the new one another name.");
      audit.record("terms.published", null, version, reason, null, Map.of("version", version));
    });
    return terms().stream().filter(t -> t.version().equals(version)).findFirst().orElseThrow();
  }

  /** Sets when a workspace's trial ends. Moving it later lifts the read-only an ended trial set. */
  void trial(UUID id, @Nullable TrialChange body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    if (body.endsAt() == null) throw ApiException.badRequest("ends_required", "Choose when the trial ends.");
    var t = ops.require(id);
    if (!"trial".equals(t.plan())) throw ApiException.conflict("not_trial", "This workspace isn't on the trial.");
    db.inTx(() -> {
      var before = db.jdbc().sql("select trial_ends_at from tenants where id = ?").param(id).query((rs, n) -> rs.getObject(1, OffsetDateTime.class)).single();
      db.jdbc().sql("update tenants set trial_ends_at = ? where id = ?").params(body.endsAt(), id).update();
      audit.record("workspace.trial_changed", t.forAudit(), null, reason, Map.of("endsAt", String.valueOf(before)), Map.of("endsAt", body.endsAt().toString()));
      audit.tellWorkspace(id, "platform.trial_changed", Map.of("endsAt", body.endsAt().toString()));
    });
    access.liftTrial(id);
  }
}
