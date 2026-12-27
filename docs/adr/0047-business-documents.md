# ADR 0047: Business documents: line items, receiving and matching, invoices to customers, real PDFs, and CRM

Status: Accepted (owner, 2026-12-26). Extends Procurement and CRM (ADR 0034, 0040, 0044) and expenses (ADR 0023).

## Context

The owner went through Procurement, Customers and Finance and found them thin:
- A purchase order, a vendor invoice and an expense each held one amount, with no line items.
- The add forms asked for little: a vendor or customer was a name and an email.
- Leads, opportunities and contracts had no page of their own, and customers couldn't be invoiced.
- New expense was a side sheet.
- "Print or save as PDF" on a quote printed the web page, so Chrome stamped the date, address and page count on it.

The owner chose to:
- add invoices to customers
- rename Customers to CRM, with its address too, and keep old links working
- make expenses itemised claims
- make real PDFs for quotes, purchase orders, invoices to customers and contracts

## Decisions

1. **Lines, with totals kept on the record.**
   - Orders, vendor invoices and claims are now made of lines: `purchase_order_lines`, `invoice_lines` and `expense_lines` (V74).
   - Each record still keeps its own `amount_cents`, `tax_cents` and `home_amount_cents`, worked out again from its lines on every save. So Spending, approval tiers, the ledger export, Insights and exports read records exactly as before.
   - Every existing record was given one line from its old description and amount.
   - The API still takes the old single-amount body when no lines are sent. A legacy single-amount invoice isn't tied to an order line, so it keeps the order-level "over the order" flag.
2. **Money per line.**
   - Purchase lines carry their own tax rate. Net is quantity × unit price, rounded half up to the cent, and tax is taken on each line.
   - Sales lines (quotes and invoices to customers) carry a discount, with one tax rate for the document, as quotes already did.
   - The browser works totals out the same way (`linesTotals`), so what is typed matches what is saved.
3. **Orders.**
   - Whoever asked for an order can change it while it waits. A change rebuilds its approval steps (`ApprovalChain.restart`).
   - Goods are received line by line (`POST /orders/{id}/receive`). The order becomes `received` once every line is in full.
   - The requester or finance can cancel an order until it has an invoice. Cancelling drops the steps still waiting.
   - Orders also hold a vendor's reference, a needed-by date, a delivery address and notes.
4. **Matching vendor invoices.**
   - An invoice can be held against an order only once the order is approved (approved, received or closed): otherwise the API answers 409 `order_not_approved` when the invoice is added or changed, the same rule its approval applies. The invoice form offers only those orders, and an order page shows "New invoice" only then.
   - A vendor invoice line can be tied to an order line. The invoice can't then bill more against that line than was ordered: the API answers 409 `over_order`, naming the line and the amounts.
   - An invoice is dated. Its due date defaults to the issue date plus the vendor's payment terms (`payment_terms_days`, default 30).
   - Marking it paid records the date, the method and a reference.
   - Vendors also hold a phone, website, address, tax number and usual currency.
5. **Invoices to customers.**
   - New tables `crm_invoices` and `crm_invoice_lines`, numbered INV-0001 per workspace under an advisory lock, in the home currency.
   - An invoice is made blank, from an accepted quote (its lines, tax and terms are copied), or from a contract (one line for its value and period).
   - Status is draft, issued, paid or void:
     - only drafts can be changed or deleted
     - issuing fixes the lines and sets the dates (issued today, due 30 days later unless given)
     - only an issued, unpaid invoice can be voided
   - Like quotes, they need `crm.manage`.
   - A customer shows what was invoiced, paid and is outstanding.
   - **Reminder:** an issued invoice past its due date tells the customer's owner once. This uses the existing `REMINDER` notification type, not a new type, so no constraint changed.
6. **Contracts, leads and opportunities get pages.**
   - A contract holds notes, auto-renew and a notice period. **Renew** makes the next contract as a draft: it starts the day after this one ends and lasts as long. A contract can be renewed once, and the two link to each other.
   - A lead's page shows the mail with its email address, and converts the lead.
   - An opportunity's page shows its quotes, its invoices and the activity with its customer.
7. **Expense claims.**
   - A claim has a date, a merchant and lines; each line has a category, a description, an amount with tax included, and the tax within it.
   - The claim's `category` is the lines' category when they share one, and "Several" otherwise, so lists, budgets and the ledger keep working.
   - The claimant can edit a claim or withdraw it while it waits. After a decline, they can change it and send it again: it goes back to pending with new steps, and the earlier decision stays in the audit log.
   - The claimant can change receipts on a declined claim too, to fix it first.
   - Finance marks a claim paid with a date and a reference.
   - New expense is now a dialog, which uploads the receipt as soon as the claim is saved. If the upload fails, the claim stays saved, and the dialog says to add the receipt on the claim's page.
8. **PDFs, not printed pages.**
   - `lib/documents/business-pdf.ts` lays a document out for pdfmake:
     - From and To, then the number, dates and status
     - the lines, the totals, then notes and terms
     - A4 or Letter by locale (shared with the wiki, ADR 0046)
     - our own footer, "Q-0003 · page n of m"
   - `lib/documents/business-docs.ts` turns a quote, order, invoice or contract into that description.
   - The page shows the same description (`DocumentView`), so screen and file match.
   - **Download PDF** saves "Q-0003 Annual plan.pdf". **Print** prints that PDF from a hidden frame, falling back to a new tab, so the browser adds nothing. pdfmake loads only when asked.
9. **CRM.**
   - Customers is now **CRM** at `/operations/crm`.
   - `/operations/customers/:path*` redirects permanently (308) there, keeping the rest of the path, so old links and bookmarks land on the same record.
   - Notifications and search build `/operations/crm` links.
10. **One line editor, one dialog shell.**
    - `LineItems` serves quotes, orders, vendor invoices and customer invoices: rows can be added, removed and reordered, with each line's amount shown as it is typed.
    - `FormDialog` holds forms with lines, which don't fit `RecordForm`.

## Consequences

- Migration V74. Five new tables, each with tenant RLS and in TenantIsolationIT.
- New endpoints:
  - Orders: `GET`/`PUT /orders/{id}`, `POST /orders/{id}/receive` and `/cancel`
  - Vendor invoices: `GET /invoices/{id}`
  - Contracts: `GET /crm/contracts/{id}` and `POST /crm/contracts/{id}/renew`
  - Leads and opportunities: `GET /crm/leads/{id}` and `GET /crm/opportunities/{id}`
  - Invoices to customers: `/crm/invoices` (list, create, read, change, issue, pay, void, delete)
  - Expenses: `PUT /expenses/{id}`, `POST /expenses/{id}/resubmit` and `/withdraw`; `/expenses/{id}/paid` takes a date and reference
- Not built:
  - sending invoices or POs by mail from the app
  - partial payments on invoices to customers
  - credit notes
  - customer invoices in a currency other than the home one
  - auto-renewing contracts by themselves (auto-renew is recorded, and a person still presses Renew)
  - receiving that adds assets line by line ("Add as assets" works on the whole order, as before)
- Tests: `BusinessDocumentsIT`, plus the updated `BusinessIT`, `CrmIT`, `OperationsIT` and `TenantIsolationIT`. Web: `business-documents.test.tsx`, `business-pdf.test.ts`, and updates to `business.test.tsx` and `operations.test.tsx`.

## Update · 2026-12-27: numbers the workspace sets

- **Every document is numbered by the server** from a format the workspace sets in Settings → Document numbering: purchase orders, supplier invoices (bills), quotes and invoices to customers. A format may use `{YYYY}`, `{YY}`, `{MM}`, `{SEQ}` and `{SEQ:n}` (padded to n digits); anything else is kept as written, so `INV-{YYYY}-{SEQ:4}` gives INV-2027-0042. Each type can start again every year or month, or never, and can be given the next number when a company moves from another system. The settings show the next number as an example.
- **Numbers are safe.** A counter per type and period moves on in one statement, so two saves at once never get the same number; a number is never handed out again, even after its document is deleted. A changed format applies to new documents only; each document keeps the number it was given in a stored `reference`. The old fixed formats are the defaults, so existing numbers read as before.
- **Supplier invoices get our own number**; the number on the supplier's paper is an optional "Supplier's reference", checked for duplicates per supplier.
- Screens, mails, CSVs, PDFs and the ledger show the stored reference. Forms show "Assigned when saved" until then.
- Not yet: numbering for assets, expenses, contracts and credit notes (no such numbers exist yet), and one place in finance that still prints a purchase order as PO plus its counter.
