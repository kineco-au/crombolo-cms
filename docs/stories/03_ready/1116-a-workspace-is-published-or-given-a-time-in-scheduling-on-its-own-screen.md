# 1116 — A workspace is published or given a time in Scheduling, on its own screen

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want to publish a workspace now or set its time on the workspace's own screen, so that there is one place where a time is set and no dialog to get through.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboards 5 to 11.. The part of it for a time to unpublish is `1117`.

Today a workspace is published through a dialog, “Publish <name>?”, with *Go live: Now / At a scheduled time* (`workspace-go-live.js`, `workspace-go-live-model.js`, stories 788 to 790). The rules of a scheduled workspace stay as `docs/workspaces.md` has them: one time, read only while it waits, published on the rights of whoever set the time as they are then, up to an hour late and not later.

## Acceptance criteria

- [ ] The workspace's screen has a section named *Scheduling*, with a part named *Publish* that says what publishing does, such as “1 page goes live” or “3 pages go live, 1 comes down”, and offers *Now*, as it starts, or *At a time* with a date and a time.
- [ ] A workspace that only takes pages down has a part named *Unpublish* in its place, starting at *Now*, and says “1 page comes down”.
- [ ] The button reads *Publish* or *Unpublish* while nothing has a time, *Schedule* once something has, and *Send for approval*, with a note, where a workflow covers it.
- [ ] Once scheduled the section says the time and who set it, with *Change times* and *Unschedule*.
- [ ] What is in the way of publishing, and what must be agreed to first (stories 789 and 817), are shown and answered in the section.
- [ ] A time that was missed, one published late, and one whose setter may no longer publish, each say so in the section. Someone who may publish can take the last over with *Make it mine*.
- [ ] *Releases*, *Scheduled* lists every scheduled workspace with its time, what it does and who set it, in one list.
- [ ] The dialog “Publish <name>?” is gone, and nothing opens it. `tests/backoffice-dialogs.test.ts` passes.
- [ ] Words are short and in sentence case, with no hint text.
- [ ] A browser test publishes one workspace now and schedules another, changes its time and unschedules it.
- [ ] `crombolo workspace publish <name>`, with `--at`, and `crombolo workspace unschedule <name>` do what the section does, as they do now.
- [ ] No operation added, so nothing joins the pairs and sequences of `938`: publishing and scheduling a workspace are in them.
- [ ] Release notes.
