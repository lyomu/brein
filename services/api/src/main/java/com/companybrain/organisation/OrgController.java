package com.companybrain.organisation;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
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
@RequestMapping("/api/v1")
class OrgController {
  private final OrgStructure org;
  private final Profiles profiles;

  OrgController(OrgStructure org, Profiles profiles) {
    this.org = org;
    this.profiles = profiles;
  }

  record CreateLocation(@NotBlank @Size(max = 120) String name, @Nullable String timezone) {}

  /** Sets a member's job title, department, manager and location. Send every field; null clears it. */
  @PutMapping("/members/{membershipId}/profile")
  Profiles.Profile updateProfile(@PathVariable UUID membershipId, @RequestBody Profiles.Profile body) {
    return profiles.update(membershipId, body);
  }

  @GetMapping("/locations")
  List<Profiles.Location> locations() {
    return profiles.locations();
  }

  @PostMapping("/locations")
  @ResponseStatus(HttpStatus.CREATED)
  Profiles.Location createLocation(@Valid @RequestBody CreateLocation body) {
    return profiles.createLocation(body.name(), body.timezone());
  }

  @PutMapping("/locations/{id}")
  Profiles.Location updateLocation(@PathVariable UUID id, @Valid @RequestBody CreateLocation body) {
    return profiles.updateLocation(id, body.name(), body.timezone());
  }

  @DeleteMapping("/locations/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteLocation(@PathVariable UUID id) {
    profiles.deleteLocation(id);
  }

  record CreateDepartment(@NotBlank @Size(max = 120) String name, @Nullable UUID parentId) {}

  record CreateTeam(@NotBlank @Size(max = 120) String name, @NotNull UUID departmentId) {}

  record AddTeamMember(@NotNull UUID membershipId) {}

  @GetMapping("/departments")
  List<OrgStructure.Department> departments() {
    return org.departments();
  }

  @PostMapping("/departments")
  @ResponseStatus(HttpStatus.CREATED)
  OrgStructure.Department createDepartment(@Valid @RequestBody CreateDepartment body) {
    return org.createDepartment(body.name(), body.parentId());
  }

  @GetMapping("/teams")
  List<OrgStructure.Team> teams() {
    return org.teams();
  }

  @PostMapping("/teams")
  @ResponseStatus(HttpStatus.CREATED)
  OrgStructure.Team createTeam(@Valid @RequestBody CreateTeam body) {
    return org.createTeam(body.name(), body.departmentId());
  }

  @PostMapping("/teams/{teamId}/members")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void addTeamMember(@PathVariable UUID teamId, @Valid @RequestBody AddTeamMember body) {
    org.addTeamMember(teamId, body.membershipId());
  }

  // ---- Organisations, department and team edits, and their pages (ADR 0045) ----

  record OrganisationName(@NotBlank @Size(max = 120) String name) {}

  /** Renames, moves or re-heads a department. Send every field; a null parent makes it top-level, a null head clears it. */
  record UpdateDepartment(@NotBlank @Size(max = 120) String name, @Nullable UUID parentId, @Nullable UUID organisationId, @Nullable UUID headId) {}

  record UpdateTeam(@NotBlank @Size(max = 120) String name, @NotNull UUID departmentId, @Nullable UUID leadId) {}

  @GetMapping("/organisations")
  List<OrgStructure.Organisation> organisations() {
    return org.organisations();
  }

  @PostMapping("/organisations")
  @ResponseStatus(HttpStatus.CREATED)
  OrgStructure.Organisation createOrganisation(@Valid @RequestBody OrganisationName body) {
    return org.createOrganisation(body.name());
  }

  @PutMapping("/organisations/{id}")
  OrgStructure.Organisation renameOrganisation(@PathVariable UUID id, @Valid @RequestBody OrganisationName body) {
    return org.renameOrganisation(id, body.name());
  }

  @DeleteMapping("/organisations/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteOrganisation(@PathVariable UUID id) {
    org.deleteOrganisation(id);
  }

  @GetMapping("/departments/{id}")
  OrgStructure.DepartmentDetail department(@PathVariable UUID id) {
    return org.department(id);
  }

  @PutMapping("/departments/{id}")
  OrgStructure.Department updateDepartment(@PathVariable UUID id, @Valid @RequestBody UpdateDepartment body) {
    return org.updateDepartment(id, body.name(), body.parentId(), body.organisationId(), body.headId());
  }

  @DeleteMapping("/departments/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteDepartment(@PathVariable UUID id) {
    org.deleteDepartment(id);
  }

  @GetMapping("/teams/{id}")
  OrgStructure.TeamDetail team(@PathVariable UUID id) {
    return org.team(id);
  }

  @PutMapping("/teams/{id}")
  OrgStructure.Team updateTeam(@PathVariable UUID id, @Valid @RequestBody UpdateTeam body) {
    return org.updateTeam(id, body.name(), body.departmentId(), body.leadId());
  }

  @DeleteMapping("/teams/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteTeam(@PathVariable UUID id) {
    org.deleteTeam(id);
  }

  @DeleteMapping("/teams/{teamId}/members/{membershipId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeTeamMember(@PathVariable UUID teamId, @PathVariable UUID membershipId) {
    org.removeTeamMember(teamId, membershipId);
  }
}
