# ADR 0042: Workflows as versioned graphs, with waits and schedules

Status: Accepted (owner, 2026-12-24). Extends ADR 0023.

## Context

A workflow was a trigger, one list of conditions and a straight list of actions. It could not branch, wait or run on a schedule, and editing a rule changed it under runs that were paused at an approval.

## Decisions

1. **A graph of steps.** Four kinds of step: a *condition* (all or any of its checks) goes on by *yes* or *no*; an *action* (notify, webhook, or one added by another module) and a *wait* go on by *next*; an *approval* goes on by *next* when approved or *rejected* when not. An arrow that leads nowhere ends the run. Rejected with no arrow ends the run as rejected, as before.
2. **No loops.** A graph with a loop, a step cut off from the first step, or an arrow to a missing step can be saved as a draft but never published. A graph has at most 50 steps and a run takes at most 100.
3. **Versions.** Each workflow has at most one draft and one published version; earlier ones are kept as retired. Publishing makes new runs use the draft. A run keeps the version it started with until it ends, so a change never alters a run that is waiting. Any earlier version can be copied back into the draft.
4. **Old rules carry on unchanged.** A rule from before graphs is read as a check followed by its actions, with fixed step ids, until it is first changed; then that shape is saved as version 1. A run paused at an approval before the change finds its place by those ids. The old create and update shapes still work.
5. **Waits** last one minute to 30 days. The run is saved with the step to resume at and the time to wake.
6. **Schedules:** daily, weekly or monthly at a time of day, in a time zone stored with the workflow (there is no workspace time zone yet). A time that a clock change skips runs at the first moment that exists. Times missed while the system was down run once, not once each.
7. **Never twice.** A scheduled time is claimed in the database (one run per workflow and time), so several API instances can run the worker safely. A woken run is claimed the same way.
8. **Whose rights.** Actions still run with the rights of the person who caused the trigger. A scheduled run uses the manager who last published it; if they no longer manage the workspace or have left, the time is recorded as failed with the reason. Waits resume as the person the run started for.
9. **The editor** has a canvas (`@xyflow/react`, the one new dependency) and a list of the same steps that works by keyboard and screen reader. Both edit the same graph and save to the draft.

## Consequences

- New worker `AutomationWorker`, every minute; `AUTOMATION_WORKER_ENABLED=false` turns it off.
- A webhook-triggered workflow still has no person behind it, so actions that need one (making a task) refuse, as before.
