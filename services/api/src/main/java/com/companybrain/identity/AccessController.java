package com.companybrain.identity;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.UUID;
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

@RestController
@RequestMapping("/api/v1/access")
class AccessController {
  private final CustomRoles roles;
  private final AccessRequests requests;

  AccessController(CustomRoles roles, AccessRequests requests) {
    this.roles = roles;
    this.requests = requests;
  }

  record RoleBody(@NotBlank String name, String description, @NotNull List<String> permissions) {}

  /** @param permissions the AI abilities the built-in role should hold; any others are refused */
  record AiAbilitiesBody(@NotNull List<String> permissions) {}

  record TemporaryBody(@NotNull UUID membershipId, @NotBlank String roleKey, int days) {}

  record RequestBody2(@NotBlank String roleKey, int days, @NotBlank String reason) {}

  record DecisionBody(boolean approve, String note) {}

  @GetMapping("/roles")
  List<CustomRoles.RoleView> list() {
    return roles.list();
  }

  @PostMapping("/roles")
  @ResponseStatus(HttpStatus.CREATED)
  CustomRoles.RoleView create(@Valid @RequestBody RoleBody b) {
    return roles.create(b.name(), b.description(), b.permissions());
  }

  @PutMapping("/roles/{key}")
  CustomRoles.RoleView update(@PathVariable String key, @Valid @RequestBody RoleBody b) {
    return roles.update(key, b.name(), b.description(), b.permissions());
  }

  /** A built-in role's AI abilities, the only part of it that can change (AC-1). */
  @PutMapping("/roles/{key}/ai")
  CustomRoles.RoleView updateAi(@PathVariable String key, @Valid @RequestBody AiAbilitiesBody b) {
    return roles.updateAiAbilities(key, b.permissions());
  }

  @DeleteMapping("/roles/{key}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable String key, @org.springframework.web.bind.annotation.RequestParam(required = false) @com.companybrain.shared.Nullable String moveTo) {
    roles.delete(key, moveTo);
  }

  @GetMapping("/temporary")
  List<CustomRoles.TemporaryGrant> temporary() {
    return roles.temporary();
  }

  @PostMapping("/temporary")
  @ResponseStatus(HttpStatus.CREATED)
  CustomRoles.TemporaryGrant grant(@Valid @RequestBody TemporaryBody b) {
    return roles.grantTemporary(b.membershipId(), b.roleKey(), b.days());
  }

  @DeleteMapping("/temporary/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void revoke(@PathVariable UUID id) {
    roles.revokeTemporary(id);
  }

  @GetMapping("/requests")
  List<AccessRequests.RequestView> requests() {
    return requests.list();
  }

  @PostMapping("/requests")
  @ResponseStatus(HttpStatus.CREATED)
  AccessRequests.RequestView request(@Valid @RequestBody RequestBody2 b) {
    return requests.create(b.roleKey(), b.days(), b.reason());
  }

  @PostMapping("/requests/{id}/decision")
  AccessRequests.RequestView decide(@PathVariable UUID id, @RequestBody DecisionBody b) {
    return requests.decide(id, b.approve(), b.note());
  }

  @PostMapping("/requests/{id}/cancel")
  AccessRequests.RequestView cancel(@PathVariable UUID id) {
    return requests.cancel(id);
  }
}
