# ADR 0034: Business modules, billing, reporting and ecosystem (Phase 5, second half)

Status: proposed, for the owner's review. Sections are added as each item is built.

## p5-07 Finance administration and procurement

- **New module `business`**, one migration (V34) for procurement and CRM. Tables: cost centres, vendors, purchase orders, invoices.
- **Two finer permissions**: `finance.manage` and `crm.manage`. Owners and admins get them (existing workspaces are back-filled by the migration; new ones from the system roles). A custom role can hold them, so a finance lead does not need to be an admin. Before this, "manages the organisation" was the only gate for money.
- **Orders:** any full member can ask for a purchase order against a vendor and a cost centre. It is decided by the cost centre's owner or by finance, never by the person who asked (the same rule as expenses). Guests get 403 everywhere. Blocked vendors can't be used.
- **Invoices belong to finance.** An invoice tied to an order can only be approved if the order was approved and the invoices for that order together do not exceed it. Paying needs approval first. Invoice numbers are unique per vendor, so a double entry is a conflict, not a duplicate.
- **Audit and notifications:** every decision and status change is written to the audit log; the requester and the cost centre owner get notifications (reusing the "people decision" type).
- **Not built:** multi-currency (one currency per workspace, as with expenses), receipts and attachments, tax, approval limits by amount, matching of delivery notes, accounting-system export.

## p5-08 CRM expansion

- **Same module.** Tables: leads, customers, opportunities, contracts, onboarding steps. Everything needs `crm.manage` because customer data is sensitive; a plain member gets 403 rather than an empty list.
- **Flow:** lead (new, contacted, qualified, lost) → convert to a customer → opportunities move through prospecting, proposal, negotiation, won or lost. Winning an opportunity drafts a contract and starts a four-step onboarding checklist, once per customer. A contract becomes active with start and end dates, and shows as expired once its end date has passed (calculated, so no job is needed).
- **Not built:** contacts per customer, email sync, quotes, forecasting beyond the pipeline totals, renewal reminders (they would come from the workflow builder once it can trigger on dates), import from other CRMs. The opportunity form in the screen is missing (the API has it).
- **Tested** against a real database (`BusinessIT`, `TenantIsolationIT`) and in the web screens with an accessibility check. Not tried in a browser.

## p5-09 Advanced reporting

- **A fixed catalogue, not free SQL.** A report is a dataset (tasks, service requests, expenses, purchase orders, opportunities), one grouping, one measure (count, sum of money, average hours to resolve) and an optional date range. The columns and groupings are an allow-list in code, so a report cannot reach anything the catalogue does not offer, and no one can write SQL through the screen. A query builder would be more flexible but is a permanent security risk; this is the trade-off I chose.
- **Permission at every run.** Tasks and requests need the manage-organisation permission (as the dashboard does); expenses and purchase orders need `finance.manage`; opportunities need `crm.manage`. The check happens each time a report runs, including a scheduled run for someone whose role changed since: their schedule is then removed. A report marked "shared" is only visible to people who also have the dataset's permission.
- **Schedules** (daily, weekly, monthly) run from a ten-minute background job in every active workspace. The result is a notification to the person who set it up, with the top five rows, linking to the Reports screen. No email attachment yet.
- **Export** is CSV, one report at a time, written to the audit log. Cells beginning with `=`, `+`, `-`, `@` get a leading quote so a spreadsheet never runs them as formulas.
- **Not built:** charts in the report screen (a table only), PDF export, emailing the file, several groupings, filters beyond dates, dashboards made of saved reports, and report data on chat or wiki content.
