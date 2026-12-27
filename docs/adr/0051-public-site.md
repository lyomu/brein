# ADR 0051: The public site on the bare domain

Status: Proposed (2026-12-27). Changes ADR 0005 (subdomain tenancy) for the bare domain's `/`.

## Context

The bare domain's `/` went straight to sign-up. Someone who hears about Company Brain had nothing to read first: what the product is, what it costs, whether it can run on their own servers, and how their data is kept safe. The owner asked for a landing page built the way the atlasngo project's public site is (content in one file, section components, a page shell, module and information pages), with a small difference.

## Decisions

1. **Where it lives.** The site is part of the web app, in `apps/web/src/marketing/` (content, components, views, one small stylesheet) with routes in the `app/(site)/` group. The proxy rewrites the bare domain's `/` to `/welcome`, because the workspace app's own home already owns `/`. `/start` stays sign-up. The site's pages (`/product/[slug]`, `/how-it-works`, `/security`, `/faq`, `/privacy`) are served on the bare domain only: a workspace's address redirects them to its own home, and the console's address never reaches them.
2. **How it differs from atlasngo's site:**
   - **Self-serve.** The main button everywhere is "Create your workspace", to `/start`. Enterprise is "Talk to us", a mail link, not a demo form.
   - **The product instead of photos.** The pictures across the page are drawn in code with the design system's own badges, avatars and icons (`components/visuals.tsx`).
   - **Pricing** from the plan catalogue (V54): Team $8 and Business $15 per person per month, Enterprise by agreement. The figures live in `content.ts` and must be kept in step if operators change them.
   - **Cloud or self-hosted** has its own section.
   - **Sign-in asks for the workspace's address** and goes to that address's `/signin`. Only a valid workspace label is accepted, so it can't send anyone to another site.
3. **Always dark, still ours.** The owner didn't like the first version, which looked like the app, and pointed to ClickUp's Brain page. The site takes that page's general approach: a dark canvas, very large tight headings, hairline grids with a product picture in each cell, and a glow behind the key moments. The identity stays our own: our wordmark, Inter, Material Symbols, a blue-to-teal glow, and a hero where every part of the product is wired into one answer. No other company's logos, wording or artwork are used, and there are no customer quotes until there are real ones. The app's dark tokens are applied to the site whatever theme the app uses; `site.css` holds the deeper background, type sizes and glows. The moving lines stop for people who prefer reduced motion.
4. **No tracking and nothing from other sites.** The site loads no analytics, fonts or scripts from elsewhere, so it works under the existing content security policy unchanged.
5. **Copy only says what the product does.** Each claim was checked against the app. Features that don't exist yet (for example importing from other tools) are left out until they do. For the AI in particular, the site says what it reads (pages, people, projects, tasks, memory and meeting transcripts) and never that it reads chat or mail (ADR 0027). It doesn't promise that hosted providers won't keep or train on what's sent: that waits on d-06, so the site says that we don't train on it, and that a workspace chooses its providers. There are no benchmark figures; the facts band lists limits the product has by design.
6. **Motion is CSS, and optional.** Page tops rise in on load. Sections rise in as they scroll into view, using scroll-driven animation where the browser has it; elsewhere they simply show. The rows of questions and the AI-worker feed move on their own, so each has a pause button and stops under a pointer or focus (WCAG 2.2.2). Nothing moves for people who ask for reduced motion. No animation library and no script beyond the pause button and the role tabs.

## Consequences

- The privacy page is a frame that says the policy is being finalised. The policy itself is a legal text for the owner to write and approve.
- The contact address `hello@companybrain.app` in `content.ts` is a placeholder until the real domain and mailbox are decided.
- There is no logo yet: a wordmark with a small mark stands in.
- `/terms` keeps its current card layout. It shows the terms the operator publishes from the console.
- Copy is split in two: `content.ts` for the landing page and shared words, `pages-content.ts` for each product page's walkthrough and questions, how it works and the security page.
- Tests: `site.test.tsx` renders every page with an axe check and checks the sign-in address. `site-routing.test.ts` checks which host serves which page.
