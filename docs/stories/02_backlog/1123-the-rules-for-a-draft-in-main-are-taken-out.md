# 1123 — The rules for a draft in Main are taken out

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.119.0
**Depends on:** 1119, 1121, 1122

## Story

As a developer, I want the code and the tests that ask what a draft in Main means to be gone, so that the rules of where an item is are written once, without a state the site no longer has.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Stories 899, 926, 969, 981, 1044, 1061 and 1075 each mended a meeting of a draft in Main with a workspace. With `1119` and `1121` Main has no draft, and what was built for one has nothing to do:

- `publishes-shared-draft`, and what is agreed to at a publish because of it.
- The draft's part of what is in the way of a scheduled workspace (story 817).
- Two of the four states of a page that story 926 set out.

## Plan

**The list,** from the code:

| What | Where |
|---|---|
| `publishes-shared-draft` (`SHARED_DRAFT`), `draftAgreement`, `namesDraft`, `acceptedIn`, `draftsNamed`, `acceptedAgain`, `draftPinned`, `draftMoved`, `draftPublished` | `packages/content/src/workspace-merge.ts` |
| The question at a publish, a release, a request and an import | `workspace-merge-run.ts`, `workspace-acceptance.ts`, `workspace-requests.ts`, `import-staging.ts`, `change-transfer.ts` (where a taken change is published) |
| The draft in the way of a scheduled workspace (`817`) | `scheduled-in-main.ts`, `workspace-go-live.ts` |
| `sharedEdited` of `WorkspacePageMerge`, and going out from what is live and not the draft | `documents.ts`, `exportWorkspace` in `change-transfer.ts` |
| `draftInMain`, `mayDraftInMain` (`716`, `720`), if `1119` left any | `packages/content`, `workspaces.ts` |
| *A draft a page had on top* in `notBack` | `change-undo.ts` |
| The texts, and the back office's drawing of them | `kept-texts` and `answers` tests, the plugin |

**What stays.** `behind` and `liveElsewhere`: a language left behind by a shared value isn't a draft, and is still published with the next shared change. `document.edited`: the back office's own client reads it, for a page that is down too. `settleMain` (`1121`) and `#pendingIn` for as long as a site can come from 0.117.0. `accept` still takes the old id from an older client and does nothing with it.

1. **`expectUndamaged` first:** `storedDamage` in `stored-damage.ts` names a live language of Main with a draft, and `tests/support/undamaged.ts` fails for it. `crombolo content check` leaves it out while an older server is seen, as `settleMain` is still to come. Every test that then fails is one of those below.
2. **The rules,** one row of the table a commit, the module's callers with it.
3. **The tests.** About 30 files name the question. `workspace-main-drafts*`, `scheduled-drafts` and `scheduled-release-drafts` go or become a second workspace that changes the page; the rest lose `accept`, and the state *draft* of `InMain` and *down* with a draft in `support/workspace-operations.ts`, which leaves two states. Each one removed is listed here with why.

**Tests,** failing first: the damage check over a draft written by the repository; then the suites, on both databases.

**What may break.** A workspace approved or scheduled on 0.117.0 keeps the old id in `go_live_accepted` or its request: it is read past, as `1121` has given that workspace the draft itself. A change recorded with a draft is still undone: what it was before is Main's one version.

**Order and size.** L, not M: little to decide, but eight files of rules and some thirty of tests. After `1119`. `1091`, `1094`, `1087` and `1145` wait for it.

**Also dead by then,** to be taken out here if nothing calls them (read 2026-12-31): `askBeforeServing` and `toServe`; `asPublished` and what it switches; `StagedChange.drafts`, `draftOver`, `draftLanguages` and `NEWER_DRAFT_BESIDE`; and in Main `publishRefusal`, `branchRefusal` and `newPageRefusal`, but for a member type.

## Acceptance criteria

- [ ] The story lists, before anything is removed, each rule, answer and test that exists for a draft in Main, from the code and not from this context.
- [ ] Each is taken out, with the texts people saw for it. `tests/answers*.test.ts` and `tests/kept-texts*.test.ts` pass, and say why a text went.
- [ ] `expectUndamaged` fails where Main holds a draft, so that every operations test holds the site to it.
- [ ] A test removed is listed with why. One that tried something still true is rewritten for a workspace, not removed.
- [ ] `docs/workspaces.md` and `docs/changes.md` say what holds now, and no longer what a draft in Main does.
- [ ] `1087` is written after this, from the rules that are left.
- [ ] Tested on SQLite and Postgres.
- [ ] No new `crombolo` command: it takes rules away. No operation added, so nothing joins the pairs and sequences of `938` beyond what `1124` moves.
- [ ] Release notes.
- [ ] No test of this story's is left that has a server write to Main: `aboutMain('1123')` and `writesMain: '1123'` are used nowhere, the rows of `docs/testing.md` under this number are gone, and the number in `tests/main-writes.test.ts` falls with them. As the last of them it takes the option away too: `packages/server/src/main-written.ts`, and what reads it.
