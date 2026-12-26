package com.companybrain.work;

import com.companybrain.shared.TenantContext;
import java.util.UUID;
import com.companybrain.shared.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;

/** Records a task joining or leaving a sprint, so a burndown can rebuild the sprint's scope on any day. */
final class SprintLog {
  private SprintLog() {}

  static void moved(JdbcClient jdbc, UUID taskId, @Nullable UUID from, @Nullable UUID to) {
    if (from != null && from.equals(to)) return;
    if (from != null) insert(jdbc, from, taskId, false);
    if (to != null) insert(jdbc, to, taskId, true);
  }

  /** Every unfinished task still in the sprint leaves it (the sprint is being completed). */
  static void leaveUnfinished(JdbcClient jdbc, UUID sprintId) {
    jdbc.sql("""
            insert into sprint_changes (id, tenant_id, sprint_id, task_id, added)
            select gen_random_uuid(), tenant_id, sprint_id, id, false from tasks
            where sprint_id = ? and status_kind not in ('completed', 'canceled')""").param(sprintId).update();
  }

  /** The sprint the task is in now, if any. */
  static @Nullable UUID current(JdbcClient jdbc, UUID taskId) {
    var rows = jdbc.sql("select sprint_id from tasks where id = ?").param(taskId).query((rs, n) -> rs.getObject(1, UUID.class)).list();
    return rows.isEmpty() ? null : rows.get(0);
  }

  private static void insert(JdbcClient jdbc, UUID sprintId, UUID taskId, boolean added) {
    jdbc.sql("insert into sprint_changes (id, tenant_id, sprint_id, task_id, added) values (?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), sprintId, taskId, added).update();
  }
}
