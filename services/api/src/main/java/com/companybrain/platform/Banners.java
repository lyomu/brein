package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.Entitlements;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/** Notices shown in the product, to everyone, some plans or chosen workspaces, between two times (ADR 0041, stage 4). */
@Service
class Banners {
  record BannerView(UUID id, String message, @Schema(allowableValues = {"info", "warning"}) String tone,
      @Schema(allowableValues = {"everyone", "plans", "workspaces"}) String audience, List<String> plans, List<UUID> workspaces, OffsetDateTime startsAt,
      @Nullable OffsetDateTime endsAt, String createdBy, @Nullable OffsetDateTime endedAt, boolean showing) {}

  record BannerNew(String message, @Nullable String tone, @Nullable String audience, @Nullable List<String> plans, @Nullable List<UUID> workspaces,
      @Nullable OffsetDateTime startsAt, @Nullable OffsetDateTime endsAt, String reason) {}

  record BannerEnd(String reason) {}

  private final PlatformDb db;
  private final StaffAudit audit;
  private final PlatformOps ops;
  private final Entitlements entitlements;

  Banners(PlatformDb db, StaffAudit audit, PlatformOps ops, Entitlements entitlements) {
    this.db = db;
    this.audit = audit;
    this.ops = ops;
    this.entitlements = entitlements;
  }

  List<BannerView> list() {
    return db.jdbc().sql("""
            select id, message, tone, audience, plans, workspaces, starts_at, ends_at, created_by, ended_at,
                   ended_at is null and starts_at <= now() and (ends_at is null or ends_at > now())
            from platform.banners order by ended_at is not null or (ends_at is not null and ends_at <= now()), starts_at desc limit 100""")
        .query((rs, n) -> new BannerView(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), List.of((String[]) rs.getArray(5).getArray()),
            List.of((UUID[]) rs.getArray(6).getArray()), rs.getObject(7, OffsetDateTime.class), rs.getObject(8, OffsetDateTime.class), rs.getString(9),
            rs.getObject(10, OffsetDateTime.class), rs.getBoolean(11)))
        .list();
  }

  BannerView create(@Nullable BannerNew body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    String message = Incidents.text(body.message(), 300, "message");
    String tone = body.tone() == null ? "info" : body.tone();
    if (!List.of("info", "warning").contains(tone)) throw ApiException.badRequest("bad_tone", "Choose information or warning.");
    String audience = body.audience() == null ? "everyone" : body.audience();
    List<String> plans = body.plans() == null ? List.of() : body.plans();
    List<UUID> workspaces = body.workspaces() == null ? List.of() : body.workspaces();
    switch (audience) {
      case "everyone" -> {
        plans = List.of();
        workspaces = List.of();
      }
      case "plans" -> {
        if (plans.isEmpty()) throw ApiException.badRequest("plans_required", "Choose at least one plan.");
        for (String p : plans) if (entitlements.plan(p).isEmpty()) throw ApiException.badRequest("bad_plan", "Choose plans from the catalogue.");
        workspaces = List.of();
      }
      case "workspaces" -> {
        if (workspaces.isEmpty() || workspaces.size() > 1000) throw ApiException.badRequest("workspaces_required", "Choose between 1 and 1,000 workspaces.");
        for (UUID w : workspaces) ops.require(w);
        plans = List.of();
      }
      default -> throw ApiException.badRequest("bad_audience", "Show it to everyone, to plans or to chosen workspaces.");
    }
    OffsetDateTime starts = body.startsAt() == null ? OffsetDateTime.now() : body.startsAt();
    if (body.endsAt() != null && !body.endsAt().isAfter(starts)) throw ApiException.badRequest("bad_end", "End it after it starts.");
    UUID id = UUID.randomUUID();
    var finalPlans = plans;
    var finalWorkspaces = workspaces;
    db.inTx(() -> {
      db.jdbc().sql("""
              insert into platform.banners (id, message, tone, audience, plans, workspaces, starts_at, ends_at, created_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?)""")
          .params(id, message, tone, audience, finalPlans.toArray(String[]::new), finalWorkspaces.toArray(UUID[]::new), starts, body.endsAt(), audit.me().name())
          .update();
      audit.record("banner.created", null, message, reason, null, Map.of("audience", audience, "tone", tone));
    });
    return list().stream().filter(b -> b.id().equals(id)).findFirst().orElseThrow();
  }

  void end(UUID id, @Nullable BannerEnd body) {
    if (body == null) throw ApiException.badRequest("reason_required", "Say why, in a few words. It is kept in the audit log.");
    String reason = StaffAudit.reason(body.reason());
    db.inTx(() -> {
      String message = db.jdbc().sql("update platform.banners set ended_at = now() where id = ? and ended_at is null returning message").param(id)
          .query(String.class).optional().orElseThrow(() -> ApiException.notFound("No showing banner with that id."));
      audit.record("banner.ended", null, message, reason, null, null);
    });
  }
}
