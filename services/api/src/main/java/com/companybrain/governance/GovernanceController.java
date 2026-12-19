package com.companybrain.governance;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/governance")
class GovernanceController {
  private final DataPolicies policies;
  private final Retention retention;
  private final Exports exports;
  private final Erasure erasure;

  GovernanceController(DataPolicies policies, Retention retention, Exports exports, Erasure erasure) {
    this.policies = policies;
    this.retention = retention;
    this.exports = exports;
    this.erasure = erasure;
  }

  @GetMapping("/policy")
  DataPolicies.Policy policy() {
    return policies.get();
  }

  @PutMapping("/policy")
  DataPolicies.Policy save(@RequestBody DataPolicies.PolicyChange body) {
    return policies.put(body);
  }

  @PostMapping("/retention/run")
  Map<String, Integer> run() {
    return retention.applyNow();
  }

  /** A zip, written to a temporary file that is deleted as soon as it has been sent. */
  @GetMapping("/export/workspace")
  ResponseEntity<InputStreamResource> workspace() throws IOException {
    Path file = exports.workspace();
    var body = new InputStreamResource(Files.newInputStream(file, StandardOpenOption.DELETE_ON_CLOSE));
    return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/zip")).contentLength(Files.size(file))
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"workspace-export.zip\"").body(body);
  }

  @GetMapping("/export/me")
  Map<String, Object> mine() {
    return exports.mine();
  }

  @PostMapping("/members/{id}/erase")
  Map<String, Integer> erase(@PathVariable UUID id) {
    return erasure.erase(id);
  }
}
