package com.companybrain.apps;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import com.companybrain.shared.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Custom apps: trackers and calculators (ADR 0034). */
@RestController
@RequestMapping("/api/v1/apps")
class AppsController {
  private final CustomApps apps;

  AppsController(CustomApps apps) {
    this.apps = apps;
  }

  record AppCreateRequest(@NotBlank String name, @NotBlank String kind, Map<String, Object> spec) {}

  record AppUpdateRequest(@Nullable String name, @Nullable Map<String, Object> spec) {}

  record AppSharingRequest(@NotBlank String visibility, @Nullable List<CustomApps.ShareInput> shares) {}

  record AppRowRequest(Map<String, Object> data) {}

  record AppCalcRequest(@Nullable Map<String, Object> inputs) {}

  record AppGenerateRequest(@NotBlank String kind, @NotBlank String prompt) {}

  @GetMapping
  List<CustomApps.AppSummary> list() {
    return apps.list();
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  CustomApps.AppDetail create(@Valid @RequestBody AppCreateRequest r) {
    return apps.create(r.name(), r.kind(), r.spec());
  }

  @PostMapping("/generate")
  CustomApps.AppDraft generate(@Valid @RequestBody AppGenerateRequest r) {
    return apps.generate(r.kind(), r.prompt());
  }

  @GetMapping("/{id}")
  CustomApps.AppDetail get(@PathVariable UUID id) {
    return apps.get(id);
  }

  @PutMapping("/{id}")
  CustomApps.AppDetail update(@PathVariable UUID id, @RequestBody AppUpdateRequest r) {
    return apps.update(id, r.name(), r.spec());
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    apps.delete(id);
  }

  @GetMapping("/{id}/versions")
  List<CustomApps.AppVersion> versions(@PathVariable UUID id) {
    return apps.versions(id);
  }

  @PostMapping("/{id}/versions/{version}/restore")
  CustomApps.AppDetail restore(@PathVariable UUID id, @PathVariable int version) {
    return apps.restore(id, version);
  }

  @PutMapping("/{id}/sharing")
  CustomApps.AppDetail sharing(@PathVariable UUID id, @Valid @RequestBody AppSharingRequest r) {
    return apps.setSharing(id, r.visibility(), r.shares());
  }

  @GetMapping("/{id}/rows")
  List<CustomApps.AppRow> rows(@PathVariable UUID id) {
    return apps.rows(id);
  }

  @PostMapping("/{id}/rows")
  @ResponseStatus(HttpStatus.CREATED)
  CustomApps.AppRow addRow(@PathVariable UUID id, @RequestBody AppRowRequest r) {
    return apps.addRow(id, r.data());
  }

  @PutMapping("/{id}/rows/{rowId}")
  CustomApps.AppRow updateRow(@PathVariable UUID id, @PathVariable UUID rowId, @RequestBody AppRowRequest r) {
    return apps.updateRow(id, rowId, r.data());
  }

  @DeleteMapping("/{id}/rows/{rowId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteRow(@PathVariable UUID id, @PathVariable UUID rowId) {
    apps.deleteRow(id, rowId);
  }

  @PostMapping("/{id}/calculate")
  CustomApps.CalcResult calculate(@PathVariable UUID id, @RequestBody AppCalcRequest r) {
    return apps.calculate(id, r.inputs());
  }
}
