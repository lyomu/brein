package com.companybrain.insights;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Custom and scheduled reports (ADR 0034). */
@RestController
@RequestMapping("/api/v1/insights/reports")
class ReportsController {
  private final Reports reports;

  ReportsController(Reports reports) {
    this.reports = reports;
  }

  record ReportDefinitionRequest(@NotBlank String name, @NotBlank String dataset, @NotBlank String groupBy, @Nullable String measure, @Nullable LocalDate fromDate, @Nullable LocalDate toDate, @Nullable Boolean shared) {}

  record ReportScheduleRequest(@Nullable String frequency) {}

  @GetMapping("/catalogue")
  List<Reports.DatasetInfo> catalogue() {
    return reports.catalogue();
  }

  @GetMapping
  List<Reports.Report> list() {
    return reports.reports();
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  Reports.Report create(@Valid @RequestBody ReportDefinitionRequest r) {
    return reports.create(r.name(), r.dataset(), r.groupBy(), r.measure(), r.fromDate(), r.toDate(), Boolean.TRUE.equals(r.shared()));
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    reports.delete(id);
  }

  @GetMapping("/{id}/run")
  Reports.Result run(@PathVariable UUID id) {
    return reports.run(id);
  }

  @GetMapping(value = "/{id}/export", produces = {"text/csv", "application/json"})
  ResponseEntity<String> export(@PathVariable UUID id) {
    return ResponseEntity.ok().contentType(MediaType.parseMediaType("text/csv; charset=utf-8")).header("Content-Disposition", "attachment; filename=\"report.csv\"").body(reports.csv(id));
  }

  @PutMapping("/{id}/schedule")
  Reports.Report schedule(@PathVariable UUID id, @RequestBody ReportScheduleRequest r) {
    return reports.schedule(id, r.frequency());
  }
}
