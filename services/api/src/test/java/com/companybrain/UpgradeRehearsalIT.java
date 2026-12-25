package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Map;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;

/**
 * Upgrade rehearsal (release gate "data integrity and migrations", p6-04). Builds a database at an
 * OLD schema version (V19), puts realistic rows in it, then applies every later migration, the way an
 * upgrade of a live install would. Migrating an empty database proves little: the risky parts of a
 * migration are the backfills and the constraints added over rows that already exist.
 */
class UpgradeRehearsalIT extends IntegrationTest {
  private static final String OLD_VERSION = "15";

  private Flyway flyway(String url, String user, String password, String target) {
    var config = Flyway.configure().dataSource(url, user, password).locations("classpath:db/migration")
        .placeholders(Map.of("app_role", "cb_app", "platform_role", "cb_platform", "signup_open", "false"));
    if (target != null) config.target(target);
    return config.load();
  }

  @Test
  void aPopulatedOldDatabaseUpgradesToTheCurrentSchemaWithItsDataIntact() throws SQLException {
    String url;
    String user;
    try (Connection admin = ownerConnection()) {
      url = admin.getMetaData().getURL().replace("/companybrain", "/upgrade_check");
      user = admin.getMetaData().getUserName();
      try (var s = admin.createStatement()) {
        s.execute("drop database if exists upgrade_check");
        s.execute("create database upgrade_check");
      }
    }
    String password = "cb_owner_test_password";

    // 1. An install that last upgraded at V15, before workflows, calendar and everything after
    var old = flyway(url, user, password, OLD_VERSION).migrate();
    assertThat(old.migrationsExecuted).isEqualTo(15);

    UUID tenant = UUID.randomUUID(), owner = UUID.randomUUID(), member = UUID.randomUUID(), org = UUID.randomUUID();
    UUID project = UUID.randomUUID(), done = UUID.randomUUID(), parent = UUID.randomUUID();
    try (Connection c = DriverManager.getConnection(url, user, password); var s = c.createStatement()) {
      s.execute("insert into tenants (id, slug, name) values ('" + tenant + "', 'old-install', 'Old Install')");
      s.execute("insert into users (id, email, name, password_hash) values ('" + owner + "', 'amara@old.example.com', 'Amara Okafor', 'x')");
      s.execute("insert into memberships (id, tenant_id, user_id) values ('" + member + "', '" + tenant + "', '" + owner + "')");
      s.execute("insert into organisations (id, tenant_id, name, is_default) values ('" + org + "', '" + tenant + "', 'Old Install', true)");
      s.execute("insert into projects (id, tenant_id, organisation_id, key, name, owner_id, created_by) values ('" + project + "', '" + tenant
          + "', '" + org + "', 'OLD', 'Old project', '" + member + "', '" + member + "')");
      String[] statuses = {"backlog", "todo", "in_progress", "in_review", "done", "cancelled"};
      for (int i = 0; i < statuses.length; i++) {
        UUID id = statuses[i].equals("done") ? done : statuses[i].equals("todo") ? parent : UUID.randomUUID();
        s.execute("insert into tasks (id, tenant_id, project_id, number, title, status, created_by) values ('" + id + "', '" + tenant + "', '"
            + project + "', " + (i + 1) + ", 'Task " + statuses[i] + "', '" + statuses[i] + "', '" + member + "')");
      }
      s.execute("insert into tasks (id, tenant_id, project_id, parent_id, number, title, status, created_by) values ('" + UUID.randomUUID() + "', '"
          + tenant + "', '" + project + "', '" + parent + "', 7, 'A subtask', 'todo', '" + member + "')");
      s.execute("insert into wiki_pages (id, tenant_id, title, content_text, created_by) values ('" + UUID.randomUUID() + "', '" + tenant
          + "', 'Handbook', 'How we work', '" + member + "')");
    }

    // 2. The upgrade: every migration after V15
    var upgraded = flyway(url, user, password, null).migrate();
    assertThat(upgraded.migrationsExecuted).as("migrations applied by the upgrade").isGreaterThanOrEqualTo(23);
    assertThat(upgraded.success).isTrue();

    // 3. Nothing lost, old rows made sense of by the new columns, constraints all valid
    try (Connection c = DriverManager.getConnection(url, user, password); var s = c.createStatement()) {
      assertThat(count(s, "select count(*) from tasks where tenant_id = '" + tenant + "'")).isEqualTo(7);
      assertThat(count(s, "select count(*) from wiki_pages where tenant_id = '" + tenant + "'")).isEqualTo(1);
      assertThat(count(s, "select count(*) from projects where tenant_id = '" + tenant + "' and workflow_id is not null"))
          .as("every old project is given a workflow").isEqualTo(1);
      assertThat(count(s, "select count(*) from tasks where id = '" + done + "' and status_kind = 'completed'"))
          .as("an old 'done' task reads as completed").isEqualTo(1);
      assertThat(count(s, "select count(*) from tasks where tenant_id = '" + tenant + "' and status_kind is null")).isZero();
      assertThat(count(s, "select count(*) from pg_constraint where not convalidated")).isZero();
    }
  }

  private static int count(java.sql.Statement s, String sql) throws SQLException {
    try (var rs = s.executeQuery(sql)) {
      rs.next();
      return rs.getInt(1);
    }
  }
}
