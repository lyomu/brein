package com.companybrain.platform;

import com.companybrain.tenancy.FeatureFlags;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Platform console: operate workspaces. Platform admins only (the security rules for /api/v1/platform apply). */
@RestController
@RequestMapping("/api/v1/platform")
class PlatformOpsController {
  private final PlatformOps ops;

  PlatformOpsController(PlatformOps ops) {
    this.ops = ops;
  }

  record FlagsBody(Map<String, Boolean> flags) {}

  record DeleteBody(String confirm) {}

  @GetMapping("/operations")
  List<PlatformOps.Row> overview() {
    return ops.overview();
  }

  @GetMapping("/features")
  List<FeatureFlags.Flag> features() {
    return ops.flagList();
  }

  @GetMapping("/licence")
  com.companybrain.tenancy.Licence.LicenceStatus licence() {
    return ops.licence();
  }

  @GetMapping("/health")
  PlatformOps.Health health() {
    return ops.health();
  }

  @PutMapping("/tenants/{id}/plan")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void plan(@PathVariable UUID id, @RequestBody PlatformOps.PlanChange body) {
    ops.setPlan(id, body);
  }

  @PutMapping("/tenants/{id}/features")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void features(@PathVariable UUID id, @RequestBody FlagsBody body) {
    ops.setFlags(id, body.flags() == null ? Map.of() : body.flags());
  }

  @PostMapping("/tenants/{id}/deletion")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void requestDeletion(@PathVariable UUID id) {
    ops.requestDeletion(id);
  }

  @org.springframework.web.bind.annotation.DeleteMapping("/tenants/{id}/deletion")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void cancelDeletion(@PathVariable UUID id) {
    ops.cancelDeletion(id);
  }

  @PostMapping("/tenants/{id}/delete")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id, @RequestBody DeleteBody body) {
    ops.deleteNow(id, body.confirm());
  }
}
