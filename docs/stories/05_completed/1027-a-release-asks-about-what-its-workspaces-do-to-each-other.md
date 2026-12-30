# 1027 — A release asks about what its workspaces do to each other

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a publisher, I want a release to ask me about what its workspaces change of each other’s, so that I can agree to it there and publish them together.

## Context

Found while `967` was built, 2026-12-29. The first two are from reading the code, and the third is shown by the pair of two orders in `tests/published-together.test.ts`. Reproduce each first, and say so where one doesn’t hold.

Since `967` a workspace in a release is held to everything it would be asked if it were published after the others. What it would be asked about is weighed against Main as it is before the release (`packages/server/src/workspace-acceptance.ts`), so what comes of the others isn’t in the list to tick.

- **Two workspaces with different times for one page** are refused in the release. The command line can accept it, and publishing one first works, but the release’s own list doesn’t offer it. The same goes for the other things a publish alone asks about.
- **Blocks changed in different languages of one field** are refused together, though they are merged one after the other (`betweenThem` in `packages/content/src/workspace-merge-run.ts`, `mergedField`).
- **Two orders of the same pages:** the last one stands, together or one after the other, and nothing says so.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] What a workspace in a release would be asked about after those before it is in the release’s list to accept, naming both, on the screen and in `crombolo release`. It uses the list that is there: no new screen.
- [x] Agreed to as a release is scheduled, it holds at its time, as `969` has it.
- [x] Blocks changed in different languages of one field are published together as they are one after the other.
- [x] An order replaced by another workspace’s is said before it is published, together and one after the other.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**All three hold.** `tests/release-asks-about-each-other.test.ts` failed in five of its seven tests before anything was changed; the two that passed are the controls. An eighth, for workspaces approved before the release, was written with the fix.

**The list to accept.** `runWorkspaceMerge` stopped at the first workspace with something unaccepted. Trying out several together, it now goes on past what can be accepted, and gathers what a workspace is asked only because of those before it (`inTurn`): findings, times and files that are not in its plan alone, or that take more than they do alone. What can’t be accepted still stops it. A real publish stops where it did.
`releases.ts` turns that into the same rows as a workspace’s own (`lossesOf`), titled *In "Sale", once "Spring" is published: …*, and answers them as `toAccept`. They go only to someone who may open every workspace in the release, as each title names two.
The *Publish* and *Schedule* dialogs try the release out as they open and add those rows to the list they have. No new screen. One tick stands for two rows that are accepted by the same id, and then says both.

**At its time.** What was agreed to was kept for each workspace by what it loses alone, so what comes of the others was dropped and the release stopped. It is kept now with the workspace it is asked of. What was accepted as a release was scheduled also counts for a workspace that was approved before.

**Blocks in different languages** are merged by the same `mergedField` in `betweenThem` and, within a release, in `clashesBetween`. Two workspaces scheduled apart are still asked: a scheduled one is held against each write to Main by its whole fields, so what is settled there is what lets the second go live.

**Orders.** Main’s order now is compared with the order as the workspace opened and as the workspace has it, for the items it ordered that are still there (`1071`). It is said and not asked: asking would refuse publishes that go through today. An item somebody may not open isn’t named.

**Tests:** the file above, `tests/published-together-cli.test.ts` for `crombolo release publish`, `tests/scheduled-clash.test.ts`, `tests/releases-model.test.ts`, and `tests/browser/releases.browser.ts` for the dialog.

**Operations of `938`:** none is added. What publishing together refuses and lets through is as it was for every pair in `tests/published-together.test.ts`; blocks in different languages go through together as they did one after the other, which is the rule the pairs hold already. The operations have no blocks in two languages, so nothing joins them.
