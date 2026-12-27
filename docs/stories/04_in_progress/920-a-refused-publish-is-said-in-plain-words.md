# 920 — A refused publish is said in plain words, and names only what you may open (0.116.0)

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 905, 913

## Story

As someone who publishes or approves a workspace, I want a refusal to say what to do on the screen I am on, to name only what I may open, and my agreement to stand for what I was shown.

## Context

Three faults found while building `913`, 2026-12-27.

1. **Names.** A workspace that takes away a type still in use is refused with the names of the pages, media and members using it (`typeKept`, `packages/server/src/workspace-schema.ts`), whoever asks. `905` put the
   same right in the other refusals.
2. **Words of the command line.** The back office shows a refused publish as the command line says it: *Accept "page-deleted" to go ahead.*
3. **Agreement.** An approver who accepts a loss accepts it as it is at that moment, not as it was on their screen. A page added below a deleted one in between is accepted unseen. Whoever publishes is asked again (`913`).

## Acceptance criteria

- [x] A test shows each first.
- [x] That refusal names only what the person may open and counts the rest, in `905`'s words, at the publish, at the check before it, and when an approval publishes it.
- [x] No text in the back office tells anyone to accept something by a name in quotes; the item asked about is there to tick. The command line and API say what they said.
- [x] An approver's agreement is sent with what was shown. Where that has changed, it isn't kept, and they are asked again with the new count. A caller that sends no count is as before.
- [x] No new command. Tests on SQLite and Postgres, and release notes.

## Implementation

- **Names.** The plan of a workspace's files lists types still in use apart (`inUse`), and `TypeInUseRefused` carries the same. `typeKeptTold`
  (`packages/server/src/openable.ts`) says it to a person. A publish says it to whoever asked for it; an approved workspace published by
  hand is written as its sender but said to whoever publishes.
- **Kept words name nobody.** A sent-back request and why a scheduled publish can't go ahead are read by more than one person, so they
  give the number alone.
- **Words.** `screen-words.js` takes *Accept "…" to go ahead* out: `callerAt` for every refusal, the publishing calls for their reasons, and the
  models for the reasons kept with a time. The server's sentences are as they were.
- **To tick.** Publishing or scheduling a release, publishing a scheduled workspace now and changing its time showed nothing to tick. Their dialogs list
  what is left to accept (`toTick`, `leftToAccept`). `toAccept` says which are `accepted` already.
- **Agreement.** A mark takes `accept`, checked by `acceptedWith` as a publish checks it. The review screen sends what its row showed, and reads the
  request again when refused.
- An approved workspace published alone takes no new acceptance, so its dialog has nothing to tick: where more would go, it is opened to change and
  sent again, as before.
- A page deleted under a workflow is decided by that workflow's approval, not listed to accept, so no count is shown or sent for it.
- Looked at on a site of its own, 2026-12-27: a release published and scheduled, a time changed, one published now, and the review screen's reload. The
  boxes to tick were smaller than the rest of the dialog and close to the date, which `dialog-styles.js` puts right.
- Tests: `tests/refusals-on-screen.test.ts`, and "what a release takes away is ticked" in `tests/browser/releases.browser.ts`.
