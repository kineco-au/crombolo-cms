# 1117 — A workspace that puts a page up can be given a time to take it down

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1116, 1148

## Story

As an editor, I want to say when an offer page goes live and when it comes down in one go, so that I don't have to come back on the last day to take it down.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 5 to 7 and 10.

**Decided by the maintainer, 2026-12-30:** a time to unpublish takes down what the workspace put up. It does not undo the workspace: what it edited on pages already live is left. It is not asked for unless wanted: *Publish* starts at *Now* and *Unpublish* at *No time*.

A workspace still has one time of its own. The page it takes down isn't in Main until the first is published, so the second workspace is made then.

## Plan

**What is so today.** A workspace has one time, in the `go_live_*` columns of `workspace` (`workspace-go-live.ts` in the data package). A scheduled one that takes a page down is already in nobody's way when the page is edited, or down before its time (`movedOn`, `scheduled-in-main.ts`; `liveness`, `workspace-merge.ts`). One whose page was deleted is stopped, and that is what must change.

1. **Kept.** A migration of `0.118.0` adds to `workspace` the second time, who set it, and what the publish put up; and the second time to `workspace_request`, for one sent. `NONE` clears it, so *Unschedule* and a discard take off both, as does adding the workspace to a release.
2. **Set.** `goLive.schedule` and the publish route take `until`. It is refused where it isn't after now and after `at`, where nothing is put up, and where the person may not unpublish those pages.
3. **At the publish,** on its transaction (`closing`), each page and language that was not live and now is, is written on the first workspace.
4. **After it commits,** the second is made from that: “<name>, until”, a change with no workspace (`1148`), owned by whoever set the time, its take-downs written by the same operation as *Unpublish* in a workspace, then scheduled. It is marked as made by the first, so it is made once. Where a server stops in between, the timer of any server makes it, as it finishes `unsettled` ones now.
5. **Passed over.** For a workspace so marked, `wrongWith` and the publish leave out a page that has been deleted or binned, and its page says which.
6. **Approval.** The second carries the first's request as its approval, and `comeToCover` accepts it for the take-downs alone. Nothing can be added to it while it has no workspace. Once *Edit in workspace* has made it one, it is sent for approval as usual.
7. **Seen:** the part in `crombolo-scheduling`, the row in *Releases*, `--until`, and `workspace status`. The second is among the changes and not the workspaces, and `crombolo changes <id>` says its time.

**Decided by the maintainer, 2026-12-30:** a workspace held once approved (`1116`) can carry a time to take its pages down. When somebody presses *Publish*, a time that has passed is refused, and they are asked for another or for none; changing it then asks for no new approval where it only moves later or is taken off.

**Settled here.** Pages only, not Library items. A second time already past when a late first is published is still set, and takes the pages down at the next run of the timer, up to the hour a late one is allowed. After that it is *Not published*, and says so.

**Tests,** the first failing first, on both databases: `workspace-until.test.ts` (a new page, one brought back, one language of two, an edit left alone, a page deleted, a stop between the two, two servers making it at once); `workspace-go-live-cli.test.ts`; the pairs, sequences and second site; the browser test.

**What may break.** A server of 0.117.0 beside one of 0.118.0 publishes the first and knows nothing of the second time. The timer of 0.118.0 finds a published workspace with a second time and nothing written of what it put up, and tells whoever set it in their inbox. Nothing is taken down by a guess.

**Order and size.** L, not M: a migration, the timer, the approval and the sequences. After `1116` and `1148`, before `1118`. `1122` makes its workspaces for a page with both times from this.

**Kept small on purpose:** `docs/proposals/less-to-keep-in-step.md` proposes that only a release has a time. Put the second time in one place that a workspace and a release both use, not in a copy for each.

## Acceptance criteria

- [ ] A workspace sent with *Hold once approved* and a time to come down keeps that time through its approval. Published before it, the pages come down at it. Published after it, the publish is refused until the time is changed or taken off.
- [ ] *Scheduling* has a part named *Unpublish* where the workspace puts at least one page up, new or brought back, and not otherwise. It offers *No time*, as it starts, or *At a time*.
- [ ] The time to unpublish is after the time to publish, and after now. One that isn't is refused, saying so.
- [ ] When the workspace is published, now or at its time, a second change is made, with no workspace (`1148`), named after the first with “, until” added. It takes down, in each language, the pages the first put up, and is scheduled for the second time by whoever set it.
- [ ] From then on the second is a scheduled change like any other: its time can be changed, it can be unscheduled or published early, and it is published on the rights of whoever set it as they are then.
- [ ] What the first workspace edited on pages that were already live is as the first left it after the second is published.
- [ ] A page the first put up that was deleted, or taken down, before the second time is passed over, and the second says so. An edit of the page in between is not in the way of taking it down.
- [ ] *Unschedule* on the first, before it is published, takes both times off. A first workspace that isn't published, missed or discarded, leaves no second.
- [ ] Where a workflow covers the page, both times are shown when it is sent, one approval is for both, and the second is published without a second approval.
- [ ] While the first waits, its row in *Releases*, *Scheduled* says until when. Once it is published the second has a row of its own.
- [ ] `crombolo workspace publish <name> --until <time>`, alone or with `--at`, does the same, and `crombolo workspace status` says both times.
- [ ] A workspace published with a time to unpublish joins the pairs and sequences of `938`, on one site and with the second site of `1049`.
- [ ] Tested on SQLite and Postgres, and a browser test sets both times and finds both rows.
- [ ] Release notes, and `bun run generate`.
