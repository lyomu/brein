package com.companybrain.identity;

import jakarta.validation.constraints.NotNull;
import java.util.List;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The signed-in person's own choices in this company (B3-7). */
@RestController
@RequestMapping("/api/v1/preferences")
class PreferencesController {
  private final MemberPreferences preferences;

  PreferencesController(MemberPreferences preferences) {
    this.preferences = preferences;
  }

  record NavigationBody(@NotNull List<String> order, @NotNull List<String> hidden) {}

  @GetMapping("/navigation")
  MemberPreferences.Navigation navigation() {
    return preferences.navigation();
  }

  @PutMapping("/navigation")
  MemberPreferences.Navigation saveNavigation(@jakarta.validation.Valid @RequestBody NavigationBody body) {
    return preferences.saveNavigation(new MemberPreferences.Navigation(body.order(), body.hidden()));
  }

  @DeleteMapping("/navigation")
  MemberPreferences.Navigation resetNavigation() {
    return preferences.resetNavigation();
  }
}
