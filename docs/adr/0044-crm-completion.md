# ADR 0044: Finishing the CRM: removing and archiving, quotes and products, CSV, search and mail

Status: Accepted (owner, 2026-12-25). Extends ADR 0034 (procurement and customers) and ADR 0040 (business records).

## Context

The CRM stored leads, customers, contacts, deals, contracts and their history, but nothing could be removed or put away. A lead whose company was already a customer couldn't be converted. Lost deals didn't say why, and there was no weighted pipeline. There were no quotes and no product list, no way to bring a list in or take one out, and customer records were missing from search. Mail was linked to leads but not to the people at customers.

## Decisions

1. **Remove only what nothing depends on; archive the rest.**
   - A lead can be deleted until it becomes a customer.
   - A deal can be deleted unless a contract came from it. Its quotes go with it.
   - Only a draft contract can be deleted, and its files go with it.
   - Customers are archived, never deleted. Archiving is refused while a deal is open or a contract is active.
   - An archived customer keeps their page and history but gets no new deals, quotes or contracts until restored.
   - Every removal and archive is audited.
   - Mail links to a removed lead stay in mail's table and show as a private item: business may not write mail's tables (ADR 0040).
2. **Converting a lead** makes a new customer, or adds the lead to an existing one (`customerId`), optionally with a first deal.
   - The lead becomes a contact there unless that email is already one.
   - It becomes the main contact only if the customer has none.
   - A name clash is a 409, and the screen offers the existing customer instead.
3. **Deals close with a date; losing one needs a reason.**
   - `won` and `lost` set `closed_on`, and reopening clears it and the reason.
   - Each deal has a chance of winning: its own figure, or by default 10/30/60% by open stage. Won counts 100% and lost 0%.
   - The weighted pipeline is the open deals, each counted at that chance.
4. **Quotes belong to an open deal and are records once sent.**
   - Numbers (Q-0001) count up per workspace under an advisory lock.
   - Only a draft can change or be deleted. Sending needs a line and a valid-until date that hasn't passed, and moves a prospecting deal to proposal.
   - A sent quote past its date reads as expired.
   - Accepting a quote sets the deal's value to the quote's total and declines the deal's other sent quotes. At most one quote per deal is accepted (unique index).
   - With "mark won", accepting also wins the deal, which drafts its contract at that total.
   - Revise copies any quote into a new draft.
5. **Money is worked out per line, rounded half up to the cent.**
   - A line's gross is quantity × unit price, its discount is a share of the gross in basis points, and its total is gross less discount. Tax is one rate on the sum of line totals.
   - The web works it out the same way (in hundredths, so halves stay exact) to show totals while typing. The API's figure is the one kept.
6. **Products are a price list, not a source of truth.** A line copies a product's name and price when added, so changing a price doesn't change quotes already written. A product used on a quote can be retired but not deleted.
7. **Printing is the PDF.** The quote page prints as a clean document (or saves as PDF from the browser), and sending it to the customer is done by hand. Generating PDFs on the server and mailing them from the app are left for later.
8. **Import previews, then saves what it can.**
   - Leads, customers and contacts can be imported, up to 1 MB and 2,000 rows. Columns are found by name, ignoring case and punctuation, with common aliases.
   - Reading without saving shows each row as add, skip or problem.
   - Saving adds the good rows in one transaction and skips duplicates: a lead's email, a customer's name, or a contact's email (or name, when there is no email) at that customer. Earlier rows in the same file count as duplicates too.
   - Contacts are matched to customers by name, and a row with an unknown customer is a problem.
   - Each save is audited with its counts.
   - Every CRM list exports through the formula-safe CSV helper, and each export is audited.
9. **Search and mail follow the CRM permission.**
   - Customers, contacts, deals and leads are searched live (`LiveSearchSource`, type `customer`), only for people with `crm.manage`, so they never reach AI answers through search.
   - Mail with a customer's contact is linked to that customer automatically.
   - A conversation can also be linked to a customer by hand, and only people with `crm.manage` see the name.
   - A contact's Email action opens Compose (`/mail?compose=1&to=…`).

## Consequences

- Migration V55 adds:
  - `crm_customers.archived_at`
  - `probability`, `lost_reason`, `notes` and `closed_on` on deals
  - `crm_products`, `crm_quotes` and `crm_quote_lines`
  - `customer` as a mail link type
- `RecordFiles.deleteAllFor` removes a record's files inside the caller's transaction; stored bytes go after commit.
- `Csv.parse` reads RFC 4180 CSV for imports.
- Not built:
  - sending quotes by mail from the app
  - multi-currency (USD everywhere)
  - quote expiry reminders
  - lead detail pages
  - two-way sync with HubSpot or Salesforce
- Tests: `CrmIT`, a new case in `MailSharedIT`, and web tests in `business.test.tsx`. Not run against real customer data or a real mail provider.

## Update · 2026-12-26 (ADR 0047)

- Quotes print as real PDFs (Download PDF and Print), not the web page.
- Built from the "Not built" list: lead detail pages.
- Added:
  - invoices to customers, made from accepted quotes or contracts
  - contract pages with Renew
  - opportunity pages
  - products with a unit and a usual tax rate
- The module is called CRM, at `/operations/crm`. Old links redirect.
