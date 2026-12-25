package com.companybrain.calendar;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/calendar")
class CalendarController {
  private final Calendars calendars;
  private final Events events;
  private final Availability availability;
  private final Rooms rooms;

  CalendarController(Calendars calendars, Events events, Availability availability, Rooms rooms) {
    this.rooms = rooms;
    this.calendars = calendars;
    this.events = events;
    this.availability = availability;
  }

  record CreateCalendar(
      @NotNull @Schema(allowableValues = {"team", "department"}) String kind,
      @Nullable UUID teamId,
      @Nullable UUID departmentId,
      @Nullable String name) {}

  record Respond(@NotBlank @Schema(allowableValues = {"accepted", "tentative", "declined"}) String response) {}

  record CreateRoom(@NotBlank String name, @Nullable Integer capacity) {}

  record UpdateRoom(@Nullable String name, @Nullable Integer capacity, @Nullable Boolean clearCapacity, @Nullable Boolean active) {}

  record Skip(@NotNull Instant occursAt) {}

  record BusyRequest(@NotNull List<UUID> membershipIds, @NotNull Instant from, @NotNull Instant to, @Nullable UUID ignoreEventId) {}

  record SuggestRequest(
      @NotNull List<UUID> membershipIds,
      int durationMinutes,
      @NotNull Instant from,
      @NotNull Instant to,
      int dayStartHour,
      int dayEndHour,
      int offsetMinutes) {}

  @GetMapping("/calendars")
  List<Calendars.CalendarInfo> list() {
    return calendars.list();
  }

  @PostMapping("/calendars")
  @ResponseStatus(HttpStatus.CREATED)
  Calendars.CalendarInfo create(@Valid @RequestBody CreateCalendar req) {
    return calendars.create(req.kind(), req.teamId(), req.departmentId(), req.name());
  }

  @GetMapping("/events")
  List<Events.CalendarEvent> between(@RequestParam Instant from, @RequestParam Instant to) {
    return events.between(from, to);
  }

  @PostMapping("/events")
  @ResponseStatus(HttpStatus.CREATED)
  Events.EventDetail createEvent(@RequestBody Events.EventInput req) {
    return events.create(req);
  }

  @GetMapping("/events/{id}")
  Events.EventDetail event(@PathVariable UUID id) {
    return events.get(id);
  }

  /** For a repeating event, scope says what changes: this occurrence, this and following, or all (the default). */
  @PatchMapping("/events/{id}")
  Events.EventDetail update(@PathVariable UUID id, @RequestBody Events.EventInput req,
      @RequestParam(required = false) @Schema(allowableValues = {"this", "following", "all"}) @Nullable String scope,
      @RequestParam(required = false) @Nullable Instant occursAt) {
    return events.update(id, req, scope, occursAt);
  }

  @DeleteMapping("/events/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id,
      @RequestParam(required = false) @Schema(allowableValues = {"this", "following", "all"}) @Nullable String scope,
      @RequestParam(required = false) @Nullable Instant occursAt) {
    events.delete(id, scope, occursAt);
  }

  record MyEventReminders(boolean off) {}

  /** Switches the event's reminders off (or back on) for the caller only. */
  @PutMapping("/events/{id}/reminders")
  Events.EventDetail myReminders(@PathVariable UUID id, @RequestBody MyEventReminders req) {
    return events.setMyReminders(id, req.off());
  }

  @PostMapping("/events/{id}/skip")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void skip(@PathVariable UUID id, @Valid @RequestBody Skip req) {
    events.skip(id, req.occursAt());
  }

  @PutMapping("/events/{id}/response")
  Events.EventDetail respond(@PathVariable UUID id, @Valid @RequestBody Respond req) {
    return events.respond(id, req.response());
  }

  /** When people are busy (time ranges only, never titles). */
  @PostMapping("/availability")
  List<Availability.PersonBusy> busy(@Valid @RequestBody BusyRequest req) {
    return availability.busy(req.membershipIds(), req.from(), req.to(), req.ignoreEventId());
  }

  /** The first times everyone is free for the whole duration, inside working hours on weekdays. */
  @PostMapping("/suggestions")
  List<Availability.Block> suggest(@Valid @RequestBody SuggestRequest req) {
    return availability.suggest(req.membershipIds(), req.durationMinutes(), req.from(), req.to(), req.dayStartHour(), req.dayEndHour(), req.offsetMinutes());
  }

  @GetMapping("/rooms")
  List<Rooms.Room> rooms() {
    return rooms.list();
  }

  @PostMapping("/rooms")
  @ResponseStatus(HttpStatus.CREATED)
  Rooms.Room createRoom(@Valid @RequestBody CreateRoom req) {
    return rooms.create(req.name(), req.capacity());
  }

  @PatchMapping("/rooms/{id}")
  Rooms.Room updateRoom(@PathVariable UUID id, @RequestBody UpdateRoom req) {
    return rooms.update(id, req.name(), req.capacity(), Boolean.TRUE.equals(req.clearCapacity()), req.active());
  }

  /** Who has which room, and when (titles stay private). */
  @GetMapping("/bookings")
  List<Rooms.Booking> bookings(@RequestParam Instant from, @RequestParam Instant to) {
    return rooms.bookings(from, to);
  }
}
