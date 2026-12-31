# 1247 — A page can be deleted in a workspace after the page it was moved into is deleted in Main

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want to delete a page in my workspace whatever was deleted in Main since, so that I'm not held up by somebody else's change.

## Context

Found 2026-12-31 by twenty minutes of random sequences on SQLite, seed 341262817, on the code of `1098`. The code before `1098` does the same. It isn't traced.

One workspace moves *Below* into *Target*. Another deletes *Target* and is published. In the first, deleting *Deep*, which is in *Below*, is refused: “"Deep" was deleted with "Target". Restore "Target" first.”

**The same for media,** seed 145166106, found by six minutes of random sequences on SQLite on 2026-12-31: a workspace moves *Below* into *Target*. In Main something is made in *Below*, *Target* is deleted, and one more is made in what was made. In the workspace, deleting the last is refused in the same words.

In Main *Deep* was never in *Target*, and isn't deleted. In the workspace what it is in was moved to a page that is gone.

## Plan

1. **See what it is,** for the page and for media. Say what the workspace shows for *Below* and *Deep* after *Target* is gone, what else is refused of them, and what its publish then does. The refusal is `inBinRefusal`, `packages/content/src/in-bin.ts`.
2. **To decide, with that in hand:** whether *Deep* may be deleted there. If it isn't plainly a fault, it is the maintainer's decision, and nothing is changed before it.
3. Then the mend, a test first, or the rule of the sequences, with why.

## Acceptance criteria

- [ ] What the workspace shows and refuses once *Target* is gone is said here, from a test.
- [ ] The decision is written here, with who made it.
- [ ] As decided: the page can be deleted in the workspace and the workspace published; or it is refused in words that are true of it and say what to do.
- [ ] Both sequences pass and are off `tests/support/operation-pairs-waiting.ts`, and stay as tests, on SQLite and Postgres.
- [ ] No operation is added, so nothing joins the pairs and sequences of `938`, and no new `crombolo` command.
- [ ] Release notes, if the site changed.
