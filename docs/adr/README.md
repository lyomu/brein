# Architecture decision records

One file per decision that would be expensive to reverse. To change one, write a new ADR that supersedes it; don't edit an accepted one.

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-modular-monolith.md) | One API, split into enforced modules | Accepted |
| [0002](0002-java-spring-boot-api.md) | Java 25 and Spring Boot 4 for the API | Accepted |
| [0003](0003-elixir-realtime-gateway.md) | A separate Elixir/Phoenix service holds the sockets | Accepted |
| [0004](0004-postgres-rls-tenant-isolation.md) | Postgres with row-level security isolates tenants; plain JDBC, not JPA | Accepted |
| [0005](0005-subdomain-tenancy.md) | Each tenant on its own subdomain; organisations inside a tenant | Accepted |
| [0006](0006-self-host-ready.md) | One build that runs as SaaS or self-hosted | Accepted |
| [0007](0007-generated-api-client.md) | REST with an OpenAPI contract; the web client is generated | Accepted |
| [0008](0008-authentication.md) | Sign-in inside the API with Spring Security; Keycloak as fallback | Accepted |
| [0009](0009-realtime-collaborative-editing.md) | Wiki pages are edited together in real time (CRDT) | Accepted |
| [0010](0010-ai-model-gateway.md) | Claude first, behind a gateway that takes any API model | Accepted |
| [0011](0011-search-index.md) | One permission-aware search index in Postgres | Accepted |
| [0012](0012-wiki-live-editing.md) | Live wiki editing: the API numbers edits, the gateway relays them | Accepted |
| [0013](0013-wiki-page-type-scale.md) | The wiki's page title and headings have their own type sizes | Accepted; the 12px cap was replaced by 0039 |
| [0014](0014-embedding-providers.md) | Meaning-based search through Voyage AI or a self-hosted model | Accepted |
| [0015](0015-ai-gateway-streaming-and-embeddings.md) | AI gateway: Claude adapter, SSE streaming from the API, embeddings stay in search | Accepted |
| [0039](0039-type-scale-and-page-components.md) | A real type scale, and shared page, form and list components | Accepted |
| [0040](0040-business-records.md) | Files, history, spending and reminders on business records | Accepted |
| [0041](0041-platform-admin-console.md) | The platform admin console: own database login, staff roles, lasting audit, second approval | Accepted |
| [0042](0042-workflow-graphs.md) | Workflows as versioned graphs of steps, with waits and schedules | Accepted |
| [0043](0043-platform-admin-extensions.md) | Platform admin extensions: revenue, licences and check-ins, custom domains, self-hosted console | Accepted |
| [0044](0044-crm-completion.md) | Finishing the CRM: removing and archiving, quotes and products, CSV, search and mail | Accepted |
| [0045](0045-people-and-organisation.md) | People and organisation: profiles, job history, skills and structure | Accepted |
| [0046](0046-wiki-blocks-and-insert-menu.md) | Wiki blocks, the insert menu and document export | Accepted |
| [0047](0047-business-documents.md) | Business documents: line items, receiving and matching, invoices to customers, real PDFs, and CRM | Accepted |
| [0048](0048-integration-setup-in-the-app.md) | Setting up integrations in the app: workspace apps, revoking on disconnect, settings dialogs | Accepted |
| [0049](0049-payments-currency-and-time-zones.md) | Real payments through Paystack and Stripe, one workspace currency, time zones from a list | Accepted |
| [0050](0050-break-glass-repairs-status-page.md) | Break-glass access, support repairs and the public status page | Accepted |
| [0051](0051-public-site.md) | The public site on the bare domain: landing page, product pages, pricing, self-serve sign-up | Proposed |
| [0052](0052-one-shared-address.md) | One shared address for every company; no subdomains per company or custom domains | Accepted; built |
| [0053](0053-google-and-microsoft-login.md) | Google and Microsoft login, matched by the provider's permanent ID; accounts may have no password | Accepted |
| [0054](0054-ai-proposals-and-approvals.md) | One proposal model for the assistant and agents; the person who asked approves, then the record's owner; runs as the person who asked, once | Accepted |
| [0055](0055-client-documents.md) | Client documents from company templates, response targets per client applied to client email conversations, and the AI action that drafts them | Accepted |
