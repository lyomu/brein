package com.companybrain.insights;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.work.WorkInsights;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/insights")
class InsightsController {
  private static final Set<String> TYPES = Set.of("task", "story", "bug", "epic");
  private static final Set<String> CATEGORIES = Set.of("hr", "it", "leave", "procurement", "other");

  private final Insights insights;
  private final Dashboards dashboards;
  private final WorkInsights work;

  InsightsController(Insights insights, Dashboards dashboards, WorkInsights work) {
    this.insights = insights;
    this.dashboards = dashboards;
    this.work = work;
  }

  @GetMapping("/overview")
  Insights.Overview overview() {
    return insights.overview();
  }

  /** Which dashboard tabs the viewer can open. */
  @GetMapping("/access")
  Dashboards.DashboardAccess access() {
    return dashboards.access();
  }

  @GetMapping("/work")
  WorkInsights.WorkDashboard work(@RequestParam(required = false) @Nullable LocalDate from, @RequestParam(required = false) @Nullable LocalDate to,
      @RequestParam(required = false) @Nullable UUID projectId, @RequestParam(required = false) @Nullable UUID teamId,
      @RequestParam(required = false) @Nullable UUID personId,
      @RequestParam(required = false) @Nullable @Schema(allowableValues = {"task", "story", "bug", "epic"}) String type,
      @RequestParam(required = false) @Nullable Integer priority) {
    var r = Dashboards.range(from, to);
    if (type != null && !TYPES.contains(type)) throw ApiException.badRequest("bad_type", "A task is a task, story, bug or epic.");
    if (priority != null && (priority < 0 || priority > 4)) throw ApiException.badRequest("bad_priority", "Priority is 0 to 4.");
    return work.dashboard(new WorkInsights.WorkScope(r.from(), r.to(), projectId, teamId, personId, type, priority));
  }

  @GetMapping("/sprints")
  List<WorkInsights.SprintChoice> sprints(@RequestParam(required = false) @Nullable UUID projectId) {
    return work.sprints(projectId);
  }

  @GetMapping("/sprints/{id}/burndown")
  WorkInsights.SprintBurndown burndown(@PathVariable UUID id) {
    return work.burndown(id);
  }

  @GetMapping("/requests")
  Dashboards.RequestDashboard requests(@RequestParam(required = false) @Nullable LocalDate from, @RequestParam(required = false) @Nullable LocalDate to,
      @RequestParam(required = false) @Nullable @Schema(allowableValues = {"hr", "it", "leave", "procurement", "other"}) String category,
      @RequestParam(required = false) @Nullable UUID teamId, @RequestParam(required = false) @Nullable UUID personId) {
    if (category != null && !CATEGORIES.contains(category)) throw ApiException.badRequest("bad_category", "Choose a request category.");
    return dashboards.requests(Dashboards.range(from, to), category, teamId, personId);
  }

  @GetMapping("/goals")
  Dashboards.GoalDashboard goals(@RequestParam(required = false) @Nullable LocalDate from, @RequestParam(required = false) @Nullable LocalDate to,
      @RequestParam(required = false) @Nullable UUID teamId, @RequestParam(required = false) @Nullable UUID personId) {
    return dashboards.goals(Dashboards.range(from, to), teamId, personId);
  }

  @GetMapping("/people")
  Dashboards.PeopleDashboard people(@RequestParam(required = false) @Nullable LocalDate from, @RequestParam(required = false) @Nullable LocalDate to,
      @RequestParam(required = false) @Nullable UUID teamId) {
    return dashboards.people(Dashboards.range(from, to), teamId);
  }

  @GetMapping("/money")
  Dashboards.MoneyDashboard money(@RequestParam(required = false) @Nullable LocalDate from, @RequestParam(required = false) @Nullable LocalDate to,
      @RequestParam(required = false) @Nullable String category) {
    return dashboards.money(Dashboards.range(from, to), category);
  }
}
