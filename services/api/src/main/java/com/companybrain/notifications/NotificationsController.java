package com.companybrain.notifications;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The signed-in member's own notifications and delivery choices. Nobody can read anyone else's. */
@RestController
@RequestMapping("/api/v1")
class NotificationsController {
  private final Notifications notifications;

  NotificationsController(Notifications notifications) {
    this.notifications = notifications;
  }

  record PreferenceUpdate(@NotNull Boolean inApp, @NotNull Boolean email) {}

  @GetMapping("/notifications")
  Notifications.Inbox inbox(@RequestParam(defaultValue = "50") int limit) {
    return notifications.inbox(limit);
  }

  @PostMapping("/notifications/{id}/read")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void markRead(@PathVariable UUID id) {
    notifications.markRead(id);
  }

  @PostMapping("/notifications/read-all")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void markAllRead() {
    notifications.markAllRead();
  }

  @GetMapping("/notification-preferences")
  List<Notifications.Preference> preferences() {
    return notifications.preferences();
  }

  @PutMapping("/notification-preferences/{type}")
  Notifications.Preference setPreference(@PathVariable String type, @Valid @RequestBody PreferenceUpdate body) {
    return notifications.setPreference(type, body.inApp(), body.email());
  }
}
