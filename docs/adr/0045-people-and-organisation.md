# ADR 0045: People and organisation: profiles, job history, skills and structure

Status: Accepted (owner, 2026-12-26). Extends the organisation and people work of p1-09 and p1-15. Leave, reviews, one-to-ones and onboarding stay in Operations (ADR 0023).

## Context

People had a directory of cards, a small profile dialog (job title, department, manager, location), an org chart drawn from manager links and a Teams page. Blueprint §4.1 asks for much more: a profile per person, contact details, skills, employment details, employee documents, a history of job changes, several organisations, heads and leads, and the org as it was in the past. The owner asked for a rebuild in the style of BambooHR (profiles and directory) and Rippling (org chart).

## Decisions

1. **Two levels of visibility.**
   - **Everyone in the workspace** sees the directory part of a profile: name, photo, pronouns, title, organisation, department, team, manager, location, local time, working hours, bio, skills, phone and start date. Everyone also sees history entries that change title, department, team, manager or organisation.
   - **Employee records** are seen only by the person, their managers up the chain and holders of a new permission, `people.records`. These are the employment type, status and employee number, employee documents, history entries that change employment, and the notes on changes.
   - `people.records` goes to owner and admin (migration V69 adds it to existing workspaces) and can be given in custom roles. Guests have no profile and can't read the directory.
2. **Self-service, and who edits jobs.**
   - A person edits their own phone, pronouns, bio, working hours, time zone, photo and skills. Their managers up the chain, members.manage and people.records may also edit these, except the time zone, which only the person sets.
   - Job fields need members.manage or people.records: organisation, department, team, manager and start date. Anyone may still change their own title and location, as before.
   - Employment fields change only with people.records; for anyone else they stay as they were.
   - `PUT /members/{id}/profile` keeps working unchanged for the invite flow, SCIM and Administration → Members.
3. **Job history as full snapshots.**
   - `employment_history` holds one row per change: the whole job from `effective_on`, plus a note and who recorded it.
   - A change may be backdated, but not before the person's latest recorded change (history stays in order) and not into the future.
   - Changing only location or start date writes no history row.
   - V69 recorded one row per existing person, dated when they joined. Joining writes the first row from now on.
4. **The org chart as of a date.** `GET /org/chart?asOf=` takes each person's latest snapshot on or before that date (`distinct on`). It leaves out people who hadn't joined or had left by then. Without a date it reads current profiles. The chart can only be as good as the history: before 26 December 2026 it shows only where people were when they joined.
5. **Structure.**
   - Organisations can be created, renamed and deleted. The primary one can't be deleted, nor can one still holding departments or projects.
   - Departments get a head and teams a lead. Departments can be renamed, moved (no loops) and deleted when nothing uses them: no people, sub-departments, teams or projects.
   - A department under a parent always belongs to its parent's organisation. Moving one to another organisation moves everything inside it and its people.
   - Deleting a team removes its memberships, the project shares made through it and roles scoped to it. A team's lead is always a member of the team.
   - Every change is audited and refreshes search. Department and team results now open their own pages.
6. **Skills** are a shared list per workspace, unique ignoring case, held at levels 1 to 4 (learning, working, strong, expert). A person holds up to 50. Typing a new name creates a skill. The directory, search and the finder all use skills.
7. **Files on a person** use the shared record files (ADR 0040).
   - `person` holds documents: seen by the person, their managers and people.records, and added or removed only with people.records.
   - `person_photo` holds pictures: everyone sees them, and the person, their managers, members.manage and people.records change them. A profile's photo must be a picture stored for that person.
8. **Module boundaries.**
   - Work and Operations answer for profiles through interfaces in organisation, reached with `ObjectProvider`:
     - `PersonWork`, implemented in work: projects and open tasks, limited to what the viewer may open.
     - `PersonAway`, implemented in operations: "out today, back on…", as dates only.
   - The tenancy module creates organisations at sign-up, and AI and files depend on tenancy. So the finder and the person file rules live in a small `people` module above organisation, keeping the modules free of cycles.
9. **"Who knows about X?"** is off until decision d-06 is settled: `cb.people.finder-enabled`, env `PEOPLE_FINDER_ENABLED`, 404 while off.
   - The model sees only directory data (names, titles, departments, teams, skills, bios) and the names of projects the asker can open themselves. Nothing from employee records is sent.
   - The directory and the question go between tags as data, with brackets that could close a tag replaced.
   - It answers with up to five people, each with a one-line reason, picked from numbered lines, so it can't name anyone who isn't in the directory.
   - Reads run in their own transactions; the model call runs outside any.

## Consequences

- New tables: `skills`, `person_skills` and `employment_history`, all tenant-isolated. New profile columns, `departments.head_membership_id` and `teams.lead_membership_id`.
- Screens:
  - `/people/{id}`: a profile with About, Job, Work, Documents and History tabs.
  - `/people/directory`: cards or a table, filters, grouping and search by skill, with the choices kept in the address.
  - `/people/org-chart`: an expandable tree by manager or department, find someone, as-of date, keyboard navigation and a list layout.
  - `/people/teams`: Teams & departments, with editing.
  - `/people/departments/{id}` and `/people/teams/{id}`.
- Not yet built:
  - Scheduled future job changes.
  - Correcting or deleting a history entry.
  - Custom profile fields.
  - Moving a whole department's history when it changes organisation (history keeps where people were).
  - Bulk edits.
  - Photo cropping.
