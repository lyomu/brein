# ADR 0051: The public site on the bare domain

Status: Proposed (2026-12-27). Changes ADR 0005 (subdomain tenancy) for the bare domain's `/`.

## Context

The bare domain's `/` went straight to sign-up. Someone who hears about Company Brain had nothing to read first: what the product is, what it costs, whether it can run on their own servers, and how their data is kept safe. The owner asked for a landing page built the way the atlasngo project's public site is (content in one file, section components, a page shell, module and information pages), with a small difference.

## Decisions

1. **Where it lives.** The site is part of the web app, in `apps/web/src/marketing/` (content, components, views, one small stylesheet) with routes in the `app/(site)/` group. The proxy rewrites the bare domain's `/` to `/welcome`, because the workspace app's own home already owns `/`. `/start` stays sign-up. The site's pages (`/product/[slug]`, `/how-it-works`, `/security`, `/faq`, `/privacy`) are served on the bare domain only: a workspace's address redirects them to its own home, and the console's address never reaches them.
2. **How it differs from atlasngo's site:**
   - **Self-serve.** The main button everywhere is "Create your workspace", to `/start`. Enterprise is "Talk to us", a mail link, not a demo form.
   - **The product instead of photos.** The hero shows a page, the tasks made from it, and the brain answering with both as sources. It is drawn with the design system's own card, badge and avatar, as real text.
   - **Pricing** from the plan catalogue (V54): Team $8 and Business $15 per person per month, Enterprise by agreement. The figures live in `content.ts` and must be kept in step if operators change them.
   - **Cloud or self-hosted** has its own section.
   - **Sign-in asks for the workspace's address** and goes to that address's `/signin`. Only a valid workspace label is accepted, so it can't send anyone to another site.
3. **Same look as the app.** It uses the app's tokens, Inter and Material Symbols, in light and dark. `site.css` adds only display type sizes and a faint dot-grid background. There are no stock photos and no new dependencies.
4. **No tracking and nothing from other sites.** The site loads no analytics, fonts or scripts from elsewhere, so it works under the existing content security policy unchanged.
5. **Copy only says what the product does.** Each claim was checked against the app. Features that don't exist yet (for example importing from other tools) are left out until they do.

## Consequences

- The privacy page is a frame that says the policy is being finalised. The policy itself is a legal text for the owner to write and approve.
- The contact address `hello@companybrain.app` in `content.ts` is a placeholder until the real domain and mailbox are decided.
- There is no logo yet: a wordmark with a small mark stands in.
- `/terms` keeps its current card layout. It shows the terms the operator publishes from the console.
- Tests: `site.test.tsx` renders every page with an axe check and checks the sign-in address. `site-routing.test.ts` checks which host serves which page.
