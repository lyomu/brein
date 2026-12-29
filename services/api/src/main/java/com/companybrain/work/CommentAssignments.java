package com.companybrain.work;

import com.companybrain.events.Outbox;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Task comments given to one person as a small to-do (B1-4). Anyone who can comment on the task
 * can assign, reassign or clear; the person assigned, the comment's author or a project owner can
 * resolve and reopen. Only someone who can open the project can be assigned. Comments on trashed
 * tasks drop out of every list here, because the row rule on tasks hides their task.
 */
@Service
@Transactional
public class CommentAssignments {
  /** An open comment waiting for the signed-in person. */
  public record AssignedComment(UUID id, UUID taskId, String taskKey, String taskTitle, String projectName, String authorName,
      String body, @Nullable String assignedByName, java.time.Instant assignedAt) {}

  private record Row(UUID taskId, UUID projectId, UUID authorId, @Nullable UUID assigneeId, boolean assigned, boolean resolved) {}

  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final Notifications notifications;
  private final TaskFollowers followers;
  private final Outbox outbox;

  CommentAssignments(JdbcClient jdbc, ProjectAccess access, Notifications notifications, TaskFollowers followers, Outbox outbox) {
    this.jdbc = jdbc;
    this.access = access;
    this.notifications = notifications;
    this.followers = followers;
    this.outbox = outbox;
  }

  /** Gives the comment to a person, or clears it with null. A new person starts with it open. */
  public void assign(UUID commentId, @Nullable UUID assigneeId) {
    var me = CurrentUser.require();
    var c = row(commentId);
    access.require(c.projectId(), me.membershipId(), ProjectAccess.COMMENTER, false);
    if (Objects.equals(assigneeId, c.assigneeId())) return;
    if (assigneeId == null) {
      jdbc.sql("update task_comments set assignee_id = null, assigned_by = null, assigned_at = null, resolved_at = null, resolved_by = null where id = ?")
          .param(commentId).update();
    } else {
      requireAssignable(c.projectId(), assigneeId);
      jdbc.sql("""
              update task_comments set assignee_id = ?, assigned_by = ?, assigned_at = now(), resolved_at = null, resolved_by = null
              where id = ?""").params(assigneeId, me.membershipId(), commentId).update();
      tellAssigned(commentId, assigneeId);
    }
    outbox.publish("work.task_changed", Map.of("projectId", c.projectId(), "taskId", c.taskId()));
  }

  /** Resolves or reopens an assigned comment, recording who resolved it and when. */
  public void resolve(UUID commentId, boolean resolved) {
    var me = CurrentUser.require();
    var c = row(commentId);
    String level = access.require(c.projectId(), me.membershipId(), ProjectAccess.COMMENTER, false);
    if (!c.assigned()) throw ApiException.conflict("not_assigned", "Only a comment given to someone can be resolved.");
    boolean allowed = me.membershipId().equals(c.assigneeId()) || me.membershipId().equals(c.authorId()) || ProjectAccess.OWNER.equals(level);
    if (!allowed) throw ApiException.forbidden("Only the person it's given to, its author or the project's owners can resolve a comment.");
    if (resolved == c.resolved()) return;
    if (resolved) {
      jdbc.sql("update task_comments set resolved_at = now(), resolved_by = ? where id = ?").params(me.membershipId(), commentId).update();
    } else {
      jdbc.sql("update task_comments set resolved_at = null, resolved_by = null where id = ?").param(commentId).update();
    }
    outbox.publish("work.task_changed", Map.of("projectId", c.projectId(), "taskId", c.taskId()));
  }

  /** Open comments given to the signed-in person, in projects they can still open, oldest first. */
  @Transactional(readOnly = true)
  public List<AssignedComment> mine(int limit) {
    var me = CurrentUser.require();
    return jdbc.sql(MINE + " order by c.assigned_at, c.id limit :n")
        .params(Map.of("me", me.membershipId(), "member", access.isMember(me.membershipId()), "n", Math.clamp(limit, 1, 200)))
        .query((rs, n) -> new AssignedComment(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
            rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8), rs.getObject(9, OffsetDateTime.class).toInstant()))
        .list();
  }

  @Transactional(readOnly = true)
  public int countMine() {
    var me = CurrentUser.require();
    return jdbc.sql("select count(*) from (" + MINE + ") x")
        .params(Map.of("me", me.membershipId(), "member", access.isMember(me.membershipId()))).query(Integer.class).single();
  }

  private static final String MINE = """
      select c.id, t.id, p.key || '-' || t.number, t.title, p.name, au.name, c.body, bu.name, c.assigned_at
      from task_comments c
      join tasks t on t.id = c.task_id
      join projects p on p.id = t.project_id
      join memberships am on am.id = c.author_id join users au on au.id = am.user_id
      left join memberships bm on bm.id = c.assigned_by left join users bu on bu.id = bm.user_id
      where c.assignee_id = :me and c.resolved_at is null and p.archived_at is null and\s""" + ProjectAccess.visibleTo();

  /** Refuses anyone who isn't an active person who can open the project. */
  void requireAssignable(UUID projectId, UUID membershipId) {
    boolean active = jdbc.sql("select count(*) from memberships where id = ? and status = 'active'").param(membershipId)
        .query(Integer.class).single() > 0;
    if (!active || access.of(projectId, membershipId).isEmpty()) {
      throw ApiException.badRequest("bad_assignee", "Choose someone who can open this project.");
    }
  }

  /** Whether the person a comment is given to can still open it. */
  boolean canOpen(UUID projectId, UUID membershipId) {
    return jdbc.sql("select count(*) from memberships where id = ? and status = 'active'").param(membershipId).query(Integer.class).single() > 0
        && access.of(projectId, membershipId).isPresent();
  }

  /** Tells the person given a comment, unless they gave it to themselves. */
  void tellAssigned(UUID commentId, UUID assigneeId) {
    var me = CurrentUser.require();
    if (assigneeId.equals(me.membershipId())) return;
    var info = jdbc.sql("""
            select p.key || '-' || t.number, t.title, c.body from task_comments c join tasks t on t.id = c.task_id
            join projects p on p.id = t.project_id where c.id = ?""").param(commentId)
        .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)}).single();
    notifications.notify(List.of(assigneeId), NotificationType.TASK_COMMENT_ASSIGNED,
        me.name() + " gave you a comment on " + info[0] + " " + info[1], followers.snippet(info[2]), Tasks.link(info[0]), me.membershipId());
  }

  private Row row(UUID commentId) {
    var me = CurrentUser.require().membershipId();
    return jdbc.sql("""
            select c.task_id, t.project_id, c.author_id, c.assignee_id, c.assigned_at is not null, c.resolved_at is not null
            from task_comments c join tasks t on t.id = c.task_id where c.id = ?""").param(commentId)
        .query((rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
            rs.getObject(4, UUID.class), rs.getBoolean(5), rs.getBoolean(6)))
        .optional().filter(c -> access.of(c.projectId(), me).isPresent())
        .orElseThrow(() -> ApiException.notFound("That comment doesn't exist."));
  }
}
