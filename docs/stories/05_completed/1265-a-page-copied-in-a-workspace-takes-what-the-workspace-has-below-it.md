# 1265 — A page copied in a workspace takes what the workspace has below it

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who limits what an editor may open, I want a page copied in a workspace to bring only what the workspace has below it, so that a copy never holds a page that the workspace has moved out of the editor's reach.

## Context

Found 2026-12-31, while `1247` was built. In a workspace, a page that has been moved is where the workspace put it, and what an editor may open there goes by that place. A copy of the page it was moved out of still took it along, because the copy read the pages below from Main, while the check of what the copier may read (`990`) read them from the workspace. So the check never asked about the page, and the copy, which was in the editor's reach, held it as the workspace had it, with its unpublished words.

It was so for two kinds of people: an editor whose start page holds the copied page and not the one the other was moved into, and one whose group is refused *Read* where it was moved. Since 0.116.0, the first release in which what may be opened in a workspace goes by its moves.

It went wrong the other way too: a page the workspace had moved into the branch was asked about and not copied.

**Decided 2026-12-31:** the copy and the check read one tree, the workspace's. The copy isn't refused: a page moved away is no longer part of what is copied.

## Implementation

- **One reading** (`#belowHere`, `packages/data/src/repositories/documents.ts`): what is below a page, by its parent, from `pagesBelow` and where the workspace has each. `placesToCopy`, which the check asks, and the copy itself both use it. A page whose move is lost, as Main has deleted what it was moved into, stands where Main has it (`1247`), and is copied and asked about there.
- **Where the workspace has the page being copied** decides too, not where Main has it. Main may have binned, since, what the workspace had moved elsewhere. The check then asked about nothing below it, while the copy took it all; both ask and take now. The ten minutes of random sequences found this: the first shape of this mend had the copy leave those pages out.
- **The order** is the workspace's too: a branch it had put in another order was copied in Main's.
- **What is decided** is two pure functions, `childrenByParent` and `inPlacedOrder` (`packages/data/src/repositories/branch-here.ts`).
- **A page moved in** from where the copier may not read is asked about, as it was before, and the copy is refused with a count and no names. Whoever may read it gets it in the copy.
- **In Main** a copy is as it was.

### What else copies in a workspace, read for the same slip

- **A page duplicated alone**, and a blueprint made from a page: they take one page and nothing below it.
- **A change copied or moved to another workspace** (`workspace-copy.ts`): it takes one page, and what is below it (`directlyBelow`) is read with the workspace's moves.
- **Library items**: copied one at a time. A folder isn't copied. **Media**: not copied in a workspace.
- **`crombolo content copy --descendants`, MCP and both APIs** use the same operation as the back office.
- There is no copying of a branch to another language.

## Acceptance criteria

- [x] In a workspace, an editor's copy of a page holds nothing of the pages the workspace has moved out of it, by name or by words, in the copy's tree, the search, the workspace's list of changes and its preview: `tests/copied-as-the-workspace-has-it.test.ts`, for a start page and for a page's permissions. Before, both copies held the moved page, the one below it and its unpublished words.
- [x] An administrator's copy holds the same pages: the same tests.
- [x] What the workspace moved in is copied for whoever may open it, which failed before, and refuses the copy for whoever may not, with nothing copied, which it did before too: the same file.
- [x] The pages below come as the workspace has them, ordered, renamed, binned and made: the same file, failing first.
- [x] A copy in Main, and in a workspace that moved nothing, is as it was: `tests/content-tree.test.ts` and the same file, both passing before as well.
- [x] What is decided is pure, with tables of cases: `tests/branch-here.test.ts`.
- [x] The pairs and sequences of `938` passed over a copy of what a page had been moved out of. They do it now, and one sequence is kept. The random sequences run each night (`1033`) are wider by that: a copy is no longer passed over once the workspace has moved something, so a seed does other steps than before.
- [x] It holds whatever Main has done since with the page the workspace moved: binned it, moved it, restored it elsewhere, or moved or binned what was below it; and once Main has deleted it for good the copy is refused: the same file. Binned in Main, an editor's copy held a page they may not open, before. Two sequences are kept. Ten minutes of random sequences over pages after the mend, 3,882 of them, found no fault in what is copied.
- [x] The same tests pass on Postgres.
- [x] No new `crombolo` command, and none changed. The release notes have it under `### Security`.
