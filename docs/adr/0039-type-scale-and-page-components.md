# ADR 0039: A real type scale, and shared page, form and list components

Status: Accepted. Replaces the 12px cap from Step 0; ADR 0013 still governs the wiki's own heading sizes.

## Context

All text was capped at 12px and hierarchy was meant to come from weight and colour. In use it did not: page titles, section titles, labels and body text were 11 or 12px, and body text was already medium weight, so headings barely stood out. There was also no component for a page, a section, a form field or a list row. Forty screens built their own header and 47 files set their own gap between a label and its field, so spacing drifted.

## Decision

| Use | Size and weight |
| --- | --- |
| Page title | 20px, 600 |
| Section title | 15px, 600 |
| Card title | 13px, 600 |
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
