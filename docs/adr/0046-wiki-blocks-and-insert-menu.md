# ADR 0046: Wiki blocks, the insert menu and document export

Status: Accepted (owner, 2026-12-26). Extends the wiki editor of p1-18, p1-22 and p1-24 (ADR 0012, 0013).

## Context

The wiki editor had a plain "/" list of about 30 items, with no handle beside blocks and no media, tables, mentions, dates, embeds or charts. The owner asked for Notion's editor: a "+" and ⋮⋮ beside every block, a sectioned insert menu with previews, and Notion's block types. "Export as PDF" printed the web page, so the browser stamped the date, title, address and page count on it; the owner asked for a real PDF, and a Word file too.

Pages are Yjs documents. The server never reads Yjs: the browser sends readable JSON and text with each snapshot (ADR 0012). So most blocks live only in the browser, and the server works from the snapshot's JSON.

## Decisions

1. **Block IDs.** Every block gets a `blockId` attribute (rendered as `id="block-…"`). It is set in `appendTransaction` on local changes only, never on remote Yjs changes, so two people can't fight over IDs; duplicates (after copy or duplicate) get a new ID. IDs back "Copy link to block", the table of contents, synced blocks, mention links and charts.
2. **The gutter and the menu.**
   - TipTap's drag handle shows "+" and ⋮⋮ beside the block under the pointer, for editors only.
   - "+" opens the insert menu under the block (Alt-click: above). ⋮⋮ drags the block, and clicking it opens the block menu: turn into, colour, duplicate, copy link, copy and sync, move to page, comment and delete. Ctrl/Cmd+/ opens the block menu for the block the cursor is in.
   - The insert menu has Notion's sections (Suggested, Basic blocks, Media, Database, Advanced blocks, Inline, Embeds, Import), Markdown shortcut hints, a preview card and "Close menu · esc". Items that can't be used are hidden: uploads without a page, and the AI block while it is off.
3. **Files on a page.** A new file subject, `wiki_page`, follows the page's own sharing: viewers can read the files and editors can add them. Images, video, audio and files are upload-only. Because the CSP allows only our own images and media, a linked picture shows as a link card, not the picture. Video and audio play from a blob, because `/files/{id}` is served as a download.
4. **Mentions and reminders.**
   - Each snapshot is read for `mention` and `dateChip` nodes.
   - A person newly mentioned who can open the page gets one `wiki.mention` notification, linking to the block. `wiki_mentions` stops repeats. Someone who can't open the page isn't told; the editor offers "Share" instead (`GET /wiki/pages/{id}/access-check`).
   - A date with "Remind me" becomes a row in `wiki_reminders`, kept in step with the page (moved, changed or removed with it). Only the person saving can create a new reminder, so you remind only yourself.
   - `WikiReminderWorker` (switch `cb.wiki.reminder-worker-enabled`) sends each due reminder once, and only while the person can still open the page.
5. **Synced blocks are read-only in copies.** The original is edited in place on its page. Copies on other pages read it through `GET /wiki/pages/{id}/blocks/{blockId}` as whoever is reading, so someone without access to the source sees "You don't have access". Notion lets you edit a synced block anywhere. We don't, because a page's Yjs document can only be changed through that page.
6. **Embeds.** Only sites on a fixed list are framed: YouTube (no-cookie), Vimeo, Loom, Figma, Google Maps, Drive, Docs, Sheets and Slides, Miro, Whimsical, Excalidraw, CodePen, Replit, Typeform, Pitch, OneDrive and Lucid.
   - Each link is rewritten to the site's embed address.
   - The frame is sandboxed with no referrer. The CSP's `frame-src` lists exactly these hosts.
   - Any other link becomes a bookmark: its card comes from `POST /wiki/link-preview`, which reuses chat's guarded fetch, so it never reaches private addresses. Dropbox, GitHub Gist and X become bookmarks, because they need scripts. Uploaded HTML isn't offered, because it can't be shown safely.
7. **Live views and charts.**
   - Project tables and timelines, goals, and a project's due-date calendar are fetched as the reader, so each reader sees only what they can open.
   - A chart points at a table block on the page by ID and picks a label column and a value column. It is drawn as SVG in the validated categorical palette, with a "Show as table" view.
8. **Import.** CSV becomes a table. Confluence and Notion exports (zips) become pages that keep the folder tree. Their pictures are uploaded as page files. Each import is limited to 50 MB and 500 pages.
9. **The AI block** (`cb.wiki.ai-block-enabled`, off; env `WIKI_AI_BLOCK_ENABLED`). It is the wiki AI's `write` skill. While off, the endpoint returns 404 and `/wiki/features` reports it, so the menu hides it. Like all AI, it uses demo data only until decision d-06.
10. **PDF and Word export.**
    - One converter (`lib/wiki/document.ts`) turns the page JSON into a plain document model. Two writers use it: pdfmake for PDF (vector text, embedded Roboto) and docx for Word (real headings, lists and tables).
    - Both lay the page out as a document: A4, or Letter in US, Canada, Mexico and the Philippines; 2 cm margins; the title, then the author and last-edited date; our own footer, "Title · page n of m", with no web address. Pictures are fetched with the reader's session and embedded.
    - What a file can't hold is turned into something that reads on paper. Toggles print open and columns are stacked. Equations and Mermaid diagrams appear as their source. Embeds and live views become links. A chart becomes the table of its numbers. Buttons and AI prompts are left out.
    - "Print" opens the same PDF in a new tab, so nothing the browser adds appears on it.
    - Roboto has no emoji, so emoji are left out of PDFs; Word keeps them.

## Consequences

- New web dependencies, all MIT except as noted:
  - TipTap's table, drag handle (with node range), mention and emoji extensions (3.35.2)
  - mermaid and pdfmake (loaded only when used)
  - docx, loaded only when used
  - fflate
- New tables: `wiki_mentions` and `wiki_reminders` (V72), tenant-scoped with row-level security.
- New notification types: `wiki.mention` and `wiki.reminder`.
- Exported Markdown and HTML keep the new blocks as links or text. The HTML export doesn't embed uploaded pictures, which load only with a session.
