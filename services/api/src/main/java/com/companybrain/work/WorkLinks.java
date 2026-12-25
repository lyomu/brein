package com.companybrain.work;

import com.companybrain.access.AccessExplainer;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Project and task links, for the permission check (ADR 0041 decision 34). A task is open to whoever can open its project. */
@Component
class WorkLinks implements AccessExplainer {
  private static final Pattern PROJECT = Pattern.compile("^/work/projects/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(/.*)?$");
  private static final Pattern TASK = Pattern.compile("^/work/tasks/([A-Za-z][A-Za-z0-9]*)-(\\d{1,9})/?$");
  private final JdbcClient jdbc;
  private final ProjectAccess access;

  WorkLinks(JdbcClient jdbc, ProjectAccess access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  @Override
  public Optional<Explanation> explain(String path, UUID membershipId) {
    var p = PROJECT.matcher(path);
    if (p.matches()) return Optional.of(of("project", UUID.fromString(p.group(1)), membershipId));
    var t = TASK.matcher(path);
    if (!t.matches()) return Optional.empty();
    var project = jdbc.sql("select t.project_id from tasks t join projects p on p.id = t.project_id where p.key = ? and t.number = ?")
        .params(t.group(1).toUpperCase(Locale.ROOT), Integer.parseInt(t.group(2))).query(UUID.class).optional();
    if (project.isEmpty()) return Optional.of(new Explanation("task", false, null, "There's no task at that link."));
    return Optional.of(of("task", project.get(), membershipId));
  }

  private Explanation of(String type, UUID projectId, UUID membershipId) {
    var e = access.explain(projectId, membershipId);
    String rule = "task".equals(type) && e.level() != null ? "Tasks follow their project. " + e.rule() : e.rule();
    return new Explanation(type, e.allowed(), e.level(), rule);
  }
}
