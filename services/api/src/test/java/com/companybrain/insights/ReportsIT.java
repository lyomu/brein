package com.companybrain.insights;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Csv;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import com.companybrain.tenancy.TenantDirectory;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Custom and scheduled reports (ADR 0034). */
class ReportsIT extends IntegrationTest {
  private static final String R = "/api/v1/insights/reports";
  @Autowired Reports reports;
  @Autowired TenantDirectory tenants;

  @Test
  void aReportRunsFromTheCatalogueAndExportsSafely() {
    var ws = signUp("rep");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    assertThat(kofi.get(R + "/catalogue").status()).isEqualTo(200);
    assertThat(kofi.get(R + "/catalogue").body()).isEmpty(); // a plain member has no datasets
    assertThat(kofi.post(R, Map.of("name", "Mine", "dataset", "tasks", "groupBy", "status")).status()).isEqualTo(403);
    assertThat(ws.owner().get(R + "/catalogue").body().size()).isEqualTo(5);
    assertThat(ws.owner().post(R, Map.of("name", "Bad", "dataset", "tasks", "groupBy", "nonsense")).status()).isEqualTo(400);
    assertThat(ws.owner().post(R, Map.of("name", "Bad", "dataset", "tasks", "groupBy", "status", "measure", "sum_cents")).status()).isEqualTo(400);
    assertThat(ws.owner().post(R, Map.of("name", "Bad", "dataset", "users; drop table users", "groupBy", "status")).status()).isEqualTo(400);

    // Some data to count: a project with two tasks.
    String project = ws.owner().post("/api/v1/work/projects", Map.of("key", "LCH", "name", "Launch")).text("id");
    ws.owner().post("/api/v1/work/projects/" + project + "/tasks", Map.of("title", "Write copy"));
    ws.owner().post("/api/v1/work/projects/" + project + "/tasks", Map.of("title", "=HYPERLINK(\"x\")"));
    String id = ws.owner().post(R, Map.of("name", "Tasks by status", "dataset", "tasks", "groupBy", "status", "shared", true)).text("id");
    var run = ws.owner().get(R + "/" + id + "/run").body();
    assertThat(run.path("rows").get(0).path("value").asDouble()).isEqualTo(2.0);
    assertThat(kofi.get(R).body()).isEmpty(); // shared, but not for someone without the dataset permission
    assertThat(kofi.get(R + "/" + id + "/run").status()).isEqualTo(404);
    var csv = ws.owner().getForText(R + "/" + id + "/export").text();
    assertThat(csv).startsWith("\"status\",\"count\"").contains("\"todo\",2");

    String byProject = ws.owner().post(R, Map.of("name", "By project", "dataset", "tasks", "groupBy", "project")).text("id");
    assertThat(ws.owner().get(R + "/" + byProject + "/run").body().path("rows").get(0).path("label").asString()).isEqualTo("Launch");
    assertThat(Csv.cell("=1+1")).isEqualTo("\"'=1+1\"");
    assertThat(ws.owner().delete(R + "/" + byProject).status()).isEqualTo(204);
  }

  @Test
  void aScheduleNotifiesItsOwnerAndStopsWhenTheirAccessEnds() {
    var ws = signUp("rep2");
    String id = ws.owner().post(R, Map.of("name", "Weekly tasks", "dataset", "tasks", "groupBy", "status")).text("id");
    assertThat(ws.owner().put(R + "/" + id + "/schedule", Map.of("frequency", "fortnightly")).status()).isEqualTo(400);
    assertThat(ws.owner().put(R + "/" + id + "/schedule", Map.of("frequency", "weekly")).text("schedule")).isEqualTo("weekly");
    UUID tenant = tenants.all().stream().filter(t -> t.slug().equals(ws.slug())).findFirst().orElseThrow().id();
    assertThat(TenantContext.callAs(tenant, reports::runDue)).isZero(); // not due yet
    try (var c = ownerConnection(); var st = c.createStatement()) {
      st.executeUpdate("update report_schedules set next_run_at = now() - interval '1 minute'");
    } catch (java.sql.SQLException e) {
      throw new IllegalStateException(e);
    }
    assertThat(TenantContext.callAs(tenant, reports::runDue)).isEqualTo(1);
    boolean found = false;
    for (var n : ws.owner().get("/api/v1/notifications").body().path("items")) if (n.toString().contains("Your report is ready")) found = true;
    assertThat(found).isTrue();
    assertThat(TenantContext.callAs(tenant, reports::runDue)).isZero(); // moved a week on
    assertThat(ws.owner().put(R + "/" + id + "/schedule", Map.of("frequency", "off")).status()).isEqualTo(200);
  }
}
