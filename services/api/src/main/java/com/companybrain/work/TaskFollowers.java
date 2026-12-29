package com.companybrain.work;

import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Who hears about a task, and mentions in its description and comments. A mention is written
 * {@code <@membershipId>}, the same as in chat. Nobody is told about, or made to follow, a task in a
 * project they can't open.
 */
@Service
@Transactional
public class TaskFollowers {
  static final Pattern MENTION = Pattern.compile("<@([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})>");
  private static final int MAX_MENTIONS = 50;

  public record WorkFollower(UUID membershipId, String name) {}

  public record WorkFollowers(List<WorkFollower> people, boolean following) {}

  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final Notifications notifications;

  TaskFollowers(JdbcClient jdbc, ProjectAccess access, Notifications notifications) {
    this.jdbc = jdbc;
    this.access = access;
    this.notifications = notifications;
  }

  @Transactional(readOnly = true)
  public WorkFollowers list(UUID taskId) {
    var me = CurrentUser.require().membershipId();
    access.require(projectOf(taskId), me, ProjectAccess.VIEWER, true);
    var people = jdbc.sql("""
            select f.membership_id, u.name from task_followers f join memberships m on m.id = f.membership_id join users u on u.id = m.user_id
            where f.task_id = ? and m.status = 'active' order by f.created_at, u.name""")
        .param(taskId).query((rs, n) -> new WorkFollower(rs.getObject(1, UUID.class), rs.getString(2))).list();
    return new WorkFollowers(people, people.stream().anyMatch(p -> p.membershipId().equals(me)));
  }

  /** Follows or stops following. Anyone who can open the task may, even in an archived project. */
  public WorkFollowers follow(UUID taskId, boolean on) {
    var me = CurrentUser.require().membershipId();
    access.require(projectOf(taskId), me, ProjectAccess.VIEWER, true);
    if (on) add(taskId, me);
    else jdbc.sql("delete from task_followers where task_id = ? and membership_id = ?").params(taskId, me).update();
    return list(taskId);
  }

  /** Adds a follower if they can open the task's project. */
  void add(UUID taskId, UUID membershipId) {
    if (access.of(projectOf(taskId), membershipId).isEmpty()) return;
    jdbc.sql("insert into task_followers (tenant_id, task_id, membership_id) values (?, ?, ?) on conflict do nothing")
        .params(TenantContext.require(), taskId, membershipId).update();
  }

  /** The people mentioned in a text, in order, without repeats. */
  static List<UUID> mentions(@Nullable String text) {
    var out = new LinkedHashSet<UUID>();
    var m = MENTION.matcher(text == null ? "" : text);
    while (m.find() && out.size() < MAX_MENTIONS) out.add(UUID.fromString(m.group(1)));
    return List.copyOf(out);
  }

  /**
   * Tells the people mentioned in {@code after} who were not already mentioned in {@code before}, and
   * makes them follow. Returns who was told.
   */
  Set<UUID> mentioned(UUID taskId, UUID projectId, String key, String title, @Nullable String before, String after, String where) {
    return mentioned(taskId, projectId, key, title, before, after, where, Set.of());
  }

  /** As above, leaving out {@code skip}: people told about this text another way. */
  Set<UUID> mentioned(UUID taskId, UUID projectId, String key, String title, @Nullable String before, String after, String where,
      Set<UUID> skip) {
    var me = CurrentUser.require();
    var fresh = new LinkedHashSet<>(mentions(after));
    fresh.removeAll(mentions(before));
    fresh.removeAll(skip);
    fresh.remove(me.membershipId());
    fresh.removeIf(id -> !activeMember(id) || access.of(projectId, id).isEmpty());
    if (fresh.isEmpty()) return Set.of();
    fresh.forEach(id -> add(taskId, id));
    notifications.notify(fresh, NotificationType.TASK_MENTIONED, me.name() + " mentioned you " + where + " " + key + " " + title,
        snippet(after), Tasks.link(key), me.membershipId());
    return fresh;
  }

  /** Tells the task's followers, except the person acting and anyone in {@code except}. */
  void tell(UUID taskId, UUID projectId, NotificationType type, String title, @Nullable String body, String key, Collection<UUID> except) {
    var me = CurrentUser.require().membershipId();
    var recipients = new ArrayList<UUID>(jdbc.sql("select membership_id from task_followers where task_id = ?").param(taskId).query(UUID.class).list());
    recipients.removeIf(r -> r.equals(me) || except.contains(r) || access.of(projectId, r).isEmpty());
    if (!recipients.isEmpty()) notifications.notify(recipients, type, title, body, Tasks.link(key), me);
  }

  /** Text for a notification: mentions read as @name, at most 140 characters. */
  String snippet(String text) {
    var m = MENTION.matcher(text);
    var out = new StringBuilder();
    while (m.find()) {
      String name = jdbc.sql("select u.name from memberships ms join users u on u.id = ms.user_id where ms.id = ?").param(UUID.fromString(m.group(1)))
          .query(String.class).optional().orElse("someone");
      m.appendReplacement(out, java.util.regex.Matcher.quoteReplacement("@" + name));
    }
    m.appendTail(out);
    String plain = out.toString().replaceAll("!\\[[^\\]]*\\]\\([^)]*\\)", "[picture]").replaceAll("[*_`#>]+", "").replaceAll("\\s+", " ").strip();
    return plain.length() > 140 ? plain.substring(0, 140) + "…" : plain;
  }

  private boolean activeMember(UUID membershipId) {
    return jdbc.sql("select count(*) from memberships where id = ? and status = 'active' and kind = 'member'").param(membershipId)
        .query(Integer.class).single() > 0;
  }

  private UUID projectOf(UUID taskId) {
    return jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
  }
}
