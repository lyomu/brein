# ADR 0027: Context engine, and your Phase 4 decisions

Status: proposed, for the owner to review. Covers p4-02 (context engine). Tested with a stand-in model; not tried by eye in a browser. Until d-06 (Anthropic's data terms) is settled, only demo data may go through the AI.

## Decisions you gave (recorded here so they are not lost)

- **Agents (d-11):** read and draft only. Anything that changes data needs a human to approve it first. This shapes p4-06 to p4-08.
- **AI budget (d-12):** one workspace budget, warn only. The hard stop stays off unless a manager turns it on. No per-agent limits for now. **Changed by the owner on 2026-12-29:** monthly money limits per person and per agent are allowed, on top of the workspace budget. Reaching one stops AI for that person or agent. Managers see their own team's AI spending, read-only. One setting decides whether guests may use AI, and it starts on. Not built yet; the proposed design is in [the ClickUp comparison](../clickup-comparison.md).
- **What may feed the AI:** company memory, meeting transcripts, and tasks and projects (as well as the wiki and people the assistant already used). **Chat messages are not a source.**
- **Chat files:** move to MinIO later (adds an S3 client dependency). Not done yet.
- **Memory:** only managers write workspace-wide entries; no default expiry.
- **Transcription:** self-hosted Whisper, transcripts deleted after 90 days. Not built yet.
- **Guests:** no chat access.
- **Integrations:** stay on stand-in testing until you create the OAuth apps.

## What was decided for the context engine

**One place decides what the AI is shown.** Before, the assistant asked search directly. Now it asks the context engine, which gathers from five places: wiki pages and people (search, as before), company memory, projects, tasks, and meeting transcripts. The assistant builds its prompt from whatever the engine returns, and nothing else.

**Each source is asked through its own permission check.** Memory shows only entries the asker may read (workspace, their team, or their own). Tasks and projects follow project access, so a task in a project the asker cannot open is never read. A transcript is shown only to someone who was invited to the meeting, and only while every attendee has agreed; taking agreement back erases the transcript, so it disappears from the AI too. The engine refuses to run for anyone but the signed-in person.

**Relationship-aware, in a simple way.** Each item carries a line saying how it connects: a task says which project it belongs to, who has it and whether something blocks it; a memory says who recorded it and for which team; a project says how far along it is. The model sees this next to the text and can cite it. We do not yet follow links more than one step (for example from a decision to its meeting to the tasks that followed).

**Matching is by words, not meaning, outside the wiki.** Questions are cut into meaningful words (filler dropped) and matched against memory, task and project text, and transcripts. Wiki and people keep using meaning-based search when it is set up. Task, memory and transcript matching can therefore miss a paraphrase.

**Limits.** At most 10 items go into one prompt (search 5, memory 3, projects 2, tasks 3, transcripts 2, trimmed to 10). Text from a transcript is shortened to a stretch around the first matching word, or its summary.

## Consequences

- The model call itself is unchanged: it still goes through the AI gateway, and the sources are still passed as data with the instruction to ignore anything written inside them.
- Chat stays out until you decide otherwise; adding it later is one new source with a "channels the asker can read" check.
- No ranking across sources yet: search results come first, then memory, projects, tasks, transcripts.
- The agent runtime (p4-06) will reuse the engine with the agent owner's permissions.
