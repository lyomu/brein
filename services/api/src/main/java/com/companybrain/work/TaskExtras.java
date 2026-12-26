package com.companybrain.work;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Checklists, custom fields, repeating tasks and bulk changes (ADR 0022). All follow the project's
 * access: viewers read, editors change, owners define custom fields.
 */
@Service
@Transactional
public class TaskExtras {
  private final JdbcClient jdbc;
  private final ProjectAccess access;
  private final Tasks tasks;

  TaskExtras(JdbcClient jdbc, ProjectAccess access, Tasks tasks) {
    this.jdbc = jdbc;
    this.access = access;
    this.tasks = tasks;
  }

  public record ChecklistItem(UUID id, String text, boolean done) {}

  public record Field(UUID id, String name, @Schema(allowableValues = {"text", "number", "date", "select"}) String type, List<String> options) {}

  public record FieldValue(UUID fieldId, String name, String type, @Nullable String value) {}

  public record Repeat(@Schema(allowableValues = {"none", "daily", "weekly", "monthly"}) String freq, int interval) {}

  public record BulkResult(int changed, int skipped) {}

  private UUID projectOf(UUID taskId) {
    return jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
  }

  private UUID editable(UUID taskId) {
    UUID p = projectOf(taskId);
    access.require(p, CurrentUser.require().membershipId(), ProjectAccess.EDITOR, false);
    return p;
  }

  // ---- Checklists --------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<ChecklistItem> checklist(UUID taskId) {
    access.require(projectOf(taskId), CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("select id, text, done from task_checklist_items where task_id = ? order by position, text").param(taskId)
        .query((rs, n) -> new ChecklistItem(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3))).list();
  }

  public List<ChecklistItem> addItem(UUID taskId, String text) {
    editable(taskId);
    String t = text == null ? "" : text.strip();
    if (t.isEmpty() || t.length() > 300) throw ApiException.badRequest("bad_text", "Write the item in under 300 characters.");
    double pos = jdbc.sql("select coalesce(max(position), 0) + 1 from task_checklist_items where task_id = ?").param(taskId).query(Double.class).single();
    jdbc.sql("insert into task_checklist_items (id, tenant_id, task_id, text, position) values (?, ?, ?, ?, ?)")
        .params(UUID.randomUUID(), TenantContext.require(), taskId, t, pos).update();
    return checklist(taskId);
  }

  public List<ChecklistItem> setItem(UUID itemId, @Nullable Boolean done, @Nullable String text) {
    UUID task = jdbc.sql("select task_id from task_checklist_items where id = ?").param(itemId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That item doesn't exist."));
    editable(task);
    if (done != null) jdbc.sql("update task_checklist_items set done = ? where id = ?").params(done, itemId).update();
    if (text != null && !text.isBlank() && text.strip().length() <= 300) jdbc.sql("update task_checklist_items set text = ? where id = ?").params(text.strip(), itemId).update();
    return checklist(task);
  }

  public List<ChecklistItem> deleteItem(UUID itemId) {
    UUID task = jdbc.sql("select task_id from task_checklist_items where id = ?").param(itemId).query(UUID.class).optional()
        .orElseThrow(() -> ApiException.notFound("That item doesn't exist."));
    editable(task);
    jdbc.sql("delete from task_checklist_items where id = ?").param(itemId).update();
    return checklist(task);
  }

  // ---- Custom fields -----------------------------------------------------------------------

  @Transactional(readOnly = true)
  public List<Field> fields(UUID projectId) {
    access.require(projectId, CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("select id, name, field_type, options from custom_fields where project_id = ? order by position, name").param(projectId)
        .query((rs, n) -> new Field(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), List.of((String[]) rs.getArray(4).getArray()))).list();
  }

  public List<Field> addField(UUID projectId, String name, String type, @Nullable List<String> options) {
    access.require(projectId, CurrentUser.require().membershipId(), ProjectAccess.OWNER, false);
    String n = name == null ? "" : name.strip();
    if (n.isEmpty() || n.length() > 60) throw ApiException.badRequest("bad_name", "Name the field in under 60 characters.");
    if (!List.of("text", "number", "date", "select").contains(type)) throw ApiException.badRequest("bad_type", "A field is text, number, date or select.");
    var opts = options == null ? List.<String>of() : options.stream().map(String::strip).filter(s -> !s.isEmpty()).distinct().limit(30).toList();
    if ("select".equals(type) && opts.isEmpty()) throw ApiException.badRequest("no_options", "A select field needs options.");
    try {
      double pos = jdbc.sql("select coalesce(max(position), 0) + 1 from custom_fields where project_id = ?").param(projectId).query(Double.class).single();
      jdbc.sql("insert into custom_fields (id, tenant_id, project_id, name, field_type, options, position) values (?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), projectId, n, type, opts.toArray(new String[0]), pos).update();
    } catch (org.springframework.dao.DuplicateKeyException e) {
      throw ApiException.conflict("field_exists", "This project already has a field with that name.");
    }
    return fields(projectId);
  }

  @Transactional(readOnly = true)
  public List<FieldValue> values(UUID taskId) {
    UUID p = projectOf(taskId);
    access.require(p, CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("""
            select f.id, f.name, f.field_type, v.value from custom_fields f
            left join task_field_values v on v.field_id = f.id and v.task_id = ? where f.project_id = ? order by f.position, f.name""")
        .params(taskId, p).query((rs, n) -> new FieldValue(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4))).list();
  }

  /** Sets a field's value (an empty value clears it). Numbers, dates and select options are checked. */
  public List<FieldValue> setValue(UUID taskId, UUID fieldId, @Nullable String value) {
    UUID p = editable(taskId);
    var f = jdbc.sql("select field_type, options from custom_fields where id = ? and project_id = ?").params(fieldId, p)
        .query((rs, n) -> new Object[] {rs.getString(1), List.of((String[]) rs.getArray(2).getArray())}).optional()
        .orElseThrow(() -> ApiException.notFound("That field doesn't exist in this project."));
    String v = value == null ? "" : value.strip();
    if (v.isEmpty()) {
      jdbc.sql("delete from task_field_values where task_id = ? and field_id = ?").params(taskId, fieldId).update();
      return values(taskId);
    }
    try {
      switch ((String) f[0]) {
        case "number" -> Double.parseDouble(v);
        case "date" -> LocalDate.parse(v);
        case "select" -> {
          if (!((List<?>) f[1]).contains(v)) throw ApiException.badRequest("bad_option", "Choose one of the listed options.");
        }
        default -> { }
      }
    } catch (NumberFormatException | java.time.format.DateTimeParseException e) {
      throw ApiException.badRequest("bad_value", "That isn't a valid " + f[0] + ".");
    }
    if (v.length() > 500) throw ApiException.badRequest("bad_value", "Keep it under 500 characters.");
    jdbc.sql("insert into task_field_values (tenant_id, task_id, field_id, value) values (?, ?, ?, ?) on conflict (task_id, field_id) do update set value = excluded.value")
        .params(TenantContext.require(), taskId, fieldId, v).update();
    return values(taskId);
  }

  // ---- Repeating ---------------------------------------------------------------------------

  @Transactional(readOnly = true)
  public Repeat repeat(UUID taskId) {
    access.require(projectOf(taskId), CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
    return jdbc.sql("select recur_freq, recur_interval from tasks where id = ?").param(taskId).query((rs, n) -> new Repeat(rs.getString(1), rs.getInt(2))).single();
  }

  public Repeat setRepeat(UUID taskId, String freq, int interval) {
    editable(taskId);
    if (!List.of("none", "daily", "weekly", "monthly").contains(freq)) throw ApiException.badRequest("bad_freq", "Repeat daily, weekly or monthly, or not at all.");
    if (interval < 1 || interval > 365) throw ApiException.badRequest("bad_interval", "Repeat every 1 to 365 days, weeks or months.");
    jdbc.sql("update tasks set recur_freq = ?, recur_interval = ? where id = ?").params(freq, interval, taskId).update();
    return repeat(taskId);
  }

  // ---- Bulk --------------------------------------------------------------------------------

  /** Changes many tasks the same way; tasks the person can't edit are skipped and counted, never changed. */
  public BulkResult bulk(List<UUID> taskIds, @Nullable String status, @Nullable UUID assigneeId, @Nullable Integer priority, @Nullable String addLabel,
      @Nullable UUID sprintId, boolean delete) {
    var me = CurrentUser.require();
    if (taskIds == null || taskIds.isEmpty() || taskIds.size() > 200) throw ApiException.badRequest("bad_selection", "Choose 1 to 200 tasks.");
    int changed = 0;
    int skipped = 0;
    for (UUID id : new HashSet<>(taskIds)) {
      var project = jdbc.sql("select project_id from tasks where id = ?").param(id).query(UUID.class).optional();
      if (project.isEmpty() || access.of(project.get(), me.membershipId()).isEmpty()
          || !canEditLevel(access.of(project.get(), me.membershipId()).get().relation()) || access.of(project.get(), me.membershipId()).get().archived()) {
        skipped++;
        continue;
      }
      if (delete) {
        tasks.delete(id);
      } else {
        var labels = addLabel == null ? null : new ArrayList<>(tasks.get(id).labels());
        if (labels != null && !labels.contains(addLabel)) labels.add(addLabel);
        tasks.update(id, new Tasks.Patch(null, null, status, priority, assigneeId, false, null, false, labels, null, false));
        if (sprintId != null) {
          UUID was = SprintLog.current(jdbc, id);
          int moved = jdbc.sql("update tasks set sprint_id = ? where id = ? and project_id = (select project_id from sprints where id = ?)").params(sprintId, id, sprintId).update();
          if (moved > 0) SprintLog.moved(jdbc, id, was, sprintId);
        }
      }
      changed++;
    }
    return new BulkResult(changed, skipped);
  }

  private static boolean canEditLevel(String relation) {
    return ProjectAccess.EDITOR.equals(relation) || ProjectAccess.OWNER.equals(relation);
  }

  /** The next copy of a repeating task, made when one is finished. Called by {@link Tasks}. */
  void spawnNext(UUID taskId) {
    record T(UUID project, UUID parent, String title, String description, int priority, String type, UUID assignee, LocalDate due, LocalDate start,
        Integer estimate, String freq, int interval, String kind, UUID createdBy) {}
    var t = jdbc.sql("""
            select project_id, parent_id, title, description, priority, assignee_type, assignee_id, due_date, start_date, estimate_minutes,
                   recur_freq, recur_interval, kind, created_by from tasks where id = ?""").param(taskId)
        .query((rs, n) -> new T(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getInt(5), rs.getString(6),
            rs.getObject(7, UUID.class), rs.getObject(8, LocalDate.class), rs.getObject(9, LocalDate.class), rs.getObject(10, Integer.class),
            rs.getString(11), rs.getInt(12), rs.getString(13), rs.getObject(14, UUID.class))).single();
    if ("none".equals(t.freq())) return;
    java.util.function.UnaryOperator<LocalDate> next = d -> switch (t.freq()) {
      case "daily" -> d.plusDays(t.interval());
      case "weekly" -> d.plusWeeks(t.interval());
      default -> d.plusMonths(t.interval());
    };
    LocalDate due = next.apply(t.due() == null ? LocalDate.now() : t.due());
    String state = jdbc.sql("select ws.key from projects p join workflow_statuses ws on ws.workflow_id = p.workflow_id where p.id = ? order by (ws.kind = 'unstarted') desc, ws.position limit 1")
        .param(t.project()).query(String.class).optional().orElse("todo");
    String kind = jdbc.sql("select ws.kind from projects p join workflow_statuses ws on ws.workflow_id = p.workflow_id and ws.key = ? where p.id = ?")
        .params(state, t.project()).query(String.class).optional().orElse("unstarted");
    int number = jdbc.sql("update projects set next_number = next_number + 1, updated_at = now() where id = ? returning next_number - 1").param(t.project()).query(Integer.class).single();
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into tasks (id, tenant_id, project_id, parent_id, number, title, description, status, priority, assignee_type, assignee_id,
                               due_date, start_date, estimate_minutes, position, created_by, status_kind, recur_freq, recur_interval, kind)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), t.project(), t.parent(), number, t.title(), t.description(), state, t.priority(), t.type(), t.assignee(), due,
            t.start() == null ? null : next.apply(t.start()), t.estimate(), (double) System.currentTimeMillis(), t.createdBy(), kind, t.freq(), t.interval(), t.kind()).update();
    jdbc.sql("update tasks set recur_freq = 'none' where id = ?").param(taskId).update();
    jdbc.sql("insert into task_checklist_items (id, tenant_id, task_id, text, position) select gen_random_uuid(), tenant_id, ?, text, position from task_checklist_items where task_id = ?")
        .params(id, taskId).update();
  }

  /** Used by tests and callers that only need to know a task's repeat setting. */
  static Map<String, Object> describe(Repeat r) {
    return Map.of("freq", r.freq(), "interval", r.interval());
  }
}
