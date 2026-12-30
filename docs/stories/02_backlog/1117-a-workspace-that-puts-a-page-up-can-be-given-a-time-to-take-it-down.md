# 1117 — A workspace that puts a page up can be given a time to take it down

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1116

## Story

As an editor, I want to say when an offer page goes live and when it comes down in one go, so that I don't have to come back on the last day to take it down.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 5 to 7 and 10.

**Decided by the maintainer, 2026-12-30:** a time to unpublish takes down what the workspace put up. It does not undo the workspace: what it edited on pages already live is left. It is not asked for unless wanted: *Publish* starts at *Now* and *Unpublish* at *No time*.

A workspace still has one time of its own. The page it takes down isn't in Main until the first is published, so the second workspace is made then.

## Acceptance criteria

- [ ] *Scheduling* has a part named *Unpublish* where the workspace puts at least one page up, new or brought back, and not otherwise. It offers *No time*, as it starts, or *At a time*.
- [ ] The time to unpublish is after the time to publish, and after now. One that isn't is refused, saying so.
- [ ] When the workspace is published, now or at its time, a second workspace is made, named after the first with “, until” added. It takes down, in each language, the pages the first put up, and is scheduled for the second time by whoever set it.
- [ ] From then on the second is a scheduled workspace like any other: its time can be changed, it can be unscheduled or published early, and it is published on the rights of whoever set it as they are then.
- [ ] What the first workspace edited on pages that were already live is as the first left it after the second is published.
- [ ] A page the first put up that was deleted, or taken down, before the second time is passed over, and the second says so. An edit of the page in between is not in the way of taking it down.
- [ ] *Unschedule* on the first, before it is published, takes both times off. A first workspace that isn't published, missed or discarded, leaves no second.
- [ ] Where a workflow covers the page, both times are shown when it is sent, one approval is for both, and the second is published without a second approval.
- [ ] While the first waits, its row in *Releases*, *Scheduled* says until when. Once it is published the second has a row of its own.
- [ ] `crombolo workspace publish <name> --until <time>`, alone or with `--at`, does the same, and `crombolo workspace status` says both times.
- [ ] A workspace published with a time to unpublish joins the pairs and sequences of `938`, on one site and with the second site of `1049`.
- [ ] Tested on SQLite and Postgres, and a browser test sets both times and finds both rows.
- [ ] Release notes, and `bun run generate`.
