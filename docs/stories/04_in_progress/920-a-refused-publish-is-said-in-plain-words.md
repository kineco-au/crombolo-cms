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

- [ ] A test shows each first.
- [ ] That refusal names only what the person may open and counts the rest, in `905`'s words, at the publish, at the check before it, and when an approval publishes it.
- [ ] No text in the back office tells anyone to accept something by a name in quotes; the item asked about is there to tick. The command line and API say what they said.
- [ ] An approver's agreement is sent with what was shown. Where that has changed, it isn't kept, and they are asked again with the new count. A caller that sends no count is as before.
- [ ] No new command. Tests on SQLite and Postgres, and release notes.
