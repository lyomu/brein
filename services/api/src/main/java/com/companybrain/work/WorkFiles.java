package com.companybrain.work;

import com.companybrain.files.FileSubjects;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Files on a task, including pictures pasted into its description or comments: the task's project decides who may see and add them. */
@Component
class WorkFiles implements FileSubjects {
  private final JdbcClient jdbc;
  private final ProjectAccess access;

  WorkFiles(JdbcClient jdbc, ProjectAccess access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  @Override
  public Set<String> types() {
    return Set.of("task");
  }

  @Override
  public void requireView(String type, UUID id) {
    access.require(project(id), CurrentUser.require().membershipId(), ProjectAccess.VIEWER, true);
  }

  @Override
  public void requireEdit(String type, UUID id) {
    access.require(project(id), CurrentUser.require().membershipId(), ProjectAccess.EDITOR, false);
  }

  private UUID project(UUID taskId) {
    var me = CurrentUser.require().membershipId();
    return jdbc.sql("select project_id from tasks where id = ?").param(taskId).query(UUID.class).optional()
        .filter(p -> access.of(p, me).isPresent())
        .orElseThrow(() -> ApiException.notFound("That task doesn't exist."));
  }
}
