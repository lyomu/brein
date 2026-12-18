# 0013. The wiki's page title and headings may exceed the 12px type cap

Status: accepted

## Context
The whole product caps text at 12px, and hierarchy comes from weight and colour (design system, Step 0). A wiki page is long-form writing: with a 12px title and 12px headings, a page has no visible structure, and the Notion pages we benchmark against use a large title and stepped headings.

## Decision
Five tokens are allowed above the cap, and only for the wiki: page title 40px, and headings H1 to H4 at 24, 20, 16 and 14px. Body text in pages stays at 12px (11px with the per-person "Small text" setting). Everything else in the product, including the wiki's own chrome (header, menus, sidebar), stays at 12px or below.

Two tests hold the line: the token test allows only those five names above 12px (and none above 40px), and a source test fails if `text-page-title` or `text-h1` to `text-h4` appear outside the wiki components and the wiki's stylesheet.

## Consequences
- Pages read as documents, with a clear outline.
- A future module that wants large text (a report, a dashboard headline) has to make its own case in an ADR instead of reusing these tokens.
