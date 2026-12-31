# 1232 — Who may see a page is kept with the page

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1088, 1119, 1123

## Story

As someone who looks after a site, I want who may see a page to be part of the page, so that it is copied, moved, binned, undone, approved and sent to another site as the page's words are, with no rule written for each.

## Context

Asked for by the maintainer, 2026-12-31, as one of the Umbraco features that Crombolo carries in a harder shape than it needs.

Read in the 0.118.0 code, 2026-12-31, and nothing run.

**How it is kept today:**

- **In Main:** `public_access` and `public_access_rule` (migration 014), an entry for each protected page with its sign-in and no-access pages, and the member groups and members let in, by name.
- **In a workspace the rule is already kept with the page.** Since `460` it is one value on the workspace's copy (`workspace_document.access`, migration 112). It is compared, shown among the changes, settled where two differ, approved, published and sent to another site as one value of the page.
- **The nearest protected page above governs.** A page under one has no rule of its own.

So half of what this story asks is there. What is left apart is Main's two tables, and the cases that have a rule written for each:

| Case | Where |
|---|---|
| A copy, a blueprint and a page made from one | `packages/data/src/repositories/rule-of-copy.ts` |
| A deletion, and an undo of it | `kept-limits.ts`, `limits-back.ts`, `limits-opened.ts`, `limits-since.ts` |
| A sign-in or no-access page that another page uses | `access-pages.ts` |
| An import that says nothing of a rule | `packages/transfer/src/rules-left.ts` |
| A member group renamed or missing | `packages/server/src/member-group-names.ts`, `member-groups-missing.ts` |

**The premise is wrong in one thing, and it matters.** The story says these cases would go once the rule is a value of the page. Most wouldn't. They are there because of the page *above*:

- A page copied out from under a protected one has no rule to take along. Someone has to find the one that governed it, and give the copy that.
- A page put back by an undo must not be open to more people than before, whatever has happened above it since.
- A sign-in page can't go while a page names it, wherever the name is kept.

A value in the page's version answers none of these. And it brings questions of its own: a rollback would bring back an old rule, perhaps a wider one; a group renamed or a member erased would have to be changed in every old version; and a rule is the same in every language, where versions are kept by language.

**Media is another shape.** Its rules are in `media_access` and two tables beside it, with settings on the item itself: who may read, who may change, and what new files in a folder get. It isn't this story's.

## What it waits for

`1088` puts an item's place, in Main and in a workspace, in one module, and the cases above all ask for the page above. `1119` and `1123` take away what is done in Main directly. All steps but the first wait for them. Step 1 is firm now.

## To decide

**1. What the story is, now that the premise is known.**

| | Means | For | Against |
|---|---|---|---|
| **A, one function says who may see a page after anything is done to it** | The rule stays where it is. The cases above ask one function, with a table of what each does. A page's History tells when its rule was changed | What was wanted: no rule written for each case, and a new operation that forgets it fails a test. Nothing stored changes | Main keeps its two tables |
| **B, A, and Main's rule is one value on the page's row** | As in a workspace, so both are read the same way | One shape. The tables go, in two releases | A migration over who may see what, for a gain only in the code |
| **C, as first written: in the page's versions** | A rollback, a compare and the history show it as a field | The history is complete | The questions above, each one to settle, and most cases stay |

I recommend A. B can follow if the two tables are still in the way.

**2. Whether History shows a change of the rule.**

| | Means | For | Against |
|---|---|---|---|
| **A, as a line** | "Public access changed", when and by whom, with the change that did it. It isn't restored from there | Answers "since when is this closed?" | Someone may look for a way to restore it; the dialog is where it is changed |
| **B, not shown** | Only the change's page says it, as now | Nothing to build | You have to know which change to open |

I recommend A. Which groups are let in is shown only to somebody with *Public access* on the page.

**3. A page that inherits.**

| | Means | For | Against |
|---|---|---|---|
| **A, it goes on having no rule of its own** | Who may see it follows the page above, and a move changes that, as now | Nothing changes for visitors | The cases above stay, in one place |
| **B, the rule is written onto each page** | Every page says who may see it | No page above to look for | A rule changed at the top must be written to every page below. Nobody could tell which were meant |

I recommend A.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The list, and a test for each case.** Every reader and writer of a rule: about 50 files name one. Each case has a test in `tests/`, by what a visitor gets: before, after, and undone. Those that have none get one. They pass before anything is changed, and are not edited after.
2. **Read the five places of the table again** once `1088`, `1119` and `1123` are in.
3. **The function:** `ruleAfter(operation, own, aboveBefore, aboveAfter)` in a file of its own in `packages/data`, tried with a table of every operation of `938`. It answers what the page's own rule is to be: as it is, the one that governed it, or none.
4. **The cases move to it, one a commit,** with their tests unchanged: a copy, a blueprint, a move, a deletion, a restore, an undo, an import, a change from another site.
5. **The guard:** `tests/access-one-place.test.ts` lists the files that may write a rule, and fails for another.
6. **History** gets its line, from the change that recorded it (`publicAccessChanged` keeps the rule before and after), in `page-history.ts` and `history-model.js`.
7. **The docs:** `docs/permissions.md` has one table of the cases in place of its paragraphs. `docs/changes.md` points at it.

**What is risky.** A page left open to more people than before. So step 1 comes first, on both databases, and no test of it changes in the commit that moves its case.

## Acceptance criteria

- [ ] Every case in the list of step 1 has a test that passed before the change and passes after, unchanged, on SQLite and Postgres.
- [ ] A site upgraded from 0.118.0 lets in and keeps out the same people on every page, protected ones in a workspace, in the recycle bin and in a blueprint among them.
- [ ] One function answers what rule a page has after each operation, tried with a table that has every operation of `938`. An operation added without a row fails a test.
- [ ] No other code decides it, and a guard test fails where some is added.
- [ ] A rule changed in a workspace is asked about at the publish and put back by an undo, as now, and is a line in the page's History.
- [ ] `crombolo content access show`, `set` and `clear` work as before, with `--workspace`; no command is added.
- [ ] The pairs and sequences of `938` set, change and remove a rule beside each other operation on a page.
- [ ] There is no migration.
- [ ] The docs and release notes have it.

## Design

None for the rule itself: the *Public access* dialog stays. The line in History is drawn on `1235`'s board, which draws that tab.

## Size

M for what is recommended. L for B, and more for C.
