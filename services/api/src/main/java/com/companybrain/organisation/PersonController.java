package com.companybrain.organisation;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** People: the directory, profiles, job changes and history, skills, the org chart and "who knows about X" (ADR 0045). */
@RestController
@RequestMapping("/api/v1")
class PersonController {
  private final People people;
  private final PeopleFinder finder;

  PersonController(People people, PeopleFinder finder) {
    this.people = people;
    this.finder = finder;
  }

  record SkillsUpdate(@NotNull @Size(max = 50) List<People.SkillLevel> skills) {}

  record PeopleQuestion(@NotBlank @Size(max = 500) String question) {}

  /** The directory. q matches names, email addresses, job titles and skills. employmentType applies only with people.records. */
  @GetMapping("/people")
  List<People.PersonCard> directory(@RequestParam(required = false) @Nullable String q, @RequestParam(required = false) @Nullable UUID organisationId,
      @RequestParam(required = false) @Nullable UUID departmentId, @RequestParam(required = false) @Nullable UUID teamId,
      @RequestParam(required = false) @Nullable UUID locationId, @RequestParam(required = false) @Nullable UUID skillId,
      @RequestParam(required = false) @Nullable String employmentType) {
    return people.directory(new People.DirectoryQuery(q, organisationId, departmentId, teamId, locationId, skillId, employmentType));
  }

  /** What People can do in this deployment. */
  @GetMapping("/people/features")
  PeopleFinder.PeopleFeatures features() {
    return finder.features();
  }

  /** Up to five people who can probably help with a question. Off unless switched on (decision d-06): 404 while off. */
  @PostMapping("/people/ask")
  PeopleFinder.PeopleAnswer ask(@Valid @RequestBody PeopleQuestion body) {
    return finder.ask(body.question());
  }

  @GetMapping("/people/{membershipId}")
  People.PersonProfile profile(@PathVariable UUID membershipId) {
    return people.profile(membershipId);
  }

  /** Self-service details. A null field stays as it is; an empty string clears it. */
  @PatchMapping("/people/{membershipId}")
  People.PersonProfile updateDetails(@PathVariable UUID membershipId, @RequestBody People.PersonDetails body) {
    return people.updateDetails(membershipId, body);
  }

  /** Changes someone's job, effective from a date. Send every field; null clears it. */
  @PutMapping("/people/{membershipId}/job")
  People.PersonProfile changeJob(@PathVariable UUID membershipId, @RequestBody People.JobChange body) {
    return people.changeJob(membershipId, body);
  }

  @GetMapping("/people/{membershipId}/history")
  List<People.JobSnapshot> history(@PathVariable UUID membershipId) {
    return people.history(membershipId);
  }

  @GetMapping("/people/{membershipId}/skills")
  List<People.PersonSkill> skills(@PathVariable UUID membershipId) {
    return people.skills(membershipId);
  }

  @PutMapping("/people/{membershipId}/skills")
  List<People.PersonSkill> setSkills(@PathVariable UUID membershipId, @Valid @RequestBody SkillsUpdate body) {
    return people.setSkills(membershipId, body.skills());
  }

  @GetMapping("/people/{membershipId}/work")
  People.PersonWorkSummary work(@PathVariable UUID membershipId) {
    return people.workOf(membershipId);
  }

  @GetMapping("/skills")
  List<People.SkillOption> skillOptions(@RequestParam(required = false) @Nullable String q) {
    return people.skillOptions(q);
  }

  /** Everyone in the org chart, flat. With asOf, as they were on that date according to their job history. */
  @GetMapping("/org/chart")
  List<People.OrgChartNode> chart(@RequestParam(required = false) @Nullable LocalDate asOf,
      @RequestParam(required = false) @Nullable UUID organisationId) {
    return people.chart(asOf, organisationId);
  }
}
