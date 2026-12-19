package com.companybrain.work;

import com.companybrain.access.PermissionEvaluator;
import com.companybrain.automation.ActionHandler;
import com.companybrain.shared.CurrentUser;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** The workflow builder's "create_task" action. It makes the task as the person whose action fired the rule, and only if they could do it by hand. */
@Component
class WorkActions implements ActionHandler {
  private final Tasks tasks;
  private final ProjectAccess access;

  WorkActions(@org.springframework.context.annotation.Lazy Tasks tasks, ProjectAccess access) {
    this.tasks = tasks;
    this.access = access;
  }

  @Override
  public String type() {
    return "create_task";
  }

  @Override
  public String run(Map<String, Object> config, Map<String, Object> payload) {
    var me = CurrentUser.get();
    if (me.isEmpty()) return "Refused: no signed-in person caused this, so no task was made";
    UUID project;
    try {
      project = UUID.fromString(String.valueOf(config.get("projectId")));
    } catch (IllegalArgumentException e) {
      return "Refused: choose a project";
    }
    var level = access.of(project, me.get().membershipId());
    if (level.isEmpty() || level.get().archived() || PermissionEvaluator.rank(level.get().relation()) < PermissionEvaluator.rank(ProjectAccess.EDITOR)) {
      return "Refused: you can't add tasks to that project";
    }
    String title = String.valueOf(config.getOrDefault("title", "Follow up"));
    for (var e : payload.entrySet()) title = title.replace("{{" + e.getKey() + "}}", String.valueOf(e.getValue()));
    title = title.strip();
    if (title.isEmpty() || title.length() > 300) return "Refused: the task title is empty or too long";
    LocalDate due = config.get("dueInDays") instanceof Number n ? LocalDate.now().plusDays(n.intValue()) : null;
    var made = tasks.create(project, title, null, "Made by a workflow.", null, null, null, due, java.util.List.of("workflow"), null);
    return "Created " + made.key();
  }
}
