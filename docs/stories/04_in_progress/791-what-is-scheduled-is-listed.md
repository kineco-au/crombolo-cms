# 791 — What is scheduled is listed

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 788, 790

## Story

As someone on a site's team, I want to see what is scheduled to go live and when, so that I know what is
coming and can change or stop it.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24.

Stories `788` and `790` let a workspace and a release wait for a time. Each says so on its own page.
Nothing shows them together.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **It is in the top-level *Releases* tab,** last in the row and always shown where workspaces are on.
   Shown only once a release exists or something is scheduled, and tabs on the Workspaces page, were
   offered and not chosen.
2. **A list by day.** A month calendar, and both with a switch, were offered and not chosen.

Taken as defaults, not asked:

- **The tab opens on what is coming:** first anything not published or that can't be, then what is
  scheduled, by day, then releases not scheduled yet.
- **A workspace scheduled alone is listed among the releases,** marked as a workspace.
- **A count on the tab** says how many can't be published or were not, of those the person may act on, as
  the Inbox's does. None, no count.
- **The number of changes each holds** is in the list. Its own page names them.
- ***Published* is a second list,** newest first: releases, and workspaces published by schedule. The
  Workspaces page goes on listing every published workspace.
- **Approved and waiting workspaces** in no release stay on the Workspaces page, which says so (story
  `787`).
- **Someone else's workspace** the person may not open is listed by whose it is (story `784`).

## Proposed

- **What is coming, soonest first,** each with its time, who scheduled it, and for a release its
  workspaces.
- **From the list,** for whoever may: open it, change its time, unschedule it, publish one that was not
  published, and publish or schedule a release that is ready. Scheduling from here was asked for by the
  maintainer, 2026-12-24.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 46. *Coming
up* has *Needs attention*, each day, then *Not scheduled*; *Published* is beside it. With nothing in it:
"Nothing is scheduled."

## Acceptance criteria

- [x] Every scheduled workspace and release is listed by day, soonest first, with its time in the person's
      own zone and who scheduled it.
- [x] A release shows its workspaces, and what each waits for where it is not ready.
- [x] One that can't be published, or was not at its time, is first, with the reason, and is in the count.
- [x] A release that is ready is scheduled from the list, with a date and a time, checked as story `789`
      checks. One still waiting offers neither *Schedule* nor *Publish*, and says what it waits for.
- [x] Changing a time, unscheduling and publishing from the list, for whoever may; nobody else is offered
      them.
- [x] A workspace the person may not see is listed by whose it is, and its name is in no answer they get.
- [x] It changes without a reload when something is scheduled, published or unscheduled elsewhere.
- [x] *Published* lists releases and what was published by schedule, newest first, in pages.
- [x] With nothing in it, it says so and offers *New release*.
- [x] **The command line:** `crombolo workspace list --scheduled` and `crombolo release list` answer the
      same, with `-o json`. No new command.
- [x] The back office is as drawn, with its words.
- [ ] A browser test, `docs/workspaces.md`, release notes.

## Notes

- The section itself comes with story `790`. This fills its first screen.
- The Inbox's section and its count (`inbox-count.js`) are the model for the tab.

## Implementation

How it works is in [`docs/workspaces.md`](../../workspaces.md#what-is-listed-story-791), "What is listed".

- **Rows:** no migration. `timed`, `byIds` and `changeCounts` in `workspaces.ts`, `publishedPage` in `workspace-releases.ts`,
  `published` in `changes.ts`, and `releasesChanged` in `cluster.ts`.
- **Server:** `releases-list.ts`, and `coming-up`, `stuck` and `published` in `release-routes.ts`.
- **Back office:** `releases-section.js`, `releases-model.js` and `releases-count.js`, whose count `inbox-count.js` puts on the tab.
- **Command line:** `release list` and `workspace list --scheduled`.
- **Tests:** `releases-list.test.ts`, `releases-model.test.ts`, `releases-cli.test.ts`, `releases-remote-cli.test.ts` (also `790`'s
  commands with `--profile`), `inbox.test.ts` and `browser/releases.browser.ts`.

Choices made where the story left them open:

- **The row of a release that waits** says for how many workspaces, as drawn. Which, and what for, is on its page.
- **A workspace not published at its time** offers *Publish* and *Change time*, as drawn. *Unschedule* is on its page.

Not shown yet, so not ticked: the browser test, which is written and has not been run.
