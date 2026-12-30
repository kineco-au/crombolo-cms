# 1122 — A page has no times of its own, and each one waiting becomes a scheduled workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1116, 1117, 1121

## Story

As an editor, I want what I had scheduled to still happen after the upgrade, and one way to schedule from then on, so that a time is never set in two places that can disagree.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 10 to 12.

**Decided by the maintainer, 2026-12-30:** both *publish at* and *unpublish at* go from pages. At the upgrade each time waiting becomes a workspace scheduled for that time.

A page has times in Main and in a workspace today (the `workspace_schedule` table), with a job that keeps them. A fault of theirs between two sites goes with them, found by the random sequences on 2026-12-30 and left unfixed in 0.117.0 by the maintainer's decision that day, its release notes saying so:

- `mixed`: `Main: bin About`, `Main: time About`. The time never reaches the other site (seeds 545387363, 777383775).
- `mixed`: `Main: time Old`, `Main: delete Old`, `Main: undo step 2`. The other site keeps the time, so the page would come down there and not here (seed 933385643).

## Acceptance criteria

- [ ] No page has a time: the fields are gone from the back office in Main and in a workspace, the API refuses them saying where a time is set now, and the job that kept them is gone.
- [ ] `crombolo content unschedule` is gone, and says to use `crombolo workspace unschedule`.
- [ ] A migration with `release: '0.118.0'` makes, for each time waiting, a workspace scheduled for that time, named after its page. It is undone wherever the tests rewind one.
- [ ] A time to publish takes the page's draft with it. A time to unpublish takes the page down. A page with both gets one workspace with a time to unpublish (`1117`).
- [ ] Each is scheduled by whoever set the time where that is recorded, and otherwise by whoever saved the page last. Where that person may no longer publish, the workspace says so and can be taken over (`1116`).
- [ ] A time already past when the upgrade runs is kept to the rule of a scheduled workspace: up to an hour late it is published, later it is not and says so.
- [ ] A time set on a page in a workspace becomes a workspace of its own the same way, and the release notes say so.
- [ ] Each person who had times is told once, with their drafts (`1121`).
- [ ] `crombolo upgrade --dry-run` says how many times become workspaces.
- [ ] The trial of an upgraded site (`954`) has a page with each kind of time, and one with both.
- [ ] No operation added: setting and clearing a page's time are taken out of the pairs and sequences of `938`, with the kept sequences that used them.
- [ ] Release notes, heading *Upgrading*: where a page's times went, and that a site passing changes to another sees a scheduled page go live there once the change is carried over, not at the same minute. `bun run generate`.
- [ ] A time in an imported file is never acted on because it has passed: today an import without `--publish` writes a passed *publish at* as it is and the scheduler publishes the page at its next look, and a passed *unpublish at* takes a live page down (found by a review, 2026-12-30; `takeTimes`, `packages/transfer/src/import.ts`). The import says which times it left out.
