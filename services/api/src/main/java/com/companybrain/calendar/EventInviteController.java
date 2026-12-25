package com.companybrain.calendar;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The page a guest from outside the workspace opens from their invitation email. A deliberate public
 * endpoint: the link's token is the only key, the workspace comes from the host name, answers are
 * rate limited, and only the title, time, place and organiser are shown.
 */
@RestController
@RequestMapping("/api/v1/public/events")
class EventInviteController {
  private final EventGuests guests;

  EventInviteController(EventGuests guests) {
    this.guests = guests;
  }

  record GuestAnswer(@NotBlank @Schema(allowableValues = {"accepted", "tentative", "declined"}) String response) {}

  @GetMapping("/{token}")
  EventGuests.PublicEvent view(@PathVariable String token) {
    return guests.view(token);
  }

  @PostMapping("/{token}")
  EventGuests.PublicEvent answer(@PathVariable String token, @Valid @RequestBody GuestAnswer req) {
    return guests.respond(token, req.response());
  }
}
