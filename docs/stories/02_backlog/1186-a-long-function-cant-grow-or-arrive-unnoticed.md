# 1186 — A long function can’t grow, or arrive, unnoticed

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1100

## Story

As a maintainer, I want a test that knows every long function and its length, so that the ones that are split stay split, and a new one is a choice somebody made.

## Context

Item 17 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and the first of its stories to be built, so that each of the others shortens its list. `AGENTS.md`, "Code shape", names this story and its test already.

Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move. The measuring alone was run, by a script outside the repository.

**The proposal's counts are too low.** Its script matched braces, and passed over a function whose parameters or answer have braces in their types: `checkBundle`, `runCheck`, `stageSite` and the transaction of `syncOnce` among them. With a real parser, the same commit (`44c7747d4`) has 87 functions of 150 own lines or more, where the proposal says 58.

| | Proposal | The same commit, parsed | Now |
|---|---|---|---|
| 60 own lines or more | 444 | 537 | 536 |
| 100 or more | — | 178 | 183 |
| **150 or more** | **58** | **87** | **89** |
| 250 or more | — | 34 | 35 |
| 400 or more | — | 18 | 19 |

That is of 48,661 functions in 3,319 files, in 1.2 seconds. 86 of the 89 are in `packages`, 3 in `scripts`. The work of 0.118.0 has made several longer since the proposal: `createWorkspacesApi` by 93 lines, `createCore` by 51, `applyBundle` in `remote.ts` by 42.

**The repository has no parser to do this with.** Its TypeScript is 7.0.2, whose package gives a compiler to run and no parser to call; `373` waits for the one that does. Nothing else in `bun.lock` parses TypeScript. Biome's own rule counts the functions written inside a function, so it can't be used.

**Own lines** are the lines of a function's body not covered by a function inside it that spans more than one line. An arrow on one line is part of the line it is on.

**The 89 today,** own lines, by file. The list is made again when this is built.

| File | Functions |
|---|---|
| `server/src/server.ts` | `createServer` 2,689, `apiExtensions` 297, `renderPageOnce` 210, `serveBackOffice` 193 |
| `server/src/core.ts` | `createCore` 1,045 |
| `server/src/workspaces.ts` | `createWorkspacesApi` 1,030, `copyChange` 174 |
| `server/src/change-transfer.ts` | `stageSite` 612, `createChangeTransfer` 588, `stageInto` 442, `stagePage` 256, `exportChange` 186, `exportWorkspace` 156 |
| `server/src/workspace-requests.ts` | `createWorkspaceRequests` 538, `mergeWithoutApproval` 154 |
| `server/src/remote.ts` | `createRemote` 515, `applyBundle` 293, `manageBundles` 207 |
| `server/src/config.ts` | `configFrom` 505 |
| `server/src/workspace-schema.ts` | `createWorkspaceSchema` 494, `planOver` 282 |
| `server/src/bundle-install.ts` | `installBundleContentAs` 409 |
| `server/src/ports.ts` | `createDeps` 364 |
| `server/src/releases.ts` | `createReleases` 319 |
| `server/src/staging-again.ts` | `stageOn` 306 |
| `server/src`, others | `createPageComments` 242, `readUndo` 231 and `askedOf` 150 (`change-undo.ts`), `siteStatus` 226, `exportSite` 218, `createWorkspaceGoLive` 202, `reconcile` 195 (`linked-state.ts`), `stage` 183 (`import-staging.ts`), `pageAction` 182, `noNodesPage` 171, `checkComponents` 164, `createTranslations` 164, `answerHere` 153 (`routes.ts`), `validateServerBundles` 152, `moving` 151 (`remote-changes.ts`) |
| `server/src/seed` | `compileSeed` 490, `exportSeed` 254, `convert` 159 |
| `transfer/src` | `checkBundle` 846 and `threeWayPlan` 277 (`check.ts`), the transaction in `revertRun` 511, `applyBundle` 489 (`import.ts`), `checkRevert` 429, `loadBundle` 283, `exportBundle` 208, `planPeople` 180, `applyPeople` 153 |
| `schema/src` | the transaction in `syncOnce` 615, `runCheck` 491, `validateSchemaSet` 282, `loadSchemaDirectory` 177 |
| `content/src` | `apply` 419 and the transaction in `runWorkspaceMerge` 348 (`workspace-merge-run.ts`), `createDocumentOperations` 381, `createMediaOperations` 349, `createNodeOperations` 206, `createElementOperations` 179 |
| `data/src` | the transaction in `#write` 376 (`content-types.ts`), `#mergePage` 230, `#rollbackRows` 186 and `treeItems` 154 (`documents.ts`), `runQuery` 218, `apply` 175 (`custom-tables/schema.ts`), `begunFromLive` 161, `eachAffected` 161, and `up` in the migrations `content.ts` 244 and `identity.ts` 157 |
| `cli/src` | `copySite` 243, `importStartupBundles` 234, `actionOf` 222, `planConversion` 215, `run` 191 (`site/revert.ts`), `planMigration` 160, `run` 159 (`upgrade/check.ts`), `applyToRemote` 156, `componentMarkup` 153, `run` 151 (`site/deploy.ts`) |
| Other packages | `#buildFrom` 309 (`published-cache.ts`), `route` 234 (the delivery API's `handler.ts`), `stockShopify` 185, `runConformance` 164 |
| `scripts` | `liveIn` 199, `demoDocs` 194, `main` 170 (`vendor-backoffice.ts`) |

Stories `1187` to `1202` shorten part of these. The others stay on the list until somebody opens them.

**What it waits for:** `1100`, which ends 0.118.0. Every step is firm; only the list's contents change.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **A parser.** `@babel/parser` as a dev dependency: it is plain JavaScript with no program to install, reads TypeScript and JSX, and is never shipped. TypeScript 5.9 beside 7 was passed over, as both install a `tsc`.
2. **The measuring,** test first. `scripts/long-functions.ts` exports `functionsOf(text, path)`, which gives each function's name, own lines and lines in all. `tests/long-functions.test.ts` tries it on small texts: a function inside a function, a one-line arrow, a method, a callback with no name, braces in a type, JSX.
   - A name is the chain of what encloses it, never a line number: `createRemote > applyBundle`. One with no name is called after the call it is given to: `syncOnce > db.transaction(…)`. Two alike in one file are numbered.
3. **What is read:** `packages/*/{src,plugin,bin}` and `scripts`. Left out: tests, what is generated or vendored, `dist`, and templates.
4. **The list.** `bun run long-functions` prints every function of 60 own lines or more. `tests/long-functions.json` holds each of **150** or more as `{file, name, lines, why?}`. `--write` brings lengths down, takes out what is gone or short now, and records moves, keeping every `why`. It lists nothing new and raises no length: that is done by hand, so that it is a choice. 150 was decided by the maintainer, 2026-12-31, with the proposal.
5. **`why`** is only for what is meant to stay long: the migrations' `up`, `noNodesPage`, `runConformance`, tables of routes, ordered start-ups. The rest have none, which says that they are there to be split.
6. **A move is no arrival.** `1197` to `1202` move long functions to files of their own, where what encloses them changes too. So one that isn't listed is matched with a listed one that is gone, by the last part of its name: `createServer > serveBackOffice` and `serveBackOffice` in another file are one function. If it is no longer than its listed length, it has moved: the test passes, and `--write` records the new file and name. If it is longer, it has grown. Each listed one is matched once, and where two could match, the test asks for the list to be changed by hand.
7. **The test** fails where a listed function has grown by more than five lines over its listed length, where one not listed has reached 150 and is no move, and where a listed one is gone. It says which, its length, and what to do: split it, list it with a `why`, or run `--write`. One that shrank fails nothing; the story that shrank it runs `--write`.
8. **`docs/development.md`**, a short section "How the code is shaped": read, decide, write, and this test. `AGENTS.md` loses "once it is built".

**Risk.** Nothing in the product. A test that is too strict is turned off by people: the five lines of slack and the `why` are there for that. Slack is measured from the listed length, so it can't creep.

## Acceptance criteria

- [ ] The measuring is tried on texts made for it, among them a function with braces in its types, which the first script missed. The test is written first and fails.
- [ ] `bun run long-functions` lists each function with its own lines, and the figures of that day are in this doc.
- [ ] The test fails for a listed function that grew by more than five lines and for a new one of 150, tried by a fixture, and passes for one that shrank.
- [ ] One that moves to another file, or out of the function around it, passes where it is no longer than it was, and `--write` records where it is now with its `why`. One that moves and grows fails. Both are tried by a fixture.
- [ ] `--write` never lists a new function and never raises a length.
- [ ] Each one left long on purpose has its reason in the list.
- [ ] The test takes under ten seconds and starts no site.
- [ ] The parser is a dev dependency alone: no published package names it.
- [ ] `docs/development.md` says how the code is to be shaped and what the test asks.
- [ ] No test there was before is changed. Nothing here touches a database, so the new test runs on SQLite alone.
- [ ] No `crombolo` command and no operation is added, so nothing joins the pairs and sequences of `938`: `bun run long-functions` is for the repository only.
- [ ] Nothing is in the release notes, as nothing changes for people.
