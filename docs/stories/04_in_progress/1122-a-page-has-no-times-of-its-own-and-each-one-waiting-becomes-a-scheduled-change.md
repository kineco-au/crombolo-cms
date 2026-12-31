# 1122 — A page has no times of its own, and each one waiting becomes a scheduled change

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1116, 1117, 1121, 1148

## Story

As an editor, I want what I had scheduled to still happen after the upgrade, and one way to schedule from then on, so that a time is never set in two places that can disagree.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 10 to 12.

**Decided by the maintainer, 2026-12-30:** both *publish at* and *unpublish at* go from pages. At the upgrade each time waiting becomes a workspace scheduled for that time. Since `1148` that is a change with no workspace, as nobody works in it: below, “workspace” is the row that holds it.

A page has times in Main and in a workspace today (the `workspace_schedule` table), with a job that keeps them. A fault of theirs between two sites goes with them, found by the random sequences on 2026-12-30 and left unfixed in 0.117.0 by the maintainer's decision that day, its release notes saying so:

- `mixed`: `Main: bin About`, `Main: time About`. The time never reaches the other site (seeds 545387363, 777383775).
- `mixed`: `Main: time Old`, `Main: delete Old`, `Main: undo step 2`. The other site keeps the time, so the page would come down there and not here (seed 933385643).

## Plan

**What is so today.** Times are rows of `content_schedule`, for pages **and Library items**, read by `runScheduledPublishing` every minute (`packages/server/src/jobs.ts`). This story is of both. No row says who set it: only a change that carried it, or the audit log, does. Setting one in a workspace has been refused since `788`, so only times set there before that remain. A workspace's own time is the `go_live_*` columns, and its timer (`workspace-go-live.ts`) has the rule of the hour.

1. **In `settleMain` (`1121`), before the drafts,** each item in a transaction of its own: its times are read and deleted, and a change with no workspace is made, *About*, by `1148`'s helper.
   - *Publish at:* it holds the draft, or brings the item back where it is down. *Unpublish at:* it takes the item down. Languages with different times get a workspace for each.
   - *Both,* on an item that is down: one workspace with `1117`'s second time. On one that is live, `1117` has no second time, as nothing is put up: two workspaces, the second taking it down.
   - It is scheduled by writing the time, the person, `holds` and `main` as `goLive.schedule` does, without its refusals. What is wrong is then found by the check that runs every few minutes, and told as for any other: a person who may no longer publish, or another scheduled workspace that changes the same page.
   - A page a workflow covers goes live without approval, as its time does today, as long as it is as the upgrade made it. Once *Edit in workspace* has made it a workspace, it is sent like any other.
2. **Past times:** the timer's rule as it is. Up to an hour late it is published; later it is *Not published*, and says so.
3. **Taken out:** `setSchedule` and what calls it, `runScheduledPublishing`, `SCHEDULE_THE_WORKSPACE`, the times in `workspace-merge*.ts`, `change-transfer.ts`, `language-removal.ts`, `kept-limits.ts` and `later-runs.ts`, the `schedule` action of `publishing.ts`, the fields and `publishSchedules` with a time. The API answers 409: *A page has no time of its own. Schedule the workspace.* An export holds no times.
4. **The two tables stay,** empty, until a later release: dropping them is a contract, and a 0.117.0 server beside this one reads them. What it writes there is moved once it is gone.
5. **`takeTimes`** (`packages/transfer/src/import.ts`) goes. A time in a file that has passed is never acted on, and the import's report lists each it left out with its page. One still to come is left out and listed too, as decided below.
6. **`content unschedule`** is refused with the sentence, by `1120`'s `goneFlags` way. The two sequences in the context go with the operation `time` of `operation-mixed.ts`.

**Decided by the maintainer, 2026-12-30:** a time set on a page in a workspace that nobody has published yet, which is one set before 0.111.0 (`788`), is taken off at the upgrade. The workspace's owner gets a notice naming the page and the time, so that they can give the workspace that time. Nothing goes live by it. Where the owner has left, whoever the workspace was handed to is told, or else the administrators.

**Decided by the maintainer, 2026-12-30:** a time still to come, in a change from a site on 0.117.0 or in a file, is left out, and the report lists it with its page: *“Offers” was to go live on 1 March. Schedule this change to keep that time.* The page comes in as it would without it.

**Tests,** the first failing first, on both databases: `tests/times-settled.test.ts` (each kind, both on a page down and on one live, languages apart, a Library item, an hour and a day late, a setter deleted, one covered, a clash with a scheduled workspace, stopped partway); `import` with a passed time each way; the refusals; `954`'s site.

**What may break.** The server must be running at the time, as today. Two servers: the older one may meet a time in the minute before the move, under the same lock, and then there is nothing to move.

**Order and size.** L, not M. After `1117`, `1121` and `1148`; `1117`'s second time must be kept for a Library item too, though its screen offers it for pages alone.

## Acceptance criteria

- [x] No page has a time: the fields are gone from the back office in Main and in a workspace, the API refuses them saying where a time is set now, and the job that kept them is gone. *Seen in:* The requests with a `schedule` answer 409 (`tests/publishing.test.ts`, `content-editing`, `elements`, `workspace-go-live`), `scheduledPublishDate` is always null, and `runScheduledPublishing` is deleted.
- [x] `crombolo content unschedule` is gone, and says to use `crombolo workspace unschedule`. *Seen in:* `tests/content-pages.test.ts`, and through a remote in `tests/remote-content.test.ts`.
- [x] The upgrade makes, for each time waiting on a page or a Library item, a change with no workspace (`1148`) scheduled for that time, named after it, once however often it is stopped and run again. *Seen in:* `tests/times-settled.test.ts`: each kind, a Library item, languages apart, and *is moved once however often it is stopped and run again*.
- [x] A time to publish takes the page's draft with it. A time to unpublish takes the page down. A page with both gets one change with a time to unpublish (`1117`), or, where it is live already, a second change that takes it down. *Seen in:* `tests/times-settled.test.ts`.
- [x] Each is scheduled by whoever set the time where that is recorded, and otherwise by whoever saved the page last. Where that person may no longer publish, the change says so on its page and can be taken over (`1116`, `1149`). *Seen in:* `tests/times-settled.test.ts`: set by the last who saved it, and by someone who has left, taken over by an administrator.
- [x] A time already past when the upgrade runs is kept to the rule of a scheduled workspace: up to an hour late it is published, later it is not and says so. *Seen in:* `tests/times-settled.test.ts`: *up to an hour ago is published late, and one before that is not and says so*.
- [x] A time set on a page in a workspace is taken off, once, and the workspace's owner is told the page and the time. The page doesn't go live by it. `crombolo upgrade check` lists each, with its workspace, before the upgrade, and the release notes say so. *Seen in:* `tests/times-settled.test.ts`: *is taken off once, its owner told, and nothing goes live by it*. `tests/main-settled-cli.test.ts` has what `upgrade check` lists, and the release notes say so.
- [x] Each person who had times is told once, with their drafts (`1121`). *Seen in:* `tests/times-settled.test.ts`, *is told of once, with the drafts*, and `tests/browser/drafts-moved.browser.ts`.
- [x] `crombolo upgrade check` says how many times become scheduled changes. *Seen in:* `tests/main-settled-cli.test.ts`: `upgrade check` and `upgrade --plan`, in `drafts.scheduled`.
- [x] The trial of an upgraded site (`954`) has a page with each kind of time, and one with both. *Seen in:* `leaveTimes` and `timesMoved` (`scripts/lived-in-site.ts`, `scripts/release-lived-in.ts`). Written and type-checked. The trial itself is run at the end of the release.
- [x] No operation added: setting and clearing a page's time are taken out of the pairs and sequences of `938`, with the kept sequences that used them. *Seen in:* `time` is out of `operation-mixed.ts`, with the kept sequences that used it.
- [x] Release notes, heading *Upgrading*: where a page's times went, and that a site passing changes to another sees a scheduled page go live there once the change is carried over, not at the same minute. `bun run generate`. *Seen in:* `docs/release-notes.md`.
- [x] A time still to come, in a file or in a change from a site on 0.117.0, is left out, and the report names its page and the time, from the back office and the command line. *Seen in:* `tests/workspace-from-another-site.test.ts` for a change, `tests/content-import.test.ts` for a file. The back office shows it where the import's answer is shown.
- [x] A time in an imported file is never acted on because it has passed: today an import without `--publish` writes a passed *publish at* as it is and the scheduler publishes the page at its next look, and a passed *unpublish at* takes a live page down (found by a review, 2026-12-30; `takeTimes`, `packages/transfer/src/import.ts`). The import says which times it left out. *Seen in:* `tests/content-import.test.ts`, passed and to come, and `timesLeft` in the answer.

## Implementation

- **The upgrade:** `packages/server/src/times-settled.ts`, called by `settleMain` item by item, in the transaction that settles the item's draft. The rows are read and deleted by `packages/data/src/repositories/page-times.ts`. `docs/workspaces.md`, "Times moved at the upgrade".
- **Told:** the dialog of `1121` lists the scheduled changes too. A time taken off is a notice of the kind `time-removed`, which the Inbox shows with its page and time.
- **Refused:** *A page has no time of its own. Schedule the workspace.*, from the Management API, the publishing request, the remote protocol and the command line. `schedule()` of `@crombolo/crombolo/publishing` is still there, as a site's code may import it, and is refused.
- **Left out of a file or a change:** `packages/transfer/src/times-left.ts` has the words, and the import answers `timesLeft`.
- **No migration.** The two tables stay, empty. `moved_from_main` of `184` holds what a change was made of.

What the plan didn't settle, and was done:

- A time that would do nothing makes no change: one to publish what is live with no draft, or to unpublish what is down.
- An item in the recycle bin, or one that lacks what it needs to go live, has its time taken off, and whoever set it, or the administrators, are told.
- An item with a time to unpublish before its time to publish gets two changes.
- A workspace already approved or scheduled whose page loses its time counts as changed since, and is asked about again.
- Undoing or reverting an older change puts no time back.

**Left for `1125`:** the guide *Content transfer* and the walkthrough *Go back, and plan ahead*, English and Spanish, still say to schedule a page. `1125` has the maintainer approve those words first. The picture `publish-options.jpg` shows the old menu.

**Left for `1119`,** as `1114` says: `publishing.browser.ts` types in Main and stops there, so its new steps, a time refused, haven't been reached.
