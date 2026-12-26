# 860 — A server behind its database refuses a staging, rather than making a conflict of it

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.115.0
**Depends on:** —

## Story

As someone whose change is staged on a site just as it is being upgraded, I want to be told to try again, so that I am not asked
to settle a conflict that isn't there.

## Context

Reported on 2026-12-26 by people who host Crombolo, from 0.113.0 on Postgres. A whole site was imported by a separate process while
a server went on running. A change with one new page, staged on that server a minute later, came back as a conflict: *"…" could not
be made here*. Nothing on the site conflicted, and nothing in the log said why.

Read in the code, not reproduced yet. A server whose definitions are older than the database's refuses every page write
(`WriteRejectedError`, `packages/data/src/schema-state.ts`), and so does one whose editing is paused (`WritesPausedError`). In
`change-transfer.ts` the `catch` round `stagePage` makes a conflict of any error, and logs it only when staging again.
`stageTogether` hides one in the same way.

## Decisions

Taken as defaults, not asked:

- Refused with a 503 and a code of its own for each: `server-behind`, for one to try again shortly, and `editing-paused`, which
  gives the reason the pause was given. The command line already ends a 503 as `unavailable`, which is for trying again.
- Other content writes on such a server go on answering 409, as they do now.
- The command line does not try again by itself: whoever runs it, or their script, does.

## Acceptance criteria

- [ ] A test shows it first: a page staged on a server behind its database comes back as a conflict.
- [ ] Staging on a server that is behind, or whose editing is paused, is refused as that before anything is made: by a push, a
      staging from CI, a staging again, a linked workspace and an extension's install.
- [ ] One that falls behind, or is paused, part way is refused the same, and leaves no workspace, page or file behind. A workspace
      that was there before is as it was.
- [ ] No conflict is made of either, and nobody is told in their Inbox of a workspace to settle.
- [ ] `crombolo push`, `changes stage` and `workspace push` say it in a sentence and exit as `unavailable`, with the code in
      `-o json`. An older command line still ends as `unavailable`.
- [ ] Any other error that isn't one of the CMS's own refusals still becomes a conflict, and is logged as an error with the change,
      the page and the step it failed at, and none of the page's content.
- [ ] No new command: it is how the ones there are answer.
- [ ] `docs/remote-protocol.md` lists the two codes, and `docs/changes.md` says so, with tests on SQLite and Postgres and release
      notes.
