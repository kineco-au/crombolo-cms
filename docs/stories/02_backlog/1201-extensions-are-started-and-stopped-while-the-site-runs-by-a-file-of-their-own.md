# 1201 — Extensions are started and stopped while the site runs by a file of their own

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want what a running site does to an extension decided by a function, and the code that does it in its own file, so that start-up reads as its ordered steps.

## Context

Item 13 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md).

**A refactoring: nothing changes for people.** Measured and read on 2026-12-31, at `552a0b692`; nothing was run.

`packages/server/src/core.ts` is 2,146 lines. `createCore` is 1,834, and 906 of those are its own: an ordered start-up, most of which is right as it is. What can leave:

| Part | Lines today | Length | Reads |
|---|---|---|---|
| The start-up's checks of packages, middleware and the site's tables | 390–408 | 19 | `config`, `bundlePackages` |
| What an extension is given when it is called: `createServerBundles({…})` | 1094–1210 | 117 | 18 names |
| Extensions started and stopped while the site runs: `tablesOf`, `takeOut`, `unmount`, `letGoOf`, `retireProcess`, `stopProcess`, `setFailed`, `startLive`, `reconcile`, `settle`, `settingsMissed` | 1230–1436 | 207 | 20 names |

The second gives `bundles` and the media folders; the third gives `settle`, `settingsMissed`, `stopProcess` and `retiring`, which the stop of the server waits for.

**What is shared, and how it changes.** This is where the split goes wrong:

| | How it changes | How it is handed over |
|---|---|---|
| `config.bundles` | Replaced during start-up (355, 389, 440), and once running changed **in place** (`splice`, `push`). `createServerBundles` and the webhooks are given the array itself | Read from `config`. No one keeps the array but those who do today |
| `chains` | Replaced in the loop that opens the database (441), then changed in place | The array, handed over after the loop |
| `bundlePackages`, `extensionProcesses`, `failedExtensions` | In place | The arrays |
| `bundleMediaFolders` | Replaced once at start-up (1224), then in place; read by `createCore`'s own answer | A map made once and filled, by the file that owns it |
| `routeTable`, `bundleDispatch` | Set later, by `createServer` (`setRouteTable`, `setBundleDispatch`) | A function that reads it |
| `retiring`, `settling` | Only here | Owned by the new file |

**The checks written twice.** Start-up runs `validateServerBundles` and `bundleEventProblems` over all (391–394) and `resolveBundleMediaFolders` after mounting; `startLive` runs the same over one, and its routes against those there. What follows differs on purpose: at start-up the site doesn't start, and running it goes on without the one.

## When it is built

After `1186` and after 0.118.0 is out, beside `1197` to `1200`: nothing here moves anything in `server.ts`. Before `1182`, which rewrites `onMissed` and `onPutBack` and already waits for it. Those two (1572–1589) stay in `createCore` and call `settle` and `settingsMissed` as they do.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Tests first, on the code as it is.** `extension-live-start` and `extension-settings-live` try starting, turning off, removing, a clash of routes, two servers, and settings saved while it answers or starts. What they lack is the order start-up goes in, `tests/start-up-order.test.ts`: a package that can't be mounted, a middleware listed twice and a wrong table of the site's are each refused, in that order where there are several, with the database left as it was.
2. **`packages/server/src/live-extensions.ts`,** a move: `createLiveExtensions({…})` with the 207 lines, given the shared things as the table says. `createCore`'s stop asks it for the processes still leaving, and stops them with the rest.
3. **`packages/server/src/extension-host.ts`,** a move: `createExtensionHost({…})` with `createServerBundles` and its hosts, giving `bundles` and the folders. `siteContentLocked` is written far below and goes in as an arrow. `config.bundles` is read at the moment it is today, after the loop.
4. **`extensionStep(state)`,** lifted from `reconcile`, pure, with a table: wired by import, gone, no server half, off, not granted, another version, the same settings, other settings, not running. It answers *leave*, *leave until a restart*, *stop*, *unmount* or *start*. `reconcile` reads, asks and does.
5. **`packageProblems(bundles, packages, version)`** for both, with what follows left to each caller, and `startupRefusal(config, packages)`, which gives the sentence start-up is refused with, or nothing, in today's order: packages, middleware, the site's own.
6. **The guards.**
   - `biome.json` keeps the back office and the APIs out of the worker's core by a list of files. Both new files join it, or the rule stops holding for the code that moved.
   - `tests/server-bundles.test.ts`, "the server mounts exactly what the configuration listed", looks for `bundles: config.bundles` in `core.ts`. **It would still pass after the move, for the wrong reason:** the webhooks have the same words (901). It is pointed at `extension-host.ts`.
   - `1186`'s list: `createCore` goes down. It stays on it, with "an ordered start-up" as its reason.
7. `docs/development.md`, "Structure", names the two files, and has the order of start-up written once.

**Naming start-up's phases as functions called in order is dropped.** Each phase leaves several values for the next, so each would hand on a bag of them, and the order, which is what matters, would be read in two places.

**What may break.** The order is the contract: packages are checked before the database is touched, tables opened before grants, unfinished publishes put right before the schema is read. And in `startLive` **nothing is awaited between `takeOut` and the new mount**, or a request finds the extension half there: the block moves whole, and "its routes answer throughout" in `extension-settings-live` tries it.

**Size:** M.

## Acceptance criteria

- [ ] `extensionStep`, `packageProblems` and `startupRefusal` are tried by tables with no site.
- [ ] `tests/start-up-order.test.ts` is written and passes before anything moves, and passes unchanged after.
- [ ] Extensions are installed, updated, turned off and removed on a running site as before: `tests/extension-*.test.ts`, `bundles`, `bundle-reload`, `bundle-media`, `local-bundles` and `server-bundles` pass, on one server and on two.
- [ ] Nothing is awaited between `takeOut` and the new mount: a test over the source of `startLive` fails where something is.
- [ ] The server's stop waits for the processes that are leaving, as before.
- [ ] A worker still loads neither the back office nor the APIs: the rule in `biome.json` names the new files, and `worker`, `supervise` and `later-parts` pass unchanged.
- [ ] The tests there were before pass on SQLite and Postgres. None is changed but `server-bundles`, and that only in which file it reads.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases. No operation is added, so nothing joins them.
- [ ] `bun run generate` changes nothing. No command, setting or migration is added.
- [ ] `createCore` is shorter by about 300 lines, with the figures here, and `1186`'s list is brought up to date.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now.
