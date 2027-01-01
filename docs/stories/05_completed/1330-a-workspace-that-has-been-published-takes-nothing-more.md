# 1330 — A workspace that has been published takes nothing more

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who publishes a workspace, I want nothing to be done to it from then on, so that what I published, its comments and its history stay as they were.

## Context

A request that names a workspace looks at it as it begins. A publish can be made between that look and the write, and then the write is done to a published workspace. *Delete* never looked at all: a published workspace could be deleted at any time. What is live stays live, but the comments that the publish had kept go, and webhooks are told that the workspace was discarded.

The waiting line of story 1262 shows it: while a publish runs, *Delete*, *Undo change* and *Send for approval* can be pressed.

## Plan

1. **One look, in the database layer.** A request notes each workspace it names. Before the first statement of a transaction that writes to what workspaces are or hold, the row of each is held and looked at. Published, the write is refused and its transaction goes.
2. **Held shared,** so people write to one workspace side by side as before. A publish and a deletion hold it alone.
3. Deleting a workspace looks too, whoever asks.
4. A test that goes through the routes themselves, publishes the workspace just after each has read it, and compares every row. It fails for a route that it doesn't list.

Still done to a published one: the other site of a linked pair says that the link is over, and a person clears their own temporary records.

## Acceptance criteria

- [x] Each route that writes to a workspace, asked as it is published, is refused with "This workspace was published already.", and nothing is written, recorded or sent, on SQLite and on Postgres.
- [x] *Delete*, *Undo change*, *Send for approval* and a save, asked while a publish is halfway, wait for it and are refused, and the publish ends whole.
- [x] A published workspace can't be deleted at any time after.
- [x] A new route on a workspace fails a test until it is tried there, or listed with why not.
- [x] Two people write to one workspace side by side, and a publish waits for both.
- [x] A write that waits longer than `CROMBOLO_LOCK_TIMEOUT_SECONDS` is answered busy, in the words there are.
- [x] `crombolo workspace discard` says that there is no open workspace of that name, and a save with `--workspace` opens another of that name.

**Shown by** `tests/workspace-while-published.test.ts` (all but the last) and `tests/workspace-published-whole-cli.test.ts` (the last), on SQLite and, the first, on Postgres. Each route is tried twice: published before its next look at the workspace, and before its first write. A request that is refused for a reason of its own before it writes, such as one to decline what isn't waiting, is held at the first of the two only. Without the change 63 of the 89 fail on SQLite.

On 0.117.1 a published workspace is deleted when asked, at any time: its comments go, and it is recorded as discarded. What is live stays.

**Settled as it was built:**

- A refusal that gives what the workspace lacks as its reason, as "The workspace has not changed that page.", says that it was published where that is why.
- A page saved on a revision of the workspace's own copy isn't said to be changed by somebody else once the copy is gone with the publish.
- Nothing was found that deletes a published workspace: no screen, command, clean-up job or test.

## Not in this story

The buttons are still shown while a publish runs. They are in four components apart from the one that publishes, which would all have to be told. What they ask waits and is refused in words.
