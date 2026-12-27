# ADR 0049: Real payments through Paystack and Stripe, one workspace currency, time zones from a list

Status: Accepted (owner, 2026-12-27). Extends ADR 0041 (commercial controls) and p5-06 (billing).

## Context

Billing was built against a stand-in provider only: no payment provider had been chosen. The company selling Company Brain is registered in Kenya. Stripe does not take Kenyan sellers directly, Lemon Squeezy is closing, and Dodo Payments does not support Kenya. Paddle's support for Kenyan sellers is not confirmed.

Money elsewhere assumed US dollars in many places, the currency list held only the ~30 currencies with a European Central Bank rate, and time zones were typed by hand.

## Decision

**Payments (decision d-19).**

- Two real adapters behind `BillingProvider`: **Paystack** (works in Kenya: M-Pesa, cards, KES and USD) and **Stripe** (for an installation whose company Stripe accepts). The stand-in stays for tests. `cb.billing.provider` chooses one; otherwise the first with a key set is used. Keys come from the server's environment and never reach the browser.
- People pay on the provider's own page, monthly or yearly (yearly costs `cb.billing.yearly-months` months), and manage their card there (Stripe's portal; Paystack's subscription page).
- **Seats:** Stripe changes the quantity and prorates. Paystack has no quantity, so each workspace gets its own plan priced for its seats; adding seats charges the pro-rated difference on the saved card and moves the subscription to a new plan from the next period.
- **Webhooks** arrive at one address per provider (`/api/v1/webhooks/billing/{provider}`), are checked by signature (Paystack: HMAC-SHA512 in `x-paystack-signature`; Stripe: `Stripe-Signature` with a five-minute window) and are matched to the workspace from our metadata or the stored customer and subscription. Events for a subscription that has been replaced are ignored. Paid, failed, renewed and cancelled events drive the existing late-payment states (ADR 0041).
- **Cancelling keeps the paid period;** access ends when it runs out (an hourly sweep).
- Billing details (name, address, country, tax number, billing email) are kept with the account and shown on invoices; invoices keep the currency they were charged in, with the provider's receipt.
- **Paddle** is added later only if it confirms it takes Kenyan sellers. Until then Paystack does not file overseas sales tax for us, so tax on sales abroad is ours to handle.

**One workspace currency.**

- Every ISO 4217 currency can be chosen, by name, from a searchable list. The ECB rate is used where it exists; any other currency needs a rate entered by finance, and the rates table says so.
- The currency is set in Administration → Settings (finance-manage permission) and can change only while nothing is recorded in another currency. Budgets, prices, the ledger, dashboards and integrations show money in it. AI costs stay in US dollars, because that is what model providers charge in.

**Time zones from a list.** Every place that stores a time zone (workspace, locations, profiles, events, briefings, workflows) picks one from the IANA list, searchable by city and showing the current offset, with the browser's zone first. The server refuses a zone not on the list.

## Consequences

- Neither adapter has been run against the real provider's test mode yet. The stand-in proves the flow and the signature checks; the first real test-mode run will likely need small fixes.
- Seat counts are not pushed to the provider when people join or leave; the seat limit still stops invitations when the workspace is full, and an owner buys more seats on the billing page.
- A workspace that changes currency early keeps every amount it typed; nothing is converted for it.
