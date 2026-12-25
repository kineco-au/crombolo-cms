# 817 — A draft in Main does not stop a scheduled workspace unsaid

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.112.0
**Depends on:** 788, 789

## Story

As an editor who saves a page in Main, I want to be told when that stops a workspace that is scheduled, so
that a campaign does not fail to go live because of a draft I left.

## Context

Story `789` decided that a draft in Main is in nobody's way until it is published. But publishing a
workspace also publishes Main's unpublished changes to the same page, which has to be accepted
(`publishes-shared-draft`), and nobody is there to accept it at the scheduled time. So the draft does stop it.

Reproduced 2026-12-25, with Spring sale scheduled to change Home's *Body*:

1. An administrator saves Home in Main with a different *More*, a field the workspace never touches. Nothing is said.
2. At the next check the workspace is marked as unable to publish: "Publishing "Home" also publishes
   changes made to it in Main that were not published". Its scheduler is told.
3. If nobody acts, it is not published at its time.

The scheduler can see it coming. Whoever saved the draft, and could undo it, is told nothing.

## Decided

Maintainer, 2026-12-25: **whoever saves the draft is warned,** in the words publishing over a scheduled workspace
already uses ("Spring sale changes this on 4 January", *Save anyway*, *Cancel*), then allowed. Saved anyway, the
workspace still stops until someone settles it, and its scheduler is told, as now. Not chosen: publishing the
workspace without the draft, much larger; publishing the draft with it.

Taken as defaults, not asked:

- **Any draft of a page the workspace publishes is warned of,** in a field it changes or not: either stops it.
- **Once warned, the same person is not asked again** for that page and that workspace's time.
- **The site's own code** is let through and the scheduler told, as in `789`.

## Acceptance criteria

- [ ] Whoever saves a draft in Main that would stop a scheduled workspace knows it before leaving the page.
- [ ] It is told once for a page, not at every save.
- [ ] A language or a page the workspace does not publish is not warned of.
- [ ] `crombolo content update`, here and with `--profile`, says the same, with `--accept scheduled` to go ahead.
- [ ] A draft saved before the workspace was scheduled is still asked about as it is scheduled.
- [ ] Tests on SQLite and Postgres; `docs/workspaces.md`, "In the way"; release notes.
