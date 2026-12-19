package com.companybrain.insights;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/insights")
class InsightsController {
  private final Insights insights;

  InsightsController(Insights insights) {
    this.insights = insights;
  }

  @GetMapping("/overview")
  Insights.Overview overview() {
    return insights.overview();
  }
}
