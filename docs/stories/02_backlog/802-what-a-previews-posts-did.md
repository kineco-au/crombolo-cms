# 802 — What a preview's posts did

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 800

## Story

As a developer, I want to see what each form and action in a preview was sent and what it answered, so that I can find why a post was refused without reading the log.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

A preview's posts are intercepted. The page a post returns to lists what was held back, and a
workspace's *Temporary records* tab keeps what was made. What was sent, what the action answered and
which fields it refused are shown nowhere.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **Where it is kept.** Recommended: with the report (story `799`, decision 3), for as long as the
   preview is open, and that person's own.

## Proposed

- **Each post from this preview,** newest first: the form or action, what was sent, what it answered
  (accepted, refused and for which fields, a redirect), what was intercepted and not performed, the
  temporary records it made and any job it queued.
- **An e-mail held back** has *See the email*, as today.
- **What is never shown elsewhere is not shown here:** a field whose name ends in `password` is left
  out (story 742), and an answer to a sensitive field reads *Withheld* without the permission to see it
  (story 744).

## Design

Drawn 2026-12-24, not yet approved: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 51.
It is approved by the maintainer before it is built. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] A post made in the preview is listed with what was sent, what it answered, the fields it
      refused, what was intercepted, the temporary records it made and any job it queued.
- [ ] A password is never listed, and a sensitive answer reads *Withheld* to someone without the
      permission, in the panel, the endpoint's answer and the command.
- [ ] One person's posts are not shown to another, and are gone when the report's time is up.
- [ ] A post on a site with several servers is listed whichever server took it.
- [ ] **The command line:** `crombolo content inspect <page> --activity` lists what the newest
      preview of it did. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/actions.md`, release notes.
