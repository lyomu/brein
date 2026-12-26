# 0040: Business records: files, customer history, spending and reminders

Date: 2026-12-24. Status: Accepted. Extends 0023 (operations) and 0034 (procurement and customers).

## Context

Operations stored records but little about them. There was nowhere to keep a signed contract or a receipt, no history with a customer, no view of spending against a budget, and nobody was told when a contract, licence or invoice was coming up.

## Decision

- **One files module.** `files` owns upload, virus scan, download and delete for every kind of record. A module that owns records implements `FileSubjects` and answers who may see and change them. Files are up to 10 MB, always downloaded and never shown inside the app. The virus scanner moved from `mail` to `storage`, so both use it.
- **Mail stays in mail.** A customer's history asks the mail module for conversations with the customer's contacts at the moment of reading. It only returns mailboxes that person can open, so two people can see different histories.
- **A follow-up is a task.** It lives in a project and follows that project's access. The customer page says how many follow-ups are hidden instead of leaving them out silently.
- **Ordered, invoiced, paid.** Spending counts approved orders, received invoices and paid invoices separately. An invoice belongs to the cost centre of its order; one without an order is shown under "No cost centre". Expenses keep their own budgets and are not mixed in.
- **Reminders are said once per date.** Each record remembers when its reminder went out. Moving the date later makes it due again. Budget owners are told at 80% and when the budget is spent.
- **CSV exports** go through one helper that stops spreadsheet formulas, and each export is audited.

## Consequences

- `mail` depends on `business`, never the other way round; `business` depends on `work`.
- A follow-up needs a project the person can edit.
- Without a virus scanner, files are kept and marked "not scanned".

**Update 2026-12-25 (ADR 0023 update):** multi-currency, tax, approval limits by amount and an accounting (ledger) export are now built. Delivery-note matching is still not built.

## Update · 2026-12-26: fuller records (ADR 0047)

- Vendors hold a phone, website, address, tax number, payment terms and a usual currency. Customers hold a billing email, phone, address and industry, and show what was invoiced, paid and is outstanding.
- Order and invoice pages show their lines. Contracts, leads and opportunities have their own pages.
