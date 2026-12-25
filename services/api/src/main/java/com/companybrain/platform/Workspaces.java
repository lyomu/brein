package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * What the console shows about workspaces (ADR 0041, stage 2). Reads the saved daily figures and a few cheap live counts,
 * never company content.
 */
@Service
class Workspaces {
  static final int PAGE_SIZE = 50;
  private static final JsonMapper JSON = JsonMapper.builder().build();
  private static final Map<String, String> SORTS = Map.of(
      "name", "lower(t.name), t.id",
      "created", "t.created_at desc, t.id",
      "people", "people desc, t.id",
      "active", "active_people desc nulls last, t.id",
      "ai", "ai_cost desc, t.id");

  private final PlatformDb db;
  private final PlatformOps ops;

  Workspaces(PlatformDb db, PlatformOps ops) {
    this.db = db;
    this.ops = ops;
  }

  record WorkspaceSummary(UUID id, String slug, String name, String plan, String status, OffsetDateTime createdAt, @Nullable Integer seatLimit, long people,
      @Nullable Long activePeople, long aiCostMicros30Days, @Nullable OffsetDateTime deleteAfter, @Nullable OffsetDateTime licenceExpiresAt, boolean onHold) {}

  record WorkspacePage(List<WorkspaceSummary> items, int total, int page, int pageSize) {}

  record WorkspacePerson(String name, String email) {}

  record WorkspaceDetail(UUID id, String slug, String name, String plan, String status, OffsetDateTime createdAt, @Nullable Integer seatLimit,
      @Nullable OffsetDateTime licenceExpiresAt, Map<String, Boolean> flags, @Nullable OffsetDateTime deletionRequestedAt, @Nullable OffsetDateTime deleteAfter,
      @Nullable UUID holdId, @Nullable String holdReason, long members, long tasks, long aiCostMicrosThisMonth, long aiCallsThisMonth,
      @Nullable OffsetDateTime lastActive, long outboxPending, long outboxDead, long integrationsFailing, boolean ownerJoined, List<WorkspacePerson> owners,
      List<String> oldAddresses, @Nullable OffsetDateTime trialEndsAt) {}

  record TimelineEntry(UUID id, OffsetDateTime at, String kind, String actorName, @Nullable String action, @Nullable String reason, @Nullable String body,
      boolean mine, @Nullable String before, @Nullable String after) {}

  record WorkspaceUsageDay(LocalDate day, @Nullable Long people, @Nullable Long activePeople, @Nullable Long storageBytes, @Nullable Long mailSent, long aiCalls,
      long aiCostMicros, long errors) {}

  record GrowthDay(LocalDate day, long people, long activePeople, long newWorkspaces) {}

  record Attention(UUID workspaceId, String slug, String name, String kind, String detail) {}

  record PlatformOverview(int workspaces, int active, int suspended, int deleting, int trials, long people, long activeYesterday, int newLast30Days,
      int newPrevious30Days, long aiCostMicrosThisMonth, List<GrowthDay> growth, List<Attention> attention) {}

  /** Status as people think of it: a workspace waiting to be deleted is "deleting", whatever it was before. */
  private static final String STATUS = "case when t.deletion_requested_at is not null then 'deleting' else t.status end";

  WorkspacePage list(@Nullable String q, @Nullable String plan, @Nullable String status, @Nullable String sort, int page) {
    String order = SORTS.getOrDefault(sort == null ? "name" : sort, SORTS.get("name"));
    int p = Math.max(page, 1);
    String like = q == null || q.isBlank() ? null : "%" + q.strip().toLowerCase().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
    var sql = new StringBuilder("""
        with counts as (select tenant_id, members from cb_tenant_member_counts()),
        latest as (select distinct on (workspace_id) workspace_id, active_people from platform.usage_daily
                   where day >= (now() at time zone 'UTC')::date - 2 order by workspace_id, day desc),
        ai as (select workspace_id, sum(ai_cost_micros) ai_cost from platform.usage_daily where day > (now() at time zone 'UTC')::date - 30 group by workspace_id)
        """);
    if (like != null) sql.append(", owners as (select distinct tenant_id from cb_owner_emails() where email like :q)\n");
    sql.append("""
        select t.id, t.slug, t.name, t.plan, %s as status, t.created_at, t.seat_limit, coalesce(c.members, 0) as people, l.active_people,
               coalesce(a.ai_cost, 0) as ai_cost, t.deletion_requested_at, t.licence_expires_at,
               exists (select 1 from platform.legal_holds h where h.workspace_id = t.id and h.lifted_at is null), count(*) over ()
        from tenants t left join counts c on c.tenant_id = t.id left join latest l on l.workspace_id = t.id left join ai a on a.workspace_id = t.id
        where (cast(:plan as text) is null or t.plan = cast(:plan as text))
          and (cast(:status as text) is null or %s = cast(:status as text))
        """.formatted(STATUS, STATUS));
    if (like != null) sql.append(" and (lower(t.name) like :q or t.slug like :q or t.id in (select tenant_id from owners))\n");
    sql.append(" order by ").append(order).append(" limit :limit offset :offset");
    var spec = db.jdbc().sql(sql.toString()).param("plan", blankToNull(plan)).param("status", blankToNull(status)).param("limit", PAGE_SIZE)
        .param("offset", (p - 1) * PAGE_SIZE);
    if (like != null) spec = spec.param("q", like);
    int[] total = {0};
    var items = spec.query((rs, n) -> {
      total[0] = rs.getInt(14);
      OffsetDateTime requested = rs.getObject(11, OffsetDateTime.class);
      return new WorkspaceSummary(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
          rs.getObject(6, OffsetDateTime.class), (Integer) rs.getObject(7), rs.getLong(8), (Long) rs.getObject(9), rs.getLong(10),
          requested == null ? null : requested.plusDays(Deletion.GRACE_DAYS), rs.getObject(12, OffsetDateTime.class), rs.getBoolean(13));
    }).list();
    if (items.isEmpty() && p > 1) total[0] = count(plan, status, like);
    return new WorkspacePage(items, total[0], p, PAGE_SIZE);
  }

  private int count(@Nullable String plan, @Nullable String status, @Nullable String like) {
    var sql = "select count(*) from tenants t where (cast(:plan as text) is null or t.plan = cast(:plan as text)) and (cast(:status as text) is null or "
        + STATUS + " = cast(:status as text))" + (like == null ? "" : " and (lower(t.name) like :q or t.slug like :q or t.id in "
        + "(select tenant_id from cb_owner_emails() where email like :q))");
    var spec = db.jdbc().sql(sql).param("plan", blankToNull(plan)).param("status", blankToNull(status));
    if (like != null) spec = spec.param("q", like);
    return spec.query(Integer.class).single();
  }

  WorkspaceDetail detail(UUID id) {
    var t = ops.require(id);
    var flags = new LinkedHashMap<String, Boolean>();
    JSON.readTree(t.flags()).properties().forEach(e -> flags.put(e.getKey(), e.getValue().asBoolean(true)));
    var created = db.jdbc().sql("select created_at from tenants where id = ?").param(id).query(OffsetDateTime.class).single();
    var trialEnds = db.jdbc().sql("select trial_ends_at from tenants where id = ?").param(id).query((rs, n) -> rs.getObject(1, OffsetDateTime.class)).single();
    record Hold(UUID id, String reason) {}
    var hold = db.jdbc().sql("select id, reason from platform.legal_holds where workspace_id = ? and lifted_at is null").param(id)
        .query((rs, n) -> new Hold(rs.getObject(1, UUID.class), rs.getString(2))).optional().orElse(null);
    var owners = db.jdbc().sql("select name, email from cb_tenant_owners(?) order by name").param(id)
        .query((rs, n) -> new WorkspacePerson(rs.getString(1), rs.getString(2))).list();
    var old = db.jdbc().sql("select slug from platform.old_addresses where workspace_id = ? and expires_at > now() order by slug").param(id)
        .query(String.class).list();
    return db.jdbc().sql("select * from cb_workspace_figures(?)").param(id).query((rs, n) -> new WorkspaceDetail(t.id(), t.slug(), t.name(), t.plan(),
        t.deletionRequestedAt() != null ? "deleting" : t.status(), created, t.seatLimit(), t.licenceExpiresAt(), flags, t.deletionRequestedAt(),
        t.deletionRequestedAt() == null ? null : t.deletionRequestedAt().plusDays(Deletion.GRACE_DAYS), hold == null ? null : hold.id(),
        hold == null ? null : hold.reason(), rs.getLong("members"), rs.getLong("tasks"), rs.getLong("ai_cost_micros"), rs.getLong("ai_calls"),
        rs.getObject("last_active", OffsetDateTime.class), rs.getLong("outbox_pending"), rs.getLong("outbox_dead"), rs.getLong("integrations_failing"),
        rs.getBoolean("owner_joined"), owners, old, trialEnds)).single();
  }

  /** Staff actions and notes on one workspace, newest first. For the next page, pass the time of the last entry as {@code before}. */
  List<TimelineEntry> timeline(UUID id, @Nullable UUID me, @Nullable OffsetDateTime before, int limit) {
    ops.require(id);
    return db.jdbc().sql("""
            select * from (
              select a.id, a.occurred_at as at, 'action' as kind, a.actor_name, a.action, a.reason, null as body, a.actor_id as author, a.before::text, a.after::text
              from platform.audit a where a.workspace_id = :w and a.action <> 'workspace.note_added'
              union all
              select n.id, n.created_at, 'note', n.author_name, null, null, n.body, n.author_id, null, null
              from platform.workspace_notes n where n.workspace_id = :w
            ) x where cast(:before as timestamptz) is null or x.at < cast(:before as timestamptz)
            order by x.at desc, x.kind = 'note' desc limit :limit""")
        .param("w", id).param("before", before).param("limit", Math.min(Math.max(limit, 1), 200))
        .query((rs, n) -> {
          String kind = rs.getString(3);
          UUID author = rs.getObject(8, UUID.class);
          return new TimelineEntry(rs.getObject(1, UUID.class), rs.getObject(2, OffsetDateTime.class), kind, rs.getString(4), rs.getString(5),
              rs.getString(6), rs.getString(7), "note".equals(kind) && author != null && author.equals(me), rs.getString(9), rs.getString(10));
        }).list();
  }

  List<WorkspaceUsageDay> usage(UUID id, int days) {
    ops.require(id);
    int d = Math.min(Math.max(days, 1), 366);
    return db.jdbc().sql("""
            select day, people, active_people, storage_bytes, mail_sent, ai_calls, ai_cost_micros, errors from platform.usage_daily
            where workspace_id = ? and day > (now() at time zone 'UTC')::date - ? order by day""").params(id, d)
        .query((rs, n) -> new WorkspaceUsageDay(rs.getObject(1, LocalDate.class), (Long) rs.getObject(2), (Long) rs.getObject(3), (Long) rs.getObject(4),
            (Long) rs.getObject(5), rs.getLong(6), rs.getLong(7), rs.getLong(8))).list();
  }

  PlatformOverview overview() {
    record Base(int workspaces, int active, int suspended, int deleting, int trials, int new30, int prev30) {}
    var base = db.jdbc().sql("""
            select count(*), count(*) filter (where status = 'active' and deletion_requested_at is null),
                   count(*) filter (where status <> 'active' and deletion_requested_at is null), count(*) filter (where deletion_requested_at is not null),
                   count(*) filter (where plan = 'trial'), count(*) filter (where created_at > now() - interval '30 days'),
                   count(*) filter (where created_at <= now() - interval '30 days' and created_at > now() - interval '60 days')
            from tenants""")
        .query((rs, n) -> new Base(rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getInt(5), rs.getInt(6), rs.getInt(7))).single();
    long people = db.jdbc().sql("select coalesce(sum(members), 0) from cb_tenant_member_counts()").query(Long.class).single();
    long activeYesterday = db.jdbc().sql("select coalesce(sum(active_people), 0) from platform.usage_daily where day = (now() at time zone 'UTC')::date - 1")
        .query(Long.class).single();
    long aiMonth = db.jdbc().sql("select coalesce(sum(ai_cost_micros), 0) from platform.usage_daily where day >= date_trunc('month', (now() at time zone 'UTC')::date)::date")
        .query(Long.class).single();
    var growth = db.jdbc().sql("""
            select d::date, coalesce(u.people, 0), coalesce(u.active, 0), (select count(*) from tenants t where t.created_at::date = d::date)
            from generate_series((now() at time zone 'UTC')::date - 29, (now() at time zone 'UTC')::date, interval '1 day') d
            left join (select day, sum(people) people, sum(active_people) active from platform.usage_daily where day > (now() at time zone 'UTC')::date - 30 group by day) u
              on u.day = d::date
            order by 1""")
        .query((rs, n) -> new GrowthDay(rs.getObject(1, LocalDate.class), rs.getLong(2), rs.getLong(3), rs.getLong(4))).list();
    return new PlatformOverview(base.workspaces(), base.active(), base.suspended(), base.deleting(), base.trials(), people, activeYesterday, base.new30(),
        base.prev30(), aiMonth, growth, attention());
  }

  /** Things someone on the team should look at, most pressing first. Each line names the workspace and why. */
  List<Attention> attention() {
    var out = new ArrayList<Attention>();
    db.jdbc().sql("""
            select t.id, t.slug, t.name, h.outbox_dead, h.integrations_failing, h.owner_joined, t.created_at < now() - interval '3 days',
                   t.deletion_requested_at, t.licence_expires_at, t.seat_limit, coalesce(c.members, 0), t.status
            from tenants t join cb_workspace_health() h on h.tenant_id = t.id left join cb_tenant_member_counts() c on c.tenant_id = t.id
            order by t.name""")
        .query((rs, n) -> {
          UUID id = rs.getObject(1, UUID.class);
          String slug = rs.getString(2);
          String name = rs.getString(3);
          OffsetDateTime requested = rs.getObject(8, OffsetDateTime.class);
          OffsetDateTime licence = rs.getObject(9, OffsetDateTime.class);
          Integer seats = (Integer) rs.getObject(10);
          long members = rs.getLong(11);
          boolean active = "active".equals(rs.getString(12));
          if (rs.getLong(4) > 0) out.add(new Attention(id, slug, name, "events_failed", rs.getLong(4) + " events gave up after repeated failures."));
          if (rs.getLong(5) > 0) out.add(new Attention(id, slug, name, "integration_failing", rs.getLong(5) + " integrations are degraded or failing."));
          if (active && !rs.getBoolean(6) && rs.getBoolean(7)) out.add(new Attention(id, slug, name, "owner_not_joined", "No owner has joined yet."));
          if (requested != null && requested.plusDays(Deletion.GRACE_DAYS).isBefore(OffsetDateTime.now().plusDays(7))) {
            out.add(new Attention(id, slug, name, "deletion_soon", "Can be deleted for good from " + requested.plusDays(Deletion.GRACE_DAYS).toLocalDate() + "."));
          }
          if (active && licence != null && licence.isBefore(OffsetDateTime.now().plusDays(14))) {
            out.add(new Attention(id, slug, name, "licence_ending",
                licence.isBefore(OffsetDateTime.now()) ? "Licence ended " + licence.toLocalDate() + "." : "Licence ends " + licence.toLocalDate() + "."));
          }
          if (active && seats != null && members >= Math.ceil(seats * 0.9)) {
            out.add(new Attention(id, slug, name, "seats_full", members + " of " + seats + " seats used."));
          }
          return 0;
        }).list();
    return out;
  }

  @Nullable
  private static String blankToNull(@Nullable String s) {
    return s == null || s.isBlank() ? null : s.strip();
  }
}
