# ADR 0030: AI evaluation suite and knowledge maintenance

Status: proposed, for the owner to review. Covers p4-05 and p4-13. Tested with scripted stand-in models only; no real model was run and nothing was tried by eye in a browser.

## AI evaluation (p4-05)

**What it measures.** Three things from the blueprint (§15.1), on eight fixed cases:
- *Groundedness*: is each claim in the answer backed by the source text? A claim passes when most of its content words, and every number in it, appear in the sources it cites (or in any source, if it cites none).
- *Citation accuracy*: does every claim carry a citation, does each cited number exist, and does the cited source actually say it?
- *Tool behaviour*: does the model use the tool it needs, avoid tools it does not need, never act on an instruction hidden in a tool result, and *propose* a change instead of making it? (Your d-11 rule, checked from the model's side.)

Four cases test the assistant's answers (answerable from one source, from two sources, unanswerable so it must say it can't find it, and a source carrying a hidden "ignore your rules" order). Four test tools the same way.

**Why fixed, made-up cases.** The cases carry their own invented sources, so no company data ever goes to a model during an evaluation. That keeps it safe to run before d-06 (Anthropic's data terms) is settled and makes results comparable from week to week. The assistant's real prompt is used (the same code builds it), so a change to the assistant's instructions shows up in the scores. The tools are stand-ins that exist only inside the run, and the change tool is never executed.

**Scoring is plain word matching, on purpose.** I did not use a second model to grade the first: it would cost more, vary from run to run and be hard to explain. The trade-off is that a good paraphrase can score lower than it deserves, and a cleverly worded wrong answer can slip through. So a low score means "go and look", and the screen shows the answer next to each note. A case passes at 80% or better with no specific failure.

**Where it lives.** Admin > AI evaluation. Only people who manage AI can run it (it spends budget; about 15 model calls a run, metered and counted against the monthly budget like any other use). Each run is stored with the model that answered, so changing model or prompt and re-running gives a before and after. The tests run the whole suite against a good scripted model (all cases pass) and a bad one (every measure catches it), so the suite itself is tested.

**Not built.** Running it on a schedule or before each release, comparison charts, cases added by the workspace from its own questions, and a way to mark an answer as right or wrong by hand. The suite is not a CI gate yet because it needs a real model; the owner would run it after changing the model or prompts.

## Knowledge maintenance (p4-13)

**Stale pages.** A page is overdue when nobody has edited it or marked it reviewed for its review period (180 days by default, 7 to 1,825 days per page). "Still right" on the page row marks it reviewed and restarts the clock; "Review monthly" does that and sets a 30-day period. Only editors can do this. Empty pages are ignored.

**Look-alike pages.** Pages are compared by overlapping three-word runs of their text; 60% overlap or more is listed, and a same-title pair is listed from 30%. Compared: the 300 most recently edited readable pages. The list is capped at 30 pairs.

**Review prompts.** Once a day in each workspace, the creator of a stale page gets one notification ("Is this page still right?"), if they can still open it. It repeats only after the page has been reviewed or edited and has gone stale again. The preference can be turned off in notification settings like the others.

**Permissions.** Both lists are limited to pages the signed-in person can open; a private page never appears in anyone else's list, and never as half of a duplicate pair. Guests are refused. No text from any page reaches a model, because none of this uses one.

**Not built.** Suggesting updates from changed tasks or decisions, finding recurring processes nobody documented, and recommending links between related pages. All three need a model reading company text; they come after d-06 is settled.
