package com.companybrain.work;

import com.companybrain.audit.AuditLog;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * A goal's check-ins and history (ADR 0021 update, December 2026). Every member reads them, as they read the goal;
 * whoever may edit the goal posts a check-in. Linked work in the history is named only for readers who can open it.
 */
@Service
@Transactional
public class GoalActivity {
  private final JdbcClient jdbc;
  private final Goals goals;
  private final AuditLog audit;
  private final Notifications notifications;
  private final JsonMapper json;

  GoalActivity(JdbcClient jdbc, Goals goals, AuditLog audit, Notifications notifications, JsonMapper json) {
    this.jdbc = jdbc;
    this.goals = goals;
    this.audit = audit;
    this.notifications = notifications;
    this.json = json;
  }

  /**
   * One line of a goal's history: an event (something changed, with `action` and `details`) or an update (a
   * check-in, with `health`, the goal's `progress` when it was posted, and a note in `body`).
   */
  public record GoalActivityEntry(
      String id,
      @Schema(allowableValues = {"event", "update"}) String kind,
      String action,
      @Nullable UUID actorId,
      String actorName,
      Instant at,
      String body,
      Map<String, Object> details,
      @Nullable @Schema(allowableValues = {"on_track", "at_risk", "off_track"}) String health,
      @Nullable Integer progress,
      boolean mine) {}

  /** Actions shown in a goal's history; anything else about the goal in the audit log stays out. */
  static final List<String> SHOWN = List.of("goal.created", "goal.updated", "goal.owner_changed", "goal.progress_set", "goal.progress_cleared",
      "goal.archived", "goal.restored", "goal.key_result_added", "goal.key_result_updated", "goal.key_result_removed", "goal.linked", "goal.unlinked");

  @Transactional(readOnly = true)
  public List<GoalActivityEntry> activity(UUID goalId, int limit) {
    var me = CurrentUser.require().membershipId();
    goals.get(goalId); // members only, and the goal must exist
    int n = Math.max(1, Math.min(limit, 200));
    var out = new ArrayList<GoalActivityEntry>();
    jdbc.sql("""
            select id::text, action, actor_id, coalesce(actor_name, 'Someone'), occurred_at, details::text from audit_log
            where target_type = 'goal' and target_id = :g and action in (:shown) order by occurred_at desc limit :n""")
        .param("g", goalId.toString()).param("shown", SHOWN).param("n", n)
        .query((rs, i) -> out.add(new GoalActivityEntry(rs.getString(1), "event", rs.getString(2), rs.getObject(3, UUID.class), rs.getString(4),
            rs.getObject(5, OffsetDateTime.class).toInstant(), "", named(rs.getString(2), details(rs.getString(6)), me), null, null,
            me.equals(rs.getObject(3, UUID.class))))).list();
    jdbc.sql("""
            select g.id::text, g.author_id, u.name, g.created_at, g.body, g.health, g.progress
            from goal_updates g join memberships m on m.id = g.author_id join users u on u.id = m.user_id
            where g.goal_id = ? order by g.created_at desc limit ?""").params(goalId, n)
        .query((rs, i) -> out.add(new GoalActivityEntry(rs.getString(1), "update", "goal.checked_in", rs.getObject(2, UUID.class), rs.getString(3),
            rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getString(5), Map.of(), rs.getString(6), rs.getInt(7),
            me.equals(rs.getObject(2, UUID.class))))).list();
    out.sort(Comparator.comparing(GoalActivityEntry::at).reversed());
    return out.size() > n ? List.copyOf(out.subList(0, n)) : out;
  }

  /** A link event names its work only for a reader who can open it; for anyone else it is "Private work". */
  private Map<String, Object> named(String action, Map<String, Object> details, UUID me) {
    if (!action.equals("goal.linked") && !action.equals("goal.unlinked")) return details;
    var out = new HashMap<>(details);
    String label = null;
    try {
      label = goals.linkLabel(String.valueOf(details.get("type")), UUID.fromString(String.valueOf(details.get("id"))), me);
    } catch (IllegalArgumentException e) {
      // an old or odd entry: show it without a name
    }
    out.put("label", label == null ? "Private work" : label);
    out.remove("id");
    return out;
  }

  private Map<String, Object> details(@Nullable String text) {
    if (text == null || text.isBlank()) return Map.of();
    try {
      return json.readValue(text, new TypeReference<Map<String, Object>>() {});
    } catch (RuntimeException e) {
      return Map.of();
    }
  }

  /**
   * Posts a check-in: how the goal is going and a note. The goal's progress at that moment is kept with it, so the
   * history shows how it moved. At risk or off track tells the goal's owner, unless they posted it.
   */
  public GoalActivityEntry checkIn(UUID goalId, String health, @Nullable String body) {
    var me = CurrentUser.require();
    goals.requireEditor(goalId);
    if (!List.of("on_track", "at_risk", "off_track").contains(health))
      throw ApiException.badRequest("invalid_health", "Health is on track, at risk or off track.");
    String text = body == null ? "" : body.strip();
    if (text.length() > 5000) throw ApiException.badRequest("invalid_body", "Keep the note under 5000 characters.");
    var goal = goals.get(goalId).goal();
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into goal_updates (id, tenant_id, goal_id, author_id, health, progress, body)
            values (?, cb_current_tenant(), ?, ?, ?, ?, ?)""")
        .params(id, goalId, me.membershipId(), health, goal.progress(), text).update();
    audit.record("goal.checked_in", "goal", goalId, Map.of("health", health, "progress", goal.progress()));
    if (!"on_track".equals(health) && !goal.ownerId().equals(me.membershipId())) {
      notifications.notify(goal.ownerId(), NotificationType.GOAL_HEALTH, goal.title() + " is " + health.replace('_', ' '),
          text.isEmpty() ? "Progress " + goal.progress() + "%." : text, "/work/goals?goal=" + goalId, me.membershipId());
    }
    return activity(goalId, 50).stream().filter(e -> e.id().equals(id.toString())).findFirst().orElseThrow();
  }
}
