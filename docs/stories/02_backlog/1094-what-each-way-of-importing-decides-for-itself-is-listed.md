# 1094 — What each way of importing decides for itself is listed

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1090, 1119, 1120, 1123

## Story

As a developer, I want to know what an import decides after its check, straight to Main and staged, so that how to make the two one can be chosen from what is there.

## Context

Part 3 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md), accepted by the maintainer 2026-12-30. Every import starts with one check (`checkBundle` in `packages/transfer/src/check.ts`), which says of each item whether it is made, updated or left, and which fields are kept. Then one of two writes it:

- **Straight to Main:** `applyBundle` in `packages/transfer/src/import.ts`, 872 lines, in one transaction. It runs the check again itself.
- **Staged into a workspace:** `stageSite` in `packages/server/src/change-transfer.ts`, about 885 lines of the file's 6,343. It works out each page as it would be after the import, and writes that into a workspace, published later.

`978` to `985` are eight stories of the staged one's answers differing from the other's, and `1085` another.

**What has changed since this was written.** Read in the code of the 0.118.0 branch 2026-12-31, nothing run.

- After `1119`, `1120` and `1222` whatever a person imports, pushes, pulls or deploys to a site that has content is staged. For a person, the two answers for one import are gone.
- **Two things are still written straight to Main:** a new site's first content (`serve.ts`, and `firstContent` in `bundle-install.ts`), and an extension's own content when it is installed or updated (`applyExtensionContent` in `server.ts`, `applyContent` in `bundle-admin.ts`). The second is on a site that has content, so it does meet what is there already. An earlier plan here missed it.
- What is left to mend is that **the check decides, and the staging decides again.**
- `stageSite` is also called without a plan: by `serve.ts` for content files at a start, and by `changes/from-site` (`crombolo changes stage`), where it decides everything itself.

## A first reading

`asImport` is on 37 lines of `change-transfer.ts`; one is its type and one another method's name. To be done again in step 1, as `1078` to `1082`, `1090`, `1123` and `1222` change these lines.

| About | Where, in `stageSite` | Has the check's plan got it? |
|---|---|---|
| Where an item goes, and its order | `goesInto`, `parentIn`, `placeSide` where there is no plan, `ordersIn` | Partly: `moveTo`, `order`. Goes with `1090` |
| What the person answered | `readAnswers`, `keptOut`, `keepsRest`, `answeredState` | Yes |
| Names | `namesInFile` | Yes, `names` |
| Rules left as they are | `rulesLeftBy` | Yes, `rulesLeft` |
| Left out, as something above it is in the bin | `binnedAbove` | Only for the item itself |
| What is live in each language, and what stays down | `staysDown`, `asImported` | No |
| What the file doesn't say stays as it is here | `unsaidAsHere` | No |
| What it is measured from, and what no import deletes | Near the start | No |
| A draft kept | `draftsHere` | Not needed: goes with `1123` |
| Which workspace it goes into | Three lines near the end | Not of an item: `whichWorkspace` in `1192` |
| Files deleted, what it brought, the record of the import | The writes | Writing, not a decision |

About ten lines are decisions the check hasn't made. The list is short.

**`import.ts` decides after the check:** the parent of a made item and of a folder, where a restored one goes, the order (`1090` takes these), who may see an item, media access, redirects, and what is taken down or published.

**`compile.ts` decides before it:** keys, what is under what, whether a type may be placed there, a name already taken, the order, and which languages are live. All but the name and the parent are read from the files alone.

**What the plan's item would have to say, besides what it says now:** the parent of a made item; that it is left out because of what is above it; what is live in each language and what stays down; who may see it; what the file doesn't say; the order its parent ends in; redirects left; and what is to be remembered as brought.

## To decide

**What writes the content that goes live in one step:** a new site's first content, and an extension's own if it stays so (decision 2 of `1222`). Nobody using a site sees the difference, except in time and in what they can undo.

| | For | Against |
|---|---|---|
| **C: the straight writer stays for these two, and only writes the plan it is given** (recommended) | The least change, and a first start is as fast as now. On a new site there is nothing to decide against | Two that write remain. An extension's content and first content are still undone by the undo of an import (`1103`) |
| **A: it is staged and published at once, as any import** | One path, one undo, one record | A new site pays for a workspace and a publish for each item. The straight writer does things only an extension needs (its root, its shop types, what it takes over), which staging would have to learn |
| **B: both write one plan, for any site** | Nothing is ruled out | Keeps a way to write to a site with content that nothing uses after `1222` |

If `1222` decides that an extension's content is staged, C is for a new site alone.

## What it waits for

`1090`, `1119`, `1120`, `1123` and `1222`. All of them change the lines listed. The decision above needs none of them.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

**Recommended: this is the first step of `1095`, and the two are closed together.** The first reading shows the list is short. Kept apart, it is:

1. Once the five are in, read `stageSite`, `stagePage`, `applyBundle` and `compile.ts` again, and correct the tables above, line by line.
2. Write the type of the plan's item as it has to be, in this doc.
3. Only if the maintainer leans to A: time the large site of `945` as a new site's first content, written straight, and staged and published, with memory, on SQLite and Postgres. The script isn't kept.
4. Correct `1095`'s criteria to the decision.

**Size:** S. It goes if folded into `1095`.

## Acceptance criteria

- [ ] Each place where `change-transfer.ts` asks whether it is an import is listed as a decision, which the check made already or should make, or as writing.
- [ ] The same for what `import.ts` decides after the check, and for what `compile.ts` decides before it.
- [ ] What the check's plan has to say of an item for neither to decide is written down.
- [ ] If A is still open, it is measured as step 3 says, with the figures here.
- [ ] The maintainer's decision is recorded here, and `1095`'s criteria are corrected to it.
- [ ] Nothing in `packages/` changes, so there is no test, release note or migration.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
