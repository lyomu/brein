# 0019. Calendar: calendars, events, invitations, availability and rooms

**Status:** Accepted · 2026-12-18 (decided while the owner was away; to be reviewed together)

## Decision
- **A new `calendar` module** with its own tables. Tasks and milestones are not copied into it: the browser overlays a person's task due dates (already available from My tasks) on the grid, so there is one source of truth and no sync to keep right.
- **Calendars have a kind.**
  - *Personal*: one per member, created on first use. Only its owner sees its events.
  - *Team* and *department*: created by someone with `org.manage`. Every member can see them. Team members, or department members, can add events.
  - *Organisation* ("Company"): created on first use. Every member sees it; only `org.manage` can add events.
- **Events** have a title, place, description, start and end, an "all day" flag and optional recurrence. An event is on exactly one calendar. People are invited to it as **attendees** with a response (pending, accepted, tentative, declined). An invited person sees the event even though it lives on someone else's calendar, and can answer it. The organiser is added as accepted.
- **Recurrence is deliberately small:** daily, weekly, monthly or yearly, every N, until a date or forever. One occurrence can be removed (an "exclusion"). Editing applies to the whole series. The full iCalendar rule set (every second Tuesday, "last Friday") is not built; it comes with Google and Outlook sync (p2-09), which needs it anyway.
- **Times are stored in UTC and recur at the same UTC time.** Across a daylight-saving change a repeating event can shift by an hour for people whose region changes clocks. Accepted for this slice; the fix belongs with the full rule set. All-day events cover whole UTC dates.
- **Availability shows busy blocks, never titles.** Anyone can ask when colleagues are busy (to schedule a meeting); the answer lists time ranges only. Declined events don't count as busy. "Find a time" returns the first slots in working hours where everyone asked is free.
- **Rooms** are bookable resources with a capacity. Booking is part of an event; the same room cannot be booked for overlapping times, recurring events included, and the API says which booking is in the way.
- **Invitation notifications** go through the existing notification types (in-app, email by default for invitations).
- **Not built here:** Google and Outlook sync (p2-09), leave calendars, AI time-blocking, per-occurrence edits, external guests.

## Consequences
- Recurring events are expanded in the API for the requested date range, capped at 500 occurrences per request.
- Overlap checks (availability, rooms) expand series in code, so they stay simple but are linear in the number of events in range. Fine at this scale.
