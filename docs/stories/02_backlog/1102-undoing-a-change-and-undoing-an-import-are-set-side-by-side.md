# 1102 — Undoing a change and undoing an import are set side by side

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1089

## Story

As a developer, I want the two undos read beside each other, so that making them one is sized from what they do and not from a guess.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code.

Read in the code of the 0.118.0 branch, nothing run. **The two undos are less apart than this story said:**

- Both are kept in the same tables: `content_transfer_run`, `content_transfer_change` and `change_item`. A change's undo in Main goes through the import's own `revertRun` (`packages/transfer/src/revert.ts`), and `undoInTheWay` (`packages/server/src/change-undo.ts`) asks `checkRevert` for every undo of a change.
- Since `1120` an import that a command makes is a change, undone with `crombolo revert`. `undoable` (`packages/server/src/changes-api.ts`) refuses only a run of the kind `bundle`, and sends people to `crombolo site revert`.

**What `crombolo site revert` still undoes,** to be checked again once `1222` is in:

| Run | Where |
| --- | --- |
| An import written straight to Main by a release before 0.118.0 | `site revert` |
| A new site's first content | `site revert` |
| A members or users file | `packages/server/src/people-file.ts` |
| An extension's content, as it is removed or updated | `bundle-admin.ts`, `host-installs.ts` |
| The same, asked for from another site | `remote.ts` |

So the table is of one undo with two ways in, not of two undos, and most of what `1103` asked for is done by 0.118.0, as its own plan now says.

**The differences seen so far.** They start the table and are not all of it.

| | A change | An import's run | Seems |
| --- | --- | --- | --- |
| An item edited since | Refused, naming it | Asked for each: `discard` or `skip` (`--resolve`, `--resolve-all`) | Decision 1 |
| A later change to the same item | Refused, naming the change | Refused, but for `--force` | Decision 1 |
| Children ordered since | Refused, naming the parent | The later order is kept, and nothing is said | Decision 2 |
| What it was in is deleted or in the recycle bin | Refused: undo that deletion first | Left where it is (`place-left`), or asked about (`parent-in-bin`) | Not meant |
| Items added below it since | In the way | Asked about, and taken with it | Not meant |
| Code and public files | Kept as text in the database, refused where changed since | Kept in `.crombolo/transfer/<run>`, by hash | Meant until `1103`: a folder is one server's |
| The dictionary | Item by item, as a file | As a whole, each word asked about | Not meant |
| Files of deleted media | Kept thirty days | Kept in the run's folder | Not meant |
| Members and users | Administrators only, in an undo at once | Those made are removed. Those updated are left (`person-kept`) | Meant: they are in no workspace |
| Languages added, drafts left for someone who may not delete, reopening as a workspace, what a workflow covers | Done | Not done | Meant for a run of an earlier release |
| Cut short | `publish-journal.ts`, and `1097`'s journal | `revert-progress.ts`, with the run's folder | Not meant |
| Who may | Whoever may publish all of it (`undoAsks`) | Its own rule. Over HTTP only an administrator | Meant for a run of an earlier release |
| The audit log | `Revert` on a `Change` | `Revert` on a `Document`, from the command line | Not meant |

## What it waits for

`1089`, which gives both the same places, and `1222`, after which push, pull and deploy are changes too. The shape of the table and its test are firm. Its rows are read again after both.

## To decide

These settle which of the two rules is meant, where both can't be. Neither is built here.

### 1. Undoing an import when some of it was edited since

An import can hold hundreds of items. As a change, its undo is refused while one of them has been edited since, or is in a later change. As a run, it could be undone but for that one.

| | Means | For | Against |
|---|---|---|---|
| **A, leave out what was edited, when asked** | The undo is refused and names the items, as now. It then offers to undo the rest and leave those as they are. `crombolo revert` takes `--resolve-all skip` and `--resolve <key>=skip`, the words `site revert` has. For any change, not only an import | One edited page no longer keeps a large import in place. One rule for every change. `site revert` needs it anyway to answer as it does | Part of a change is undone, which has to be said in *Changes*. New buttons and flags |
| **B, refused, as a change is now** | The later edits are undone first, one after the other | Nothing to build. A change is undone whole or not at all | For a large import that is often no undo at all. `site revert` loses `skip` and `discard` for new imports |
| **C, only for imports** | A for an import, B for the rest | Nothing taken from people who import | Two rules, which is what these stories are to end |

I recommend A. `discard`, which throws the later edit away, stays only for the runs of earlier releases: an edit is undone by its own undo. It is a story of its own, written once this is answered: `1103` doesn't hold it, and its screen parts are drawn on a design board and approved first.

### 2. Undoing when the children were ordered since

| | Means | For | Against |
|---|---|---|---|
| **A, keep the later order and say so** | What was moved or made goes back. The children stay in the order they have now, and the answer says: *The order of "Products" was changed since, and stays.* A change that is only an order is refused, as now | An undo isn't stopped by a small thing. Nobody's order is lost without a word | A change's undo no longer puts everything back |
| **B, refused, as a change is now** | The later order is undone first | The undo is whole | An import is refused where it isn't today |

I recommend A. `1103` mends it with the other differences not meant, if it is small, or it is a story.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read again,** once `1089` and `1222` are in: `readUndo`, `undoInTheWay`, `undoInWorkspace`, `cannotHold` and `reopenedInWorkspace` (`change-undo.ts`); `preview`, `hold` and `placed` (`changes-api.ts`); `checkRevert`, `revertRun` and what they call (`revert.ts`); `revertImport` (`revert-import.ts`). Correct the two tables above.
2. **The test first:** `tests/undo-doc.test.ts`. It reads the table in `docs/changes.md` and fails where
   - a kind of thing a change can hold has no row. The kinds are the prefixes exported by `packages/data/src/repositories/changes.ts` (`PLACE_PREFIX`, `ACCESS_PREFIX`, `ORDER_PREFIX`, `LANGUAGE_ADDED_PREFIX` and the rest), and the kinds of `PageChange`. A prefix that is only bookkeeping is named in the test, with why;
   - a reason in `Why` (`change-undo-below.ts`) or a finding of `checkRevert` is in no row. They are read from the source as text, so nothing in `packages/` is exported for it;
   - a row has no mark, or names a test that isn't there.
3. **The table,** in `docs/changes.md` under *Reverting*, heading *What each undo does*: a row for each kind of thing (a page, media, a Library item, a Library folder, a type, a file, a public file, a setting, a word, a member or user, a place, an order, a deletion, who may see it, a language). Columns: how it is recorded, how it is put back, what is refused, what is done when the site has changed since. Each cell names its function. Each difference is marked *meant*, with why, or *not meant*.
4. **What `1103` carries:** a list of what a run records that a change doesn't, and the reverse. Seen so far, only a run has the folder of files, the dictionary as a whole and the details of people. Only a change has file texts, the languages it added, drafts and approvals.
5. **`1103` is corrected** to the table: its step 5 mends the differences not meant.

**How it is kept true.** By the test of step 2. `1103` as planned leaves both pieces of code behind one command, so the table and its test stay.

**Risk and upgrade.** None: a doc and a test.

**Size:** S, with what is read above.

## Acceptance criteria

- [ ] `docs/changes.md` has the table of step 3, for everything a change or an import can hold.
- [ ] `tests/undo-doc.test.ts` failed first, and fails for a kind, a reason or a finding that has no row. It reads no database, so it runs once.
- [ ] Every difference is marked meant, with why, or not meant. Each not meant that people can see is a story, or is named in `1103`.
- [ ] The two decisions are recorded here with the maintainer's answers.
- [ ] What is still undone with `crombolo site revert` is listed, each with whether it can become a change.
- [ ] What an import records that a change doesn't, and the reverse, is listed.
- [ ] `1103` is given its size from the table, and its criteria are corrected to it.
- [ ] Nothing in `packages/` changes in this story, so the release notes don't name it.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc and its test.
