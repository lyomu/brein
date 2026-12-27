# ADR 0039: A real type scale, and shared page, form and list components

Status: Accepted. Replaces the 12px cap from Step 0; ADR 0013 still governs the wiki's own heading sizes.

## Context

All text was capped at 12px and hierarchy was meant to come from weight and colour. In use it did not: page titles, section titles, labels and body text were 11 or 12px, and body text was already medium weight, so headings barely stood out. There was also no component for a page, a section, a form field or a list row. Forty screens built their own header and 47 files set their own gap between a label and its field, so spacing drifted.

## Decision

| Use | Size and weight |
| --- | --- |
| Page title | 22px, 700 |
| Section title | 17px, 600 |
| Card title | 15px, 600 |
| Body, table and list rows | 13px, 400 |
| Labels and buttons | 13px, 500 |
| Dates, hints, small details | 12px, 400, muted |
| Counters and tiny marks | 11px |

Screens do not pick these sizes. They use the design system's `Page`, `Section`, `Heading`, `Field`, `FormRow`, `List`, `ListRow`, `StatGroup`, `DataList`, `Dropdown` and `PasswordInput`, which set size and spacing in one place.

Tests hold the line: the token test allows only the sizes above and the wiki's own, and a source test fails on hand-written headings, page header bars, plain `<select>`, labelled controls outside `Field`, and password boxes without the show button.

## Consequences

- Slightly less fits on a screen than at 12px.
- Wiki body text follows the body size, so it is 13px.
- A new screen gets correct spacing by default; a different size needs a change here first.

## Update · 2026-12-27: stronger titles, aligned rows, one people picker

- **Titles stand out more** (owner): page 22px bold, section 17px and card 15px semibold, with slightly tighter letter spacing. Only `Heading` sets them; the token test allows these sizes.
- **`FormRow` lines fields up along the top**, so labels share a line and inputs share a line even when one field has a hint under it. A control without a label in a row (a button beside a field) is pushed down by one label's height so it sits level with the inputs.
- **One way to pick people:** `PeoplePicker` for several (search, avatar with presence, name and job title, a tick box on the right, the picked people as tags) and `PersonSelect` for one (the same rows in a searchable dropdown). "(you)" is shown beside a name, never part of it, so initials stay right. The record form has a `person` field type. A source test fails on a screen that builds its own list of people with tick boxes, plain selects or dropdowns.
- **Time zones and currencies** are picked from searchable lists (`TimeZonePicker`, the design system's `Combobox`), never typed.
