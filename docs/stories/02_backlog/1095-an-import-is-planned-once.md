# 1095 — An import is planned once

**Epic:** K — Moving content · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1094, 1189, 1192

## Story

As a developer who moves content between sites, I want an import to do the same whether it is written straight to Main or sent for approval first, so that the check I read is what happens.

## Context

Part 3 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). Read in the code of the 0.118.0 branch 2026-12-31, nothing run. `1094` has the tables of what is decided where.

**What `1222` leaves of it.** After `1119`, `1120` and `1222` nobody imports straight to Main into a site with content, so the difference in the story's sentence is mostly gone. What is left is its last part, “the check I read is what happens”:

- `checkBundle` decides, and `stageSite` decides again: what is live in each language, what is left out under something in the bin, and what stays as it is because the file doesn't say.
- `serve.ts` stages content files at a start with no check first, so nothing says what a start will do, and an item changed both here and in the file is settled without being named.
- `crombolo changes stage` (`changes/from-site`) stages with no plan either.
- `applyBundle` runs the check a second time, and then decides more.

## What it waits for

- **`1090`:** where an item goes is out of all of this.
- **`1094`,** or its reading as step 1 here.
- **`1189`:** splits the check into `valuesDecided`, `languageFindings`, `editorFindings`, `referenceFindings` and `manifestProblems`. The plan is put together from these.
- **`1192`:** splits the staging into `fieldsToTake`, `stagedStanding`, `stagedEntry`, `siteDifference`, `foldersNeeded` and `whichWorkspace`. What they decide of an import moves to the check; what they write stays.
- **`1187`:** the five steps of `applyBundle`, which call the check.
- **`1222`:** a push stages through this code. Read what it left of `stageSite` first.

Steps 1 to 4 and 6 are firm in what they do; the functions' names wait for the stories above.

## To decide

**1. A start with content files, where an item was changed both on this site and in the file.** Today the staging takes a side and names nothing. Once the check runs first, it finds it.

| | For | Against |
|---|---|---|
| **The start goes on, this site's own is kept, and the log and the change name the item** (recommended) | Nobody's work is lost, no site fails to start, and it is said | What the file says of that item isn't staged until someone settles it |
| The start goes on and takes the file's | The files are what the site is deployed from | An editor's change is replaced in the workspace. It is seen only by someone who looks before publishing |
| The start is refused, as `site import` is | The same as the command | A site that starts today would not. That is a breaking change |

**2. What writes the content that goes live in one step:** in `1094`. The plan here is for its option C.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The reading of `1094`,** if it is folded in here: its tables corrected, and the type of the plan's item written.
2. **`tests/import-planned-once.test.ts`, failing first.** A start with content files gives the outcome the check says for each item: made, updated, left out under a binned parent, live in one language of two, a rule the file doesn't mention, and changed on both sides. The same cases for `site import`.
3. **The plan's item says it all.** `NodePlan` in `check.ts` gets the outcomes `1094` lists. Each is decided by a function of what was read, in a file of its own with a table of cases.
4. **`stageSite` and `stagePage` need a plan for an import, and read the outcome from it.** `serve.ts` makes the check before it stages. The `asImport` lines that decide go, a few at a time, each commit with the tests of `978` to `985` passing.
5. **`import.ts` takes the plan it is given,** instead of making the check again, and loses what it decided. Several files given to a new site's first start meet each other, so a plan is made for each file once the one before is written.
6. **The search through all items for each one planned** (`check.ts`, found by `1189`) becomes a lookup, as the check now runs at a start too.

**Left out: a change taken from another site.** The earlier plan had it make the same kind of plan. Its sides are a before and an after, not a file and a site, `1078` to `1082` and `1192` have put its decisions apart by then, and where it places an item is `1090`'s. One plan for both would be a wide change with no fault behind it. `changes/from-site` stays with it: it measures from the source's last publish, not from what was imported.

**What may break**

- A start with content files takes longer by one check. Timed on the large site of `945`, before and after.
- An import staged on the release before is published as it is, since its rows are written. Tried in `tests/upgrade-from-release.test.ts`.
- The answers of `--dry-run`. New outcomes are used inside, and join `-o json` only as added fields.

**Size:** M under C and without the carried change; L under A or B.

## Acceptance criteria

- [ ] `tests/import-planned-once.test.ts` fails first, then passes on SQLite and Postgres.
- [ ] The check's plan says of each item everything `1094` lists. What stages an import and what writes one straight decide nothing more: a test over the source fails where either asks the site to choose between two outcomes for an item.
- [ ] A start with content files makes the check first. What was changed on both sides is settled as decided, and named in the log.
- [ ] `tests/support/import-ways.ts` holds the two ways to one answer for a new site. A case that needs content there already runs staged, and says so. The tests of `978` to `985` and `1085` pass with their expectations unchanged.
- [ ] An extension's content is put in, updated and taken out as before, with its tests unchanged, unless `1222` decided otherwise.
- [ ] The sequences with a second site (`1049`) pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] `crombolo site import`, `site apply` and `content import`, with `--dry-run` and `-o json`, keep their fields and exit codes. `bun run generate` changes nothing in the supported API.
- [ ] What is sent between sites is not changed: the release before sends to and takes from this one, shown by the `beside` jobs.
- [ ] An import of the large site of `945`, and a start with its content files, are timed before and after, with the figures here. The load tests measure neither today.
- [ ] `change-transfer.ts` is shorter than before, with the figure here, and no function of 150 lines or more arrives or grows.
- [ ] `docs/content-transfer.md` says that the check decides and the rest only writes. The release notes say what a start does with an item changed on both sides.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`. No migration.
