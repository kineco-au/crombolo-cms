# 938 — Operations are tried one after another

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.117.0
**Depends on:** 892, 926, 930, 931, 934, 935

## Story

As someone who runs a site on Crombolo, I want what people do in several steps to work as well as each step does alone, so that nothing is lost or
shown to the wrong people because of what was done just before.

## Context

Asked for by the maintainer, 2026-12-27. `892` tries every operation of a workspace on an item made there, on one of Main's and on one of Main's
changed there; `926` does so with a draft waiting in Main. Each is one operation from a prepared start. Two in a row are tried only where somebody
thought of them, and several of 0.116.0's faults needed that:

| Story | What was done, in order |
|---|---|
| `933` | A type deleted and made again by its name, then another workspace changes a type and publishes: the page's fields were emptied in Main |
| `934` | A page binned in Main with what is below it, one of those deleted for good, then the first undone: that one was lost, unsaid |
| `935` | A page moved out of a binned branch in a workspace, then published: refused |
| `937` | A Library folder binned, then an import into it: the folders it made were in no list |

**Decided** (2026-12-27): for 0.117.0; every pair first, longer sequences made at random second.

**What a sequence is judged by.** Nobody writes the answer for each, so rules that hold after any of them are checked:

- Nothing changes in Main, or in another workspace, until a workspace is published.
- Once published, Main reads as the workspace did, but for what Main changed since and was asked about.
- An undo puts back what was there before, or names what it can't.
- Text, a file or an item goes only where the operation says so.
- Nobody can open what they could not before, unless an operation on who may see it gave it.
- An operation works whole or is refused with its reason: never a server error, and nothing half done.

**Pairs.** One operation, then another on the same item, on what is above it or on what is below it. The operations: make, change, publish, unpublish,
move, copy, sort, bin, restore, delete for good, undo and import into, and for types a field removed, added again, renamed or moved; for pages, media
and the Library's items and folders. A pair that makes no sense is on a list with why, as `WORKSPACE_OPERATIONS` holds what isn't tried.

**Longer sequences.** Five to ten operations, chosen by a seed, across Main and two workspaces. A failure prints its seed and its steps, and the steps
are cut down to the fewest that still fail.

**Not covered:** the back office's own screens, which the browser tests try. "Publish with descendants" failing
from the back office alone, found by CI on 2026-12-27, is one of those.

## Acceptance criteria

- [ ] The rules above are one helper, used by both kinds of test. A test of each rule shows it failing on a fault put there on purpose.
- [ ] Every pair is tried in Main, and in a workspace that is then published, or is on the list with why not. An operation added without its pairs
      fails the suite.
- [ ] The four sequences in the table are among them, and each fails with its story's fix taken out.
- [ ] The tests are committed failing before any fix. Each fault found is fixed here where it is small, or written up as a story of its own.
- [ ] Sequences run from a seed, so the same seed does the same steps. A failure prints the seed and the fewest steps, and is kept as a test by name.
- [ ] The pairs run on every push, on SQLite and Postgres, with how long they add to it measured and written here. The sequences run on release
      builds only, for a set time, with a new seed each time.
- [ ] No new `crombolo` command: nothing a site does changes. A script here runs a seed again, and `docs/testing.md` says how.
