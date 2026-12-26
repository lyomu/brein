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

## p5-06 Billing and subscriptions

- **The payment provider is behind an adapter, and none is chosen** (new open decision **d-14**). Today there is one adapter that speaks a small REST contract (create customer, create subscription, cancel). It is tested against a stand-in server only. A Stripe or Paddle adapter would implement the same interface; I did not guess at their API from memory.
- **Plans and prices** (since ADR 0041 stage 3, a catalogue staff edit in the console) were a short list in code: Trial, Team ($8 per seat a month), Business ($15), Enterprise (not self-serve). The prices and the AI allowance figures are placeholders for you to set; they are not a commercial decision.
- **Only an owner subscribes or cancels** (the roles-management permission, which admins do not have). Buying fewer seats than the active people is refused. A subscription sets the workspace's plan and seat limit, so the seat check from p5-04 enforces what was bought.
- **Nothing is self-serve without a provider.** If the operator has not configured one, the screen says so and platform admins keep setting plans by hand (p5-04). I chose this over a "manual mode" that would let anyone upgrade for free.
- **No payment call inside a database transaction**: the code reads what it needs, calls the provider, then writes the result.
- **Webhooks** arrive on the workspace's own address at `/api/v1/webhooks/billing`, signed with an HMAC-SHA256 of the raw body using a per-install secret. A missing or wrong signature gets 403, and with no secret configured the endpoint does not exist. Paid invoices are stored once (duplicates are ignored); a "past due" event shows a warning and **never locks the workspace** (superseded by ADR 0041 decision 8: reminders, then read-only from day 8, then suspended from day 22), because locking people out of their own company data over a late card is a harsher policy than I should choose for you. Say if you want a grace period followed by read-only.
- **Not built:** taxes and VAT, coupons, usage-based AI billing (the allowance is shown but not charged), proration, a customer portal for card changes (the provider's hosted page would do that), dunning emails, multi-currency.

## p5-05 Self-hosted packaging

- **What exists:** a Compose override (`docker-compose.selfhost.yml`: pulled images, restart policies, no host ports for data stores, dev mail catcher off), a Helm chart for the API, web and chat services, a licence check in the API, a vendor licence tool, and `docs/self-hosting.md` with the upgrade path (back up, set the new version, migrations run on start, check health, roll back by restoring).
- **Licence design.** A licence is signed with Ed25519 by the vendor; the install holds only the public key, so an operator can read the licence but cannot forge one. It covers the **whole install's** people, not one workspace. It only applies when `LICENCE_REQUIRED=true`, so the SaaS and your own development are untouched. A missing, forged, or more-than-30-days-expired licence stops **new people and new workspaces** only. I chose this on purpose: locking a company out of its own records because a renewal is late is the wrong failure.
- **Per-install AI and OAuth** is just configuration: each install supplies its own keys; nothing phones home.
- **Not done, and honest about it:** the chart and the Compose override were written but not installed anywhere (Helm was not available; the Compose files were only checked to resolve). No images are published, and the web image bakes in the chat address at build time. There is no licence "phone home", no usage reporting, and no automatic seat true-up.
- **Tested:** the licence logic with unit tests (valid, grace, expired, forged, altered, seats, not required) and the platform endpoint through the existing platform tests. The vendor tool was run once to produce a token.

## p5-10 Integration ecosystem

- **Five more providers on the same framework:** HubSpot, Salesforce, Figma, Zoom and Dropbox. Each is a short adapter (name the account, one health check) and a block of settings; sign-in, sealed tokens, scopes, health and the admin screen are shared. A provider with no client id is simply "not configured". Zoom and Figma want the client id and secret in a Basic header when trading a code for a token, so the framework gained a small per-provider switch. Dropbox wants a POST with no body for "no arguments", so the HTTP helper gained that.
- **MCP servers (Model Context Protocol)** are connected by a manager: name, address, optional token (sealed at rest, never returned). "Find tools" asks the server what it offers; **nothing is switched on by discovery**. A manager switches on the exact tools agents may use. Agents get one tool, `call_connected_tool`, which is a *change-kind* tool, so under decision d-11 a person must approve every call before it runs. Results are shortened to 4,000 characters and wrapped as data (`<tool_result source=...>`), never treated as instructions.
- **Address safety:** MCP addresses go through the same check as outgoing webhooks: https, and no private or internal addresses, unless a developer allows it. The check runs when a server is added and again before each call. Redirects are not followed.
- **Not tried against real services.** All five providers and MCP were tested against stand-in servers that follow each provider's documented shapes as I know them. Endpoint shapes can differ in detail (for example Salesforce's instance address, or the exact Figma scope names), so the first real connection is the real test. This needs your OAuth apps (still "later").
- **Not built:** pulling content from these services into search (the framework connects and checks; indexing is a larger piece and needs d-06 settled first), an MCP server that exposes Company Brain to other tools, MCP resources and prompts (only tools), two-way sync for any of the five.

## p5-11 Custom applications

- **An app is data, not code.** I considered letting a model write HTML and scripts for a mini-app, and rejected it: that is a cross-site-scripting and data-leak hole by design, and permissions could not be enforced inside it. Instead an app is a validated *spec* the platform's own components run. Two kinds exist: a **tracker** (up to 20 typed columns: text, number, date, choice, yes/no; rows stored and checked against the columns) and a **calculator** (inputs and results with formulas).
- **Formulas** use a small hand-written language: numbers, names, + - * / ^, brackets, and min, max, round, abs. It is evaluated on the server over numbers only, so there is nothing to escape out of. Dividing by zero shows "—" rather than an error.
- **Sharing:** private by default. The owner can share with named people as viewer or editor, or with the whole workspace (full members, as viewers). Someone with no access gets "not found", so an app's existence is not leaked. Guests only see an app if it is shared with them by name.
- **Versions:** every change to the spec saves a version; restoring an old one makes a new version, so history only grows. Rows are not versioned.
- **AI drafts:** a model can draft a spec from a description (capability "write"; the description is passed as data inside tags, the reply is validated, and one retry is allowed). **A draft is never saved by the model**: a person reads it and saves it. The draft uses the person's description only, not workspace data, so d-06 does not apply yet.
- **Not built:** pulling workspace data into an app (the blueprint's "from authorised workspace data"), charts, slide decks and spreadsheets as app kinds (the studio makes decks and trackers as documents), editing a tracker's columns in the screen (the spec can be changed through the API), per-row permissions, linking an app into the wiki.

## p5-12 Mobile and p5-13 Desktop and voice: blocked on decisions, nothing built

- **p5-12 Mobile** is explicitly "technology decided then" (d-13). The choice (a installable web app, a cross-platform framework, or native) changes what is built and what it costs, and is yours to make. What is already true: the web app is responsive, every feature is behind the same API, and the offline plan (p1-27) is waiting on its own three decisions. I did not add an installable-web-app manifest, because that would quietly pre-empt d-13.
- **p5-13 Desktop and voice companion** needs: which operating systems, whether voice means speech-to-text only or a spoken assistant, where audio is processed (self-hosted Whisper exists for meeting audio; a spoken assistant also needs text-to-speech), and the privacy rules for an always-listening feature (consent, what is stored). Those are product and privacy decisions, so I built nothing.

**Update 2026-12-25 (ADR 0023 update):** procurement now has currencies (ECB rates with finance overrides), tax on orders and invoices, approval tiers by amount through `operations.ApprovalChain`, and a ledger export. `business` depends on `operations` for this, never the reverse.

## Update · 2026-12-26: business documents (ADR 0047)

- Orders and vendor invoices are made of lines. Goods are received line by line, and invoice lines are matched against order lines. Orders can be edited while they wait and cancelled before they are invoiced.
- Customers is now CRM at `/operations/crm`, with invoices to customers.
