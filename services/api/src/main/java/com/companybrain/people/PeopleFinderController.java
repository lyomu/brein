package com.companybrain.people;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** "Who knows about X?" in the directory (ADR 0045). */
@RestController
@RequestMapping("/api/v1/people")
class PeopleFinderController {
  private final PeopleFinder finder;

  PeopleFinderController(PeopleFinder finder) {
    this.finder = finder;
  }

  record PeopleQuestion(@NotBlank @Size(max = 500) String question) {}

  /** What People can do in this deployment. */
  @GetMapping("/features")
  PeopleFinder.PeopleFeatures features() {
    return finder.features();
  }

  /** Up to five people who can probably help with a question. Off unless switched on (decision d-06): 404 while off. */
  @PostMapping("/ask")
  PeopleFinder.PeopleAnswer ask(@Valid @RequestBody PeopleQuestion body) {
    return finder.ask(body.question());
  }
}
