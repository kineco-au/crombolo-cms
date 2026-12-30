# 1116 — A workspace is published or given a time in Scheduling, on its own screen

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want to publish a workspace now or set its time on the workspace's own screen, so that there is one place where a time is set and no dialog to get through.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 5 to 11. The part of it for a time to unpublish is `1117`.

Today a workspace is published through a dialog, “Publish <name>?”, with *Go live: Now / At a scheduled time* (`workspace-go-live.js`, `workspace-go-live-model.js`, stories 788 to 790). The rules of a scheduled workspace stay as `docs/workspaces.md` has them: one time, read only while it waits, published on the rights of whoever set the time as they are then, up to an hour late and not later.

## Plan

**What is so today,** where it differs from the context above. Publishing is a view of the workspace's page (`view=publish`, `#merging` in `workspaces-page.js`), with the conflicts, what must be accepted and what it changes, and then the dialog. Sending is another (`view=send`, `workspace-request.js`). The dialog, `askPublish` and `askTime` in `workspace-go-live.js`, is opened from `workspaces-page.js` in two places, `workspace-request.js`, `workspace-switch.js` and, for a release, `release-parts.js`. So it isn't gone until a release has the section too.

1. **`crombolo-scheduling`,** in `workspace-scheduling.js` with a pure `-model.js`: which parts there are, what each says, what the button reads and what is in the way. It is built from the plan the publish view reads now (`publishLine`, `goLiveModel`, `pickedTime`).
2. **It stands on the workspace's page** under *What it changes*, and takes in the conflicts, *To accept* and what is settled with another scheduled workspace. The addresses `view=publish` and `view=send` lead to it, so links already sent still work.
3. **Where a workflow covers it,** the note and *Send for approval* are in the section, with who is asked. *Skip this approval* and *Publish without approval* stay for those who have them.
4. **Its states:** scheduled, missed (*Publish now*, *New time*), published late (its time beside when it was published), and a setter who may no longer publish. *Make it mine* sets the same time again as the person pressing it: `goLive.schedule` makes a time that person's already. No route is added.
5. **Everything that opened the dialog** goes to the section: the list's *Publish*, the switcher, an approved request. `askPublish`, `askTime`, `changeTime` and `publishReady` go.
6. **Releases, *Scheduled*** (`comingGroups`, `releases-model.js`) says what each does and who set it.

7. **A change with no workspace** (`1148`) has the same section on its own page (`1149`), so `crombolo-scheduling` is given what it is about, and takes nothing from the page it stands on.

**Settled here.** A change from another copy of the site keeps *Apply* and *Reject*, here until `1149` gives it a page. A workspace in a release says so in place of the section, as it is refused a time of its own today. The board gives “The site was down” as the cause of a late one. Nothing records the cause, so only the two times are said.

**Decided by the maintainer, 2026-12-30:** *Hold once approved* stays, as a third choice in *Publish* beside *Now* and a time, only where approval is needed. It is drawn on the board (artboard 5) and approved before it is built.

**Decided by the maintainer, 2026-12-30:** a release's page has the same section, with *Publish* alone: *Now* or a time. It has no *Unpublish*. It is drawn on the board and approved before it is built.

**Tests,** the first failing first: `workspace-scheduling-model.test.ts`; `workspace-go-live-model.test.ts`, `releases-model` and `workspace-request` tests changed; `backoffice-dialogs.test.ts`, with a check that the four functions are gone; the browser test, with `workspace-go-live`, `workspace-send`, `workspace-losses` and `releases` changed. No data is touched.

**What may break.** Nothing at an upgrade: a time set in 0.117.0 is read as it is. Two people on one workspace: the server's refusals stay, and the section reads the workspace again after one.

**Order and size.** L, not M: it takes in two views and the release's dialog. First, beside `1114`. `1115`, `1117`, `1118`, `1138` and `1149` stand on it.

**Design board approved by the maintainer, 2026-12-30** (version `1798644139-da0b`, https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW): “5 revised” in its three states, “8 revised”, and artboards 46 and 47 for a release, with *Hold once approved*. The board's files are its record: build from them.

## Acceptance criteria

- [x] Where a workflow covers the workspace, *Hold once approved* can be chosen in *Scheduling*: once approved it waits, and goes live when somebody who may publish it presses *Publish*. Where none does, it isn't offered. *Shown by:* `workspace-send.browser.ts`, the held one.
- [x] The workspace's screen has a section named *Scheduling*, with a part named *Publish* that says what publishing does, such as “1 page goes live” or “3 pages go live, 1 comes down”, and offers *Now*, as it starts, or *At a time* with a date and a time. *Shown by:* `workspace-scheduling-model.test.ts`; `workspace-go-live.browser.ts`.
- [x] A workspace that only takes pages down has a part named *Unpublish* in its place, starting at *Now*, and says “1 page comes down”. *Shown by:* `publishingDoes`, in the model's test.
- [x] The button reads *Publish* or *Unpublish* while nothing has a time, *Schedule* once something has, and *Send for approval*, with a note, where a workflow covers it. *Shown by:* `formButton`, in the model's test; `workspace-send.browser.ts`.
- [x] Once scheduled the section says the time and who set it, with *Change times* and *Unschedule*. *Shown by:* `workspace-go-live.browser.ts`.
- [x] What is in the way of publishing, and what must be agreed to first (stories 789 and 817), are shown and answered in the section. *Shown by:* `scheduled-clashes`, `workspace-losses`, `workspace-routes`, `workspace-linked` and `workspaces-languages` browser tests.
- [x] A time that was missed, one published late, and one whose setter may no longer publish, each say so in the section. Someone who may publish can take the last over with *Make it mine*. *Shown by:* `schedulingLines` and `schedulingButtons`, in the model's test. One published late says so in its summary, once published.
- [x] *Releases*, *Scheduled* lists every scheduled workspace with its time, what it does and who set it, in one list. *Shown by:* `releases-model.test.ts`; `releases.browser.ts`. Those waiting for approval aren't in it: see below.
- [x] A release's page has *Scheduling* with *Publish*, *Now* or a time, and no *Unpublish*, for whoever may publish it. *Shown by:* `releases.browser.ts`.
- [x] The dialog “Publish <name>?” is gone, and nothing opens it, for a workspace or a release. `tests/backoffice-dialogs.test.ts` passes. *Shown by:* `backoffice-dialogs.test.ts`.
- [x] Words are short and in sentence case, with no hint text. *Shown by:* the board's words, `SCHEDULING_WORDS`.
- [x] A browser test publishes one workspace now and schedules another, changes its time and unschedules it. *Shown by:* `workspace-go-live.browser.ts`, both tests.
- [x] `crombolo workspace publish <name>`, with `--at`, and `crombolo workspace unschedule <name>` do what the section does, as they do now. *Shown by:* nothing of the server or the command line is changed; `scheduled-clashes-cli.test.ts`.
- [x] No operation added, so nothing joins the pairs and sequences of `938`: publishing and scheduling a workspace are in them. *Shown by:* none is.
- [x] Release notes. *Shown by:* `docs/release-notes.md`, *Unreleased*.

## Implementation

**The failing tests first** (`52ecc47cd`): `workspace-scheduling-model.test.ts` found no such module, and the new test in `backoffice-dialogs.test.ts` found `crombolo-go-live-dialog` and the exported `askPublish`, `askTime`, `changeTime` and `publishReady`.

`crombolo-scheduling` is in `workspace-scheduling.js`, with its words and states in `workspace-scheduling-model.js`. It is given `workspace`, `release` or `published`, and `done`, which is told what was done; it doesn't move the person anywhere itself. `docs/workspaces.md` has how it works, under *Scheduling*. Nothing of the server, the API or the command line is changed.

**What the old dialogs said, and where it is now:**

| Said by | What | Now |
| --- | --- | --- |
| `askPublish` | what goes live, comes down, stays down or waits for its own time, and what else is changed | under *Publish* in the section |
| `askPublish` | a page under one that isn't live, as `LIVE_WORDS.arrives` | a callout at the head of the section |
| `askPublish` | an address nothing will answer | *To accept*, now ticked. It was said, and accepted by pressing *Publish* |
| `askPublish`, a release | what each workspace takes away, and what they do to each other | *To accept*, ticked |
| `askPublish`, a release | how many workspaces and changes | the list of workspaces above the section |
| `askPublish` | an order replaced, and other notes | *To know* |
| `askPublish`, `askTime` | *Now* or a time, its zone, and *Pick a time in the future.* | in *Publish* |
| `changeTime` | the time as it is, to be changed | *Change times*, or *Change time* for a release |
| `publishReady` | *Publish*, or a time, for one held or missed | *Publish* and *Schedule*, or *Publish now* and *New time* |
| `scheduled-prompt.js` | a change scheduled that this is in the way of; conflicts with one scheduled before | in the section, with *Publish anyway* or *Schedule anyway*, or each conflict's choices |

A refusal from the server is said in the section, which then reads the workspace again. What was ticked stays ticked only while it is asked as it was.

**Choices.**

- *View all changes* keeps what the publish view showed of each change, before and after, to read only.
- *Publish* and *Change time* in a list open the page at the section; *Unschedule* is done from the list.
- *Releases* has *Releases* beside *Scheduled* and *Published*, as those with no time need a place once *Scheduled* is one list.
- One that is approved and held has *Schedule* beside *Publish*, as its dialog had.

**Not as on the board.** *Scheduled* there also has workspaces still waiting for approval with a time asked for, and counts by kind such as “1 page unpublished”. The list the server gives has neither, and `crombolo release list` reads the same rows, so it has only what is scheduled, with its number of changes.

No operation is added, so nothing joins the pairs of `938`. No migration.
