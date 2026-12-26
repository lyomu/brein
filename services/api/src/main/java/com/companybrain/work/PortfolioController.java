package com.companybrain.work;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Portfolios, project templates, risks and status reports (ADR 0036). */
@RestController
@RequestMapping("/api/v1/work")
class PortfolioController {
  private final Portfolios portfolios;
  private final ProjectHealth health;

  PortfolioController(Portfolios portfolios, ProjectHealth health) {
    this.portfolios = portfolios;
    this.health = health;
  }

  record CreatePortfolio(@NotBlank String name, @Nullable String description, @Nullable UUID ownerId, @Nullable List<UUID> projectIds,
      @Nullable UUID parentId, @Nullable List<UUID> goalIds) {}

  record UpdatePortfolio(@Nullable String name, @Nullable String description, @Nullable UUID ownerId, @Nullable UUID parentId,
      @Nullable Boolean clearParent, @Nullable List<UUID> goalIds) {}

  record AddPortfolioProject(UUID projectId) {}

  record SaveTemplate(@NotBlank String name, @Nullable String description) {}

  record UpdateTemplate(@Nullable String name, @Nullable String description, @Nullable Portfolios.TemplateSpec spec) {}

  record FromTemplate(@NotBlank String key, @NotBlank String name, @Nullable LocalDate startDate) {}

  record CreateRisk(@NotBlank String title, @Nullable String description, int likelihood, int impact, @Nullable String mitigation,
      @Nullable UUID ownerId) {}

  record UpdateRisk(@Nullable String title, @Nullable String description, @Nullable Integer likelihood, @Nullable Integer impact,
      @Nullable @Schema(allowableValues = {"open", "mitigating", "closed"}) String status, @Nullable String mitigation, @Nullable UUID ownerId) {}

  record CreateReport(@NotBlank @Schema(allowableValues = {"on_track", "at_risk", "off_track"}) String health, @NotBlank String summary) {}

  @GetMapping("/portfolios")
  List<Portfolios.PortfolioSummary> portfolios() {
    return portfolios.list();
  }

  @PostMapping("/portfolios")
  @ResponseStatus(HttpStatus.CREATED)
  Portfolios.PortfolioDetail createPortfolio(@Valid @RequestBody CreatePortfolio req) {
    return portfolios.create(req.name(), req.description(), req.ownerId(), req.projectIds() == null ? List.of() : req.projectIds(), req.parentId(),
        req.goalIds() == null ? List.of() : req.goalIds());
  }

  @GetMapping("/portfolios/{id}")
  Portfolios.PortfolioDetail portfolio(@PathVariable UUID id) {
    return portfolios.get(id);
  }

  @PatchMapping("/portfolios/{id}")
  Portfolios.PortfolioDetail updatePortfolio(@PathVariable UUID id, @RequestBody UpdatePortfolio req) {
    return portfolios.update(id, req.name(), req.description(), req.ownerId(), req.parentId(), Boolean.TRUE.equals(req.clearParent()), req.goalIds());
  }

  @DeleteMapping("/portfolios/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deletePortfolio(@PathVariable UUID id) {
    portfolios.delete(id);
  }

  @PostMapping("/portfolios/{id}/projects")
  Portfolios.PortfolioDetail addPortfolioProject(@PathVariable UUID id, @RequestBody AddPortfolioProject req) {
    return portfolios.addProject(id, req.projectId());
  }

  @DeleteMapping("/portfolios/{id}/projects/{projectId}")
  Portfolios.PortfolioDetail removePortfolioProject(@PathVariable UUID id, @PathVariable UUID projectId) {
    return portfolios.removeProject(id, projectId);
  }

  @GetMapping("/project-templates")
  List<Portfolios.TemplateSummary> templates() {
    return portfolios.templates();
  }

  @PostMapping("/projects/{projectId}/save-as-template")
  @ResponseStatus(HttpStatus.CREATED)
  Portfolios.TemplateSummary saveTemplate(@PathVariable UUID projectId, @Valid @RequestBody SaveTemplate req) {
    return portfolios.saveTemplate(projectId, req.name(), req.description());
  }

  @GetMapping("/project-templates/{id}")
  Portfolios.TemplateDetail template(@PathVariable UUID id) {
    return portfolios.template(id);
  }

  @PatchMapping("/project-templates/{id}")
  Portfolios.TemplateDetail updateTemplate(@PathVariable UUID id, @RequestBody UpdateTemplate req) {
    return portfolios.updateTemplate(id, req.name(), req.description(), req.spec());
  }

  @DeleteMapping("/project-templates/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteTemplate(@PathVariable UUID id) {
    portfolios.deleteTemplate(id);
  }

  @PostMapping("/project-templates/{id}/projects")
  @ResponseStatus(HttpStatus.CREATED)
  Projects.WorkProject fromTemplate(@PathVariable UUID id, @Valid @RequestBody FromTemplate req) {
    return portfolios.instantiate(id, req.key(), req.name(), req.startDate());
  }

  @GetMapping("/projects/{projectId}/risks")
  List<ProjectHealth.Risk> risks(@PathVariable UUID projectId) {
    return health.risks(projectId);
  }

  @PostMapping("/projects/{projectId}/risks")
  @ResponseStatus(HttpStatus.CREATED)
  ProjectHealth.Risk addRisk(@PathVariable UUID projectId, @Valid @RequestBody CreateRisk req) {
    return health.addRisk(projectId, req.title(), req.description(), req.likelihood(), req.impact(), req.mitigation(), req.ownerId());
  }

  @PatchMapping("/risks/{id}")
  ProjectHealth.Risk updateRisk(@PathVariable UUID id, @RequestBody UpdateRisk req) {
    return health.updateRisk(id, req.title(), req.description(), req.likelihood(), req.impact(), req.status(), req.mitigation(), req.ownerId());
  }

  @GetMapping("/risks/{id}/history")
  List<ProjectHealth.RiskEvent> riskHistory(@PathVariable UUID id) {
    return health.history(id);
  }

  @DeleteMapping("/risks/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteRisk(@PathVariable UUID id) {
    health.deleteRisk(id);
  }

  @GetMapping("/projects/{projectId}/status-reports")
  List<ProjectHealth.StatusReport> reports(@PathVariable UUID projectId) {
    return health.reports(projectId);
  }

  @PostMapping("/projects/{projectId}/status-reports")
  @ResponseStatus(HttpStatus.CREATED)
  ProjectHealth.StatusReport report(@PathVariable UUID projectId, @Valid @RequestBody CreateReport req) {
    return health.report(projectId, req.health(), req.summary());
  }
}
