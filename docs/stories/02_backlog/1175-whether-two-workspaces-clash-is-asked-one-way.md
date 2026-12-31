# 1175 — Whether two workspaces clash is asked one way

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1088, 1174, 1191

## Story

As an editor, I want the same answer about a clash wherever I meet it, so that what I settle once stays settled.

## Context

Item 4 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Whether two workspaces change the same thing is worked out by different code in different places. Faults: `789`, `907`, `967`, `971`, `1027`.

**Read in the code 2026-12-31, nothing run. The premise holds.** The comparisons:

| Asked when | Function | Compares | Differs |
|---|---|---|---|
| Several are published together, and as a release is published | `betweenThem`, `workspace-merge-run.ts` | The fields each page takes, by `JSON.stringify`; blocks in different languages are joined | Leaves out places, deletions, files, addresses and things made alike. Empty text and no value count as different |
| A workspace is given a time, or another is published before it | `clashesBefore` and `clashesAfter` in `scheduled-in-main.ts`, by `clashesBetween` (`packages/content/src/scheduled-clash.ts`) | Fields, places, addresses, files. Empty values are equal | Blocks in different languages count as a clash, though they would be joined |
| A release is made or looked at | `between` in `releases.ts`, by the same `clashesBetween`, told that they go together | As above, with blocks joined | |

So a release can show nothing to settle and be refused as it is published, by the first.

**The answers are kept in four ways:** `go_live_answers`, on a workspace with a time; a pick in a release, written into the *other* workspace by `giveValue` (`workspace-give.ts`), which restarts its approval; a field settled with Main, kept as its new base; and what was accepted as lost (`go_live_accepted`, `workspace_request.accepted`). Several published together can't be settled at all: *settle it in one of them*.

**The fault, found again by reading:** `giveValue` takes a value, an access rule, a place, a deletion, a name, or whether it is published. A template is none of them, so two templates in a release can't be settled by picking one.

**The correction:** *nothing left to watch* is too much. About 22 files ask `scheduled-in-main.ts`. After `1119`, Main still changes by a workspace being published, by what only Main keeps, by a permanent deletion from the bin, and by files changed on disk. Those are still watched. What goes is what `1123` takes: the drafts.

`release conflicts`, which this doc named, isn't a command: `release show` lists a release's clashes and `release settle` picks.

## What it waits for

- `1088`, whose `merge(before, mine, theirs)` compares places, and `1191`, whose `pageMergeOf` compares fields. This stands on both.
- `1174`: a time is a release's, so scheduling and releases ask from one place.
- `1123`, which takes the drafts out of `scheduled-in-main.ts`.
- `1173`, which makes several together a release. **It isn't among the dependencies above and should be.**

Step 1 is firm. Before step 2, read the comparisons again once those are in.

## To decide

**1. A pick in a release.** Today, picking one workspace's version of a page changes the other workspace, and that restarts its approval.

| | Means | For | Against |
|---|---|---|---|
| **A, the pick is the release's** (recommended) | The other workspace is left as it is; the release remembers the answer | No approval restarts over a choice made at release time. One stored answer. Templates can be picked | The workspace, published alone later, still clashes with Main and is asked again. What is published isn't word for word what was approved |
| B, as today | The other workspace is changed | Published alone later, it doesn't clash. What is approved is what goes live | An approved workspace is changed by somebody else's choice, and its approval starts again |

With A, whoever picks still needs the right to change the value that loses, as today. An answer holds only while neither value changes; then it is asked again.

**2. Several published together that clash.** Today they are refused, and one of the workspaces has to be edited.

| | Means | For | Against |
|---|---|---|---|
| **A, asked there and then** (recommended) | The same question as a release: pick one, and publish | One question everywhere. Nobody edits a workspace only to get past it | The page that publishes gains the release's list of clashes |
| B, refused, as today | The refusal names every clash, not only fields | Nothing new on the page | The one place where a clash can't be settled |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The three over one table,** `tests/clashes-one-answer.test.ts`: a field, a shared field, empty against no value, blocks in two languages, a template, a move, a deletion against an edit, an access rule, two new pages with one address, a file. Each run three ways. Those that differ fail.
2. **`clashesOf(a, b, {together})`** in `packages/content/src/clashes.ts`, over `pageMergeOf` and `merge`, taking in `clashesBetween`, `sameAddress` and `betweenFiles`. Pure. `betweenThem` keeps only the joining of blocks, and asks it. Two empties are equal everywhere.
3. **One table of answers,** `clash_answer`: the release, the thing, the field, whose was taken, and a hash of each value. Migration (expand). `go_live_answers` is copied in, and still written until the release after.
4. **A pick is the release's.** `settle` in `releases.ts` writes an answer, and the publish takes the value it names. `giveValue` and `settledWith` go. A pick made before the upgrade is in the other workspace already and stays there.
5. **The callers move over:** a release, scheduling, several together. One shape and one id for a clash in all three. The old fields of the answers are kept beside the new, as they are part of the supported API.
6. **Several together can be settled:** the page that publishes them shows a release's list, and `workspace publish` with several takes the picks as `release settle` does, by a flag.
7. **`scheduled-in-main.ts`** keeps what is named above and is split: what decides goes to `clashes.ts`, what reads stays.

What was settled with Main and what was accepted as lost aren't answers between two workspaces. They stay as they are.

**What may break.** A clash told that wasn't before, for a release already scheduled at the upgrade: it would be refused at its time. So the upgrade has each waiting release checked again and its owner told, and `crombolo upgrade check` names them. Speed: a release of twenty workspaces compares each pair; the reads stay in one batch.

## Acceptance criteria

- [ ] Publishing together, scheduling and a release give the same clashes for the same two workspaces: one test runs the three over the table, and its differing cases failed first.
- [ ] A release that shows nothing to settle is never refused for a clash as it is published, where nothing changed between.
- [ ] An answer given in one place is known in the others, holds while neither value changes, and survives the upgrade.
- [ ] Two workspaces that give a page different templates are settled by picking one.
- [ ] A pick leaves the other workspace and its approval as they are, and whoever may not change the losing value can't pick.
- [ ] Several published together that clash are settled there, in the back office and from the command line.
- [ ] A release waiting at the upgrade that would now clash is named by `crombolo upgrade check`, and its owner is told.
- [ ] `crombolo workspace conflicts` and `release show` name the same clashes for the same pair. No new command: a flag on `workspace publish`.
- [ ] The migration is undone in every test that rewinds. SQLite and Postgres, and beside a server on the release before.
- [ ] The pairs and the kept sequences of `938` pass on both databases. A pick in a release is an operation there; what it is expected to do to the other workspace changes.
- [ ] `docs/workspaces.md` says what a clash is, once. Release notes, with what people would notice.

**Design.** A design board is drawn and approved before the build: the clashes on the page that publishes several, and the line in a release that says whose version is used.

**Size:** L, right. Not to be split: half of it leaves two answers.
