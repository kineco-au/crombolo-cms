# 999 — A file is never written over a change nobody saw

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 971

## Story

As a developer, I want my change to a file to be safe while somebody else settles a conflict in it, so that it isn’t taken out unseen.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **Answering a conflict** says the file and a side, not which text of Main’s it was given against. Main’s text of that moment becomes the base (`resolve` in `packages/server/src/workspace-schema.ts`), so a change published since the conflict was shown is replaced at the next publish, with no conflict. Answers given at a publish do check (`789`).
- **Linked workspaces** read this side’s files and check the revision before they take their locks (`receive` in `linked-workspaces.ts`). A file saved in between is overwritten unsaid. Of two exchanges at once, the later writes over what the first agreed.
- ***Update from Main*** for one file reads the workspace’s before the lock and writes after it.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] An answer carries what it was given against, and is asked again if Main’s text has changed, in the back office and with the command line.
- [ ] A file or a page saved during an exchange with a linked site is kept or made a conflict. Two exchanges at once leave what one after the other would.
- [ ] No file is written from a text read before the lock it is written under.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
