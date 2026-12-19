package com.companybrain.insights;

import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/insights/briefings")
class BriefingsController {
  private final Briefings briefings;

  BriefingsController(Briefings briefings) {
    this.briefings = briefings;
  }

  record CreateBriefing(@Nullable String period) {}

  @PostMapping
  Briefings.BriefingView create(@RequestBody CreateBriefing body) {
    return briefings.create(body.period() == null ? "weekly" : body.period());
  }

  @GetMapping
  List<Briefings.BriefingView> mine() {
    return briefings.mine();
  }

  @GetMapping("/{id}")
  Briefings.BriefingView get(@PathVariable UUID id) {
    return briefings.get(id);
  }
}
