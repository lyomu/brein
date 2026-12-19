package com.companybrain.wiki;

import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/wiki")
class WikiMaintenanceController {
  private final WikiMaintenance maintenance;

  WikiMaintenanceController(WikiMaintenance maintenance) {
    this.maintenance = maintenance;
  }

  record ReviewRequest(@Nullable Integer everyDays) {}

  @GetMapping("/maintenance/stale")
  List<WikiMaintenance.StalePage> stale(@RequestParam(required = false) Integer days) {
    return maintenance.stale(days);
  }

  @GetMapping("/maintenance/duplicates")
  List<WikiMaintenance.DuplicatePair> duplicates(@RequestParam(required = false) Double threshold) {
    return maintenance.duplicates(threshold);
  }

  @PostMapping("/pages/{id}/review")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void review(@PathVariable UUID id, @RequestBody(required = false) ReviewRequest body) {
    maintenance.review(id, body == null ? null : body.everyDays());
  }
}
