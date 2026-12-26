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

## Update (2026-12-25): the calendar rebuilt in the style of Google Calendar and Outlook
The "Not built here" list above is now mostly built. What changed (V61, V62, V63):
- **Time zones.** Each event keeps the zone it was made in, and repeats expand in that zone, so 09:00 stays 09:00 across clock changes. Existing events are in UTC with no new rules, so they behave as before. People can save their own zone on their profile (empty means the browser's zone); the calendar can show a second zone beside the hours.
- **Richer repeats.** Days of the week ("every Mon and Wed"), monthly on the day or on the nth or last weekday ("last Friday"), and an end after N times. The 500-occurrence cap stays.
- **Editing one occurrence.** Changing, moving or deleting a repeating event asks: this event (an override row, or an exclusion for a delete), this and following (the old series ends and a new one starts, carrying attendees and guests), or all events.
- **Reminders.** The organiser sets up to five (minutes before, default 10). A worker runs every minute and notifies attendees who haven't declined, in-app and by email, in their own zone; each reminder is recorded so it is never sent twice. Each attendee can switch reminders off for themselves.
- **Video links.** An https link on an event, shown as Join. There is no video service of our own.
- **Outside guests.** Invited by email address (at most 50). They get an email with an .ics file and a link to answer. Only a hash of the link is stored; it stops working when the event ends; answers are rate limited. The public page shows only title, time, place and organiser, never attendees or the description. Guests don't count in availability. Changes resend the invitation; deletes send a cancellation. Nothing is mailed while the workspace's mail is paused.
- **Leave on the calendar.** Approved leave shows as all-day "Out of office" on the person's own calendar and on their teams' calendars, without the leave type or reason, and counts as busy. The `calendar` module reads it through an `OutOfOffice` interface implemented in `operations`, so it does not depend on that module.
- **Focus time** (in `work`): code proposes blocks for your open tasks in free working hours (by due date, then priority, by estimate); the AI gateway may reorder and explain when allowed (demo data only until d-06). Nothing is created until you accept; accepted blocks are personal events of kind `focus`.
- **Screens.** Day, week (a real time grid with a now line), month and agenda views; a mini-month; drag on empty time to create, drag to move, drag the bottom edge to resize; a quick-create popover and a peek popover; a full editor page with a custom repeat dialog and a scheduling assistant; "My calendar" and "Team calendars" now filter, and the team view can overlay colleagues' busy blocks (times only); keyboard shortcuts.

**Still not built:** searching events, room maps, booking pages for outsiders, managing someone else's calendar.

## Update (2026-12-26): its own look
The rebuilt calendar looked almost exactly like Google Calendar. The screens now follow this product's own design, with nothing taken away: every view, drag, popover, repeat choice, setting and keyboard shortcut works as before, and the API is unchanged.
- **Header:** "New event" sits in the page header like New project or New goal (no round Create button). The range and week number ("14 – 20 Dec 2026 · week 51") sit under the title; the toolbar has one `‹ Today ›` group, then the views.
- **Days:** day headers read "Mon 14" on one line; today has a bar along the top and a "Today" label instead of a filled circle. The now line is the brand colour, with the time in the hours column, instead of a red line and dot. Events are a light tint with ordinary text and a coloured edge; invitations you haven't answered have a dashed edge.
- **How full a day is:** under each day in the day and week views, a bar and "4h of 8h": time booked within working hours (the settings' working day), overlaps counted once, leaving out declined events, out of office and focus time. Above 85% it turns to the warning colour. The month view shows the same as a thin strip, and has week numbers that open the week.
- **Today panel** in the sidebar (not in Team calendars): the next event with how long until it starts and a Join button, free working time left today, and your tasks due today. When today isn't on screen it fetches today's events alone.
- **Agenda** is a schedule: a heading per day, and the free stretches of working time between events (30 minutes or more) as their own rows.
- **Calendars list:** plain checkboxes with a colour swatch beside each name.
- The figures are worked out in the browser from events already loaded (`lib/calendar-load.ts`).
