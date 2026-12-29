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

- [x] A test shows each fault first, committed failing. `tests/linked-workspaces.test.ts`, “what is saved beside an exchange or an answer”.
- [x] An answer carries what it was given against, and is asked again if Main’s text has changed, in the back office and with the command line. So does one given as a file is updated from Main, and one to a conflict with a linked site.
- [x] A file or a page saved during an exchange with a linked site is kept or made a conflict. Two exchanges at once leave what one after the other would. Two first pushes too.
- [x] No file is written from a text read before the lock it is written under. An update from Main, a file put back, a copy to another workspace, an answer, and an exchange read it there.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** *Keep mine* on a file, chosen over one text of Main's, was taken over a later one, in the publish view, in *Update from Main* and for a conflict with a linked site. A file saved as a push arrived was overwritten with nothing said; a page's field saved then was already a conflict, found by the staging. Two pushes at once were both taken, each saying the two had agreed what it had sent. Two first pushes made two workspaces of one name. A file saved as it was updated from Main, or copied to another workspace, was lost or left out.

**Answers** carry `against` as a page's do (story 971). `resolve` and `updateFile` in `workspace-schema.ts` compare it under the schema lock, and `settlePage` and `settleFile` in `linked-workspaces.ts` with the conflict as it is listed then.

**An exchange** (`receiveInto`) holds the three locks a publish takes from before it reads until the link is saved, so nothing is read again to find what moved. A push waits for a save, and a save for a push, as both do for a publish. A first push opens its workspace as it did, and then gives it up if another of its name is open.

**What an end keeps of the other's answer** (`record`) is refused where this end has agreed something else at the same count, as when a push and a pull cross. The command then says to try again, and the next exchange compares both ends.

**`putBack`** decides whether there is anything to put back under the lock too.
