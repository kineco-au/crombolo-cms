# 1183 — What a type’s change costs is worked out once

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1190, 1194

## Story

As a developer, I want a change to a type to be called the same thing wherever it is judged, so that `types check` tells me what a publish will say.

## Context

Item 12 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). A type's change is classed `none`, `additive`, `data-requiring` or `breaking`, by three pieces of code:

- **A save in Main:** `classifyTypeChange` (`packages/server/src/schema-classify.ts`) compares two types and looks at whether there are pages. The class raises the site's version; `none` raises nothing. Its own comment says that it is kept in step with the check by hand.
- **A publish, and every list of changes:** `CHANGE_CLASSES` (`packages/core/src/schema-changes.ts`) through `describeFileChange` (`packages/schema/src/describe-changes.ts`). It compares two texts, whatever is stored.
- **`crombolo types check`, an import, types sent from another site:** `runCheck` (`packages/schema/src/check.ts`) compares the files with the database, and gives a class at the end from what it found.

Three more places keep an order of the classes: `upgrade-workspaces.ts` in the CLI, `workspace-merge-run.ts`, and `workspace-schema.ts`, whose order `1194` takes out.

Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move. The table is what the code says, and step 1 holds it with a test.

| Change | Save | Publish | Check |
|---|---|---|---|
| Type added, its alias changed | additive | additive | additive |
| Name changed | additive | none | additive |
| Description or icon changed | none | none | additive |
| Compositions changed | additive | none | additive |
| Field added, renamed or removed | additive | additive | additive |
| Required field added, where there are pages | additive | additive | data-requiring |
| Field made required, with pages | data-requiring | data-requiring | data-requiring |
| Field made required, no pages | additive | data-requiring | additive |
| Pattern made stricter | none | data-requiring | additive |
| Field given another editor, with pages | breaking | breaking | breaking |
| Field given another editor, no pages | additive | breaking | additive |
| Another data type with the same editor, with pages | breaking | breaking | additive |
| **Stops varying by language or environment** | **none** | **breaking** | **additive** |
| Starts varying by either | none | additive | additive |
| Search, label, allowed children, folder | none | none | additive |

**What a class does,** so what people would notice where one changes:

- The site's version: a save that is `none` today changes the file and leaves the version.
- **`breaking` refuses.** An import whose types are `breaking` is refused (`bundle-install.ts:1473`), and so is a `crombolo types` command (`type-edit.ts`). So calling more things breaking in the check would stop imports and commands that work today.
- The class shown with a change before it is published.

**What it waits for.** `1190` and `1194`, both in 0.119.0, for steps 2 to 7. Step 1 is firm and can be built before either. `1231` waits for this one.

## To decide

**1. Whether a class depends on what is stored.**

| | Means | For | Against |
|---|---|---|---|
| **A, yes, everywhere** | A field given another editor is breaking where there are pages and additive where there are none, in a save, a publish and a check alike | The class says what it costs this site; two of the three do so now | A publish must look at what is stored, and the same change may be classed otherwise on another site |
| B, never | Breaking wherever it is made | The same everywhere, from the files alone | A new site's first changes raise the version as if they lost something, and imports into an empty site are refused |

A is recommended.

**2. A field that stops varying by language or environment, where there is text that would be lost.**

| | Means | For | Against |
|---|---|---|---|
| **A, breaking, and still taken** | A save, a publish and a check all say breaking, and the version rises as for any breaking change. Imports and `types` commands go on as today, and name what is lost | It says what is true, and stops nothing that works | "Breaking" no longer always means refused, so what is refused needs a rule of its own |
| B, breaking, and refused | As A, and an import or a `types` command with it is refused | One meaning of the word | Imports and commands that work today stop |
| C, additive | A publish stops calling it breaking | Nothing is refused | Text is lost without the word that says so |

A is recommended.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Hold the table.** `tests/type-change-classes.test.ts` makes each change above through a save, a publish and `crombolo types check`, with pages and without, and asks for one class; the rows that differ fail. Correct the table from it.
2. **`classOf(changes, stored)`** in `packages/schema/src/type-classes.ts`, pure. `changes` are the items `describeFileChange` gives; `stored` says for each type whether it has items, and for each field whether text would be lost. Core's `CHANGE_CLASSES` stays the class of each kind at its worst, and `costlier` the one order.
3. **The items say all of it.** `typeItems` gets a kind for what it passes over today: compositions, search, label, allowed children, folder, each with words, as people read them in a list of changes.
4. **The check** keeps its findings and asks `classOf`. The import and the `types` command stop asking for the class and ask `cannotConvert(findings)`, true for what is refused today (decision 2).
5. **The save** compares through the same items. `classifyTypeChange` keeps only its reading of what is stored.
6. **The publish** reads what is stored for the types it changes, once for all of them, and asks. `fileClass` for a file that is no type stays.
7. **The other orders go,** and the test that finds a second classifier is added.
8. **Release notes and docs:** the table as decided, with what moved.

**The rows neither decision covers** are settled so. What changes a type's file and touches nothing stored is `none`, and still raises the version as an additive change does, in a save as in a publish. A new required field is `data-requiring` where there are pages. Another data type with the same editor is `additive`. A stricter pattern is `data-requiring` where there are pages.

**Risk.** A site's version is written in its files and compared between sites and at a start in production. Nothing works it out again: only later changes are classed the new way. Every bundle of `bundle-install.test.ts` and `schema-import.test.ts` that is taken today is taken after. A 0.118.0 server beside this one classes a save the old way until it is replaced; one save of each is tried by the `beside` jobs.

**Pinned today by** `schema-changes.test.ts`, `schema-version.test.ts`, `schema-import.test.ts`, `bundle-install.test.ts`, `types-in-a-workspace.test.ts`, `environment-values.test.ts` and `schema-store-import.test.ts`. One that holds an old class is changed, and is named here with why.

**Size:** M, not S: three callers, a table to settle, and people notice it.

## Acceptance criteria

- [ ] A save, a publish and `crombolo types check` give one class for each kind of change: one test runs a table of changes through the three, with pages and without. It fails first, on the rows above that differ.
- [ ] A field that stops varying by language is classed once, as decided.
- [ ] `classOf` is a function tried by a table with no database.
- [ ] A test fails where a second classifier, or a second order of the classes, is written.
- [ ] An import and a `crombolo types` command are refused for what they were refused for, and for nothing more.
- [ ] A site's version after the upgrade is not changed by it: only later changes are classed the new way.
- [ ] The tests pass on SQLite and Postgres, as it reads what is stored.
- [ ] No new command and no operation added, so nothing joins the pairs and sequences of `938`; those there are pass on both databases.
- [ ] No migration.
- [ ] Release notes, with what people would notice, and the docs that name a class.
