# 1197 — Media serving and the back office’s pages are files of their own

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the first seams of `server.ts` cut, and its small decisions lifted, so that `createServer` begins to be read in parts.

## Context

Item 12 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), its first part. `1198`, `1199` and `1200` are the rest, and what is said here of order and of how things are passed holds for all four.

**A refactoring: nothing changes for people.** Measured with a script over the code and read on 2026-12-31, at the 0.118.0 branch (`552a0b692`); nothing was run. The lines will have moved by the time it is built: stories of 0.118.0 still change this file.

**What `server.ts` holds.** 11,398 lines, of which `createServer` is 10,329. 2,126 of those are its own; the rest is in the functions written inside it.

| Part | Lines today | Length | Goes to | Story |
|---|---|---|---|---|
| Start-up and wiring | 1048–4100 | about 3,050 | stays | — |
| `fetch`, `answerRequest`, `traced`, `answer`, `route` and what follows an answer | 4102–4537 | 436 | stays | — |
| Which answer a site request gets (`siteRoute`), and a post to an action | 4539–4925 | 387 | the post, 232, moves | `1198` |
| Ways into a workspace, Main and a preview | 4927–5804 | 878, 79 of them about files | ways in; the 79 go with media | `1200`, here |
| The middleware chain and the site's files | 5806–6563 | 758 | the chain | `1198` |
| The back office's handlers, and their route table | 6565–9363 | 2,799 | a file for each family | `1199` |
| `serveBackOffice` | 9365–9573 | 209 | the back office's pages | here |
| Stylesheets, scripts, media, people's pictures | 9575–9860 | 286 | media serving | here |
| Preview, developer tools and their report | 9862–10130, 10316–10402 | about 350 | stays | — |
| Page answers, and the scratch store's pages and orders | 10132–10314, 10404–11192 | 971 | page answers | `1198` |
| What it returns | 11196–11375 | 180 | stays | — |

**What this story moves needs little.** Media serving, with the 79 lines that say whether a workspace shows a file, reads ten values and `callerOf`, and gives five functions. The back office's pages read 15 values and five functions, and give one.

**What was wrong in the outline.** It put ten small decisions into one file, `server-decisions.ts`, before anything moved. Nine of the ten belong to a part that moves in one of the other stories, so each would have moved twice, and the file would have had no subject. Each now goes out with its own part: `finishChain`, `assertSiteTarget`, `missingPage` and `pageLifetime` in `1198`; what is audited, `typesWrite` and `formsReadOnlyBecause` in `1199`; `asksForLink` and `carriesSharedWayIn` in `1200`. `health` is left for here.

## When it is built

**After 0.118.0 is out, and before anything else of 0.119.0 touches the file.** Not during 0.118.0: stories still to be built there change `server.ts`, `1091` every route in it, and git doesn't carry a change made in the old place into a function that has moved.

1. `1186`, so that the list of long functions is there.
2. **`1197`, `1198`, `1199`, `1200`, one after another, by one builder, with nobody else in `server.ts`.** Four side by side would meet in the same imports and the same wiring.
3. At the same time, by others: `1201` (`core.ts`), `1202` (`documents.ts`), and `1187` to `1190` and `1192` to `1196`, which are about other files.
4. Then what changes behaviour: `1184`, `1172`, `1182`, `1093`, `1173` to `1176`, `1185` and the rest.

Last in the release was the other choice. It has few conflicts too, but every story before it is built and reviewed in the long file, and the largest move of the release would land just before it is cut.

**A mend to 0.118.x while this is going on** is made on 0.118's own branch first, then written again by hand where the code now is. A merge would conflict, or put it back into `server.ts`, so the builder looks at 0.118's branch before each of the four stories is closed.

## How each move is made

These rules are for the four.

- **One file, one `createX({…})`.** What a part shares is handed in once, as one object with a named type. No file imports `server.ts`.
- **What never changes after it is made is handed over as it is:** `db`, `config`, `paths`, `mediaStore`, and the `AsyncLocalStorage`s and `WeakMap`s that are shared.
- **What changes is handed over as a function that reads it.** `createServer` has ten: `drafts`, `holdingCopy`, `siteFilesChanged`, `tailwind`, `twoFactorKey`, `lossesTold`, `tellingLosses`, `failingWorkspaces`, `failingCheckedAt` and `goingLive`. Only `tailwind` is read across one of these seams.
- **`cache` and `renderer` keep their names.** In `createServer` they answer for the workspace in scope; `sharedCache` and `sharedRenderer` are Main's. A part is given the one it reads today, under the name it has today. The wrong one shows one workspace's content in another, with no error.
- **What is written further down is handed over as an arrow,** `(request) => ways.editorOf(request)`. A function declaration can be used above where it is written; the `const` that takes its place can't.
- **A move and a change are never one commit.** In a move, `git diff --color-moved=zebra --color-moved-ws=allow-indentation-change` shows nothing as new but imports, the wrapper and the wiring. What is lifted or written once comes in a later commit.

**The trap in this one.** `streamMemberFile` is given to `createCore` at the top, and an extension's job may ask for a file. Jobs start at `core.startJobs()` (3451), and more is awaited after it before `createServer` answers. As a `const` made where the code stands today, media serving wouldn't exist yet for a job in that gap. So `createMediaServing` stands **above** `core.startJobs()`, and below `workspaceScope` (3158), `images` and `mediaAccess`, which it needs.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Tests first, on the code as it is.**
   - `tests/served-headers.test.ts`: the status and every header for twelve cases: an open file, a resized image, an SVG, an HTML file, a PDF, a protected file, an earlier version, a file staged in a workspace, a person's picture, a stylesheet at its plain address, the same at its hashed one, and Tailwind's at its hashed one.
   - `tests/back-office-sign-in-first.test.ts`: `/agent`, `/device` and `/remote-approval`, signed out, with a search of plain, encoded and odd characters: where each sends the browser.
2. **`packages/server/src/media-serving.ts`,** a move. `createMediaServing({ db, mediaCache, mediaFiles, mediaStore, mediaAccess, images, caching, log, siteRequestAsked, workspaceScope, callerOf })` gives `serveSiteFile`, `serveTailwind`, `serveMedia`, `streamMemberFile` and `removeUnnamedFiles`. It takes `servePersonPicture`, `servedThere`, `shownInWorkspace`, `openedInWorkspace` and `heldByWorkspace` with it, which nothing else calls. `serveTailwind` is handed the stylesheet by its caller already.
3. **`packages/server/src/back-office/pages.ts`,** a move: `backOfficePage` and `serveBackOffice`, given the route table, `setup`, `authRoutes`, `backofficeExternal`, `api`, `readyExtensions`, `keepingSession`, `returnTo` and `canSendUserLinks` among others. It is made after the route table, and only a request calls it. The order inside is a rule and isn't touched: `authRoutes` before the Management API. A folder of its own, as `adapters/` and `seed/` have, since `1199` puts its files beside it, and `actions-api.ts`, `routes-api.ts` and others have the plain names.
4. **Lifted from what moved, a commit each, with a table of cases:**
   - `mediaKeptHow({ owner, isProtected, lifetime, tagHeader })`, the headers of a file, and `carriesScript(contentType)`, whose pattern is written twice.
   - `namesFile(eb, url)`, the condition written in both `removeUnnamedFiles` and `heldByWorkspace`.
   - `signInFirst(backOfficePath, url)`, for the three pages. `signInLocation` (`site-access.ts`) makes the same address but passes it through `localReturnUrl`. If step 1's test says the two agree for these three, it is used and nothing new is written.
5. **`packages/server/src/node-health.ts`:** `healthOf(state)` from `health` (3398). `createServer` reads the state and calls it. The table has a node of each role that is behind, holding, paused and in compatibility mode.
6. **The guard tests are taught,** each in the commit that moves what it reads:
   - `tests/server-bundles.test.ts`, "a web node serves no back-office bundle route", cuts `server.ts` at `async function serveBackOffice(` and looks for `pluginApiRoutes.handle(` after it. It reads `back-office/pages.ts` for that, and still `server.ts` for the call behind `servesBackOffice`.
   - `tests/vouch-boundary.test.ts` lists the files a request's package reaches. It gets the whole of `back-office/`, read as a folder, or it would pass by not looking.
   - `1186`'s list: `serveBackOffice` (193 lines of its own) goes from one file to another at the same length.
7. **Docs.** `docs/development.md`, "Structure", says what `server.ts` still holds and where the rest is. `docs/architecture.md` names `route()` in `server.ts`, which stays.

**Nothing to teach** in the tests that read every file under `packages/*/src` and so follow a move by themselves: `settings-list`, `kept-texts`, `names-before`, `area-names` and `covered-in-main`. `main-writes` and `answers` read the tests, and `backoffice-dialogs` the plugin. `locked-writes`, `ids-ask-what-opening-asks` and `writers-to-main` read the route table of a running site.

**What may break.** The three things above: Main's cache for a workspace's, a value held as it was, and the gap at start-up. The first is tried by `workspace-sites` and `media-seen-by-link`; the third by the source test below.

**Size:** M.

## Acceptance criteria

- [ ] The two tests of step 1 are written and pass before anything moves, and pass unchanged after.
- [ ] Media and the back office's pages are served by files of their own, and neither imports `server.ts`.
- [ ] `mediaKeptHow`, `carriesScript`, `healthOf` and the address of the sign-in are tried by tables with no site.
- [ ] A test over the source fails where `createMediaServing` is called below `core.startJobs()`.
- [ ] Each file is given the `cache` it had: no part is handed `sharedCache` that read `cache`.
- [ ] `media-access`, `media-seen-by-link`, `media-rendering`, `person-pictures`, `cache-headers`, `workspace-sites` and the extensions' tests pass unchanged.
- [ ] The tests there were before pass on SQLite and Postgres. None is changed but the two guard tests named in step 6, and those only in which files they read.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases. No operation is added, so nothing joins them.
- [ ] `bun run generate` changes nothing. No command, setting or migration is added.
- [ ] `createServer` is shorter by about 550 lines, with the figures here, and `1186`'s list is brought up to date.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now.
