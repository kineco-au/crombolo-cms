# 1187 — A remote import is received, read, refused, installed and answered, each apart

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want the remote protocol's import to be five steps, with its refusals a function of what the bundle carries, so that its refusals can be tried without a site, and the jobs, bundles and trust rules can be read alone.

## Context

Item 1 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `createRemote` (`packages/server/src/remote.ts:445`) is 2,540 lines, 515 its own. Inside it, `applyBundle` (1440) is 312 lines, 293 its own, and `manageBundles` (1785) has 207 of its own.

| | Where | |
|---|---|---|
| Pure now, but closures | `ciRun` 571, `ruleView` 942, `applyOptions` 1355, `mediaKeyOf` 2510 | Lift as they are |
| Pure after one read | `groupsNamed` 973, `describe` 1081, `workflowCovers` 1403, `decide` 2259, `pushRefusal` 2529 | Read, then ask the function |
| Written twice | `mayPush` 2549 and `mayChange` 483 are the same | One |
| Written four times | "may not read this environment" (1755, 1805, 1814, 1822) | One |

**What `applyBundle` reads, decides and writes.** It reads the headers, the body into a temporary folder, the bundle in it, and the site's rights and settings. It decides whether to refuse, and what to answer. It writes the job and, through the installer or `import-staging.ts`, the site.

**The order of its refusals,** which decides the code a client sees: level (`access-level`), the right to change (`forbidden`), `hash-required`, `publishes-at-once`, `files-to-delete`, `bad-keep-edits`, `workflow-covers-pages`; then the body: `too-large`, `body-required`, `hash-mismatch`, `not-a-bundle`, `signature-refused`; then what it carries: level again, `forbidden-structure`, user groups, `installs-elsewhere`, `forbidden-code`, `forbidden-skip-workflows`; then staging's own.

Faults read here, each for its own story and not mended by this one: a failure while receiving is answered as too large, and the `environments` answer leaves workflows out of whether a push is allowed. The third, options that aren't JSON taken as none, is `1210`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** Firm now: steps 2 to 4. Step 5 waits for `1210`, which gives `applyOptions` a refusal. Steps 6 to 9 wait for `1222`, which makes a push, a pull, an import and a deploy one change and so rewrites `applyBundle` and `deployRest`, with `1220` and `1221` under it; and for `1119` and `1091`, which change what a route asks. All are in 0.118.0. `1179` waits for this one.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read `remote.ts` again** once `1210`, `1222`, `1119` and `1091` are in, and correct the tables above.
2. **Hold the refusals first.** `tests/remote-refusals.test.ts`: one import for each code above, and for each neighbouring pair one that breaks both rules, so the order is held. It passes before anything moves, and is never changed after.
3. **`remote-decisions.ts`**: `ciRun`, `ruleView`, `mediaKeyOf` and `jobView(row, now)` out of `describe`, which keeps its write of a stale job. A table for each.
4. **Who may do what.** One object, `remoteRights(principal)`, with `atLeast`, `mayChange` and `mayReadHere`. It is asked each time and never copied, as the level is in an `AsyncLocalStorage`. `mayPush` goes.
5. **`applyOptions(header)`** gives the options or a refusal.
6. **The refusals.** `headerRefusal(asked, rights)` for what is known before the body, `bundleRefusal(carries, asked, rights, site)` for what is known after. Each gives a status, a code and words, or nothing. Two functions and not one, as the first must answer before gigabytes are received.
7. **`applyBundle`** as receive, read, refuse, check or install, answer. `importAnswer(outcome)` is pure and gives the three answers there are: checked, staged, applied (409 where nothing ran).
8. **Files.** `remote-jobs.ts`, `remote-bundles.ts` and `remote-trust.ts`, a commit each, given the rights object and what they capture today. `manageBundles` becomes a table of routes with a function each, and the refusals of `revertBundleRun` (2006) are one pure `revertRefusal`.
9. `decideRefusal(push, asker, now)` out of `decide`, and `pushRefusal(site, rights, covers)` with its read outside.

**Tables of cases.** `headerRefusal`: each header wrong, alone and in pairs, at each level. `bundleRefusal`: a bundle of content alone, with types, groups, code, a skipped workflow; at each level; with and without each right. `decideRefusal`: same site, CI, a token, an exchange, not a push, not waiting, protected, one's own, expired, in that order.

**Risk.** The order of refusals: step 2. Memory: `applyBundle` lets go of what it read before the cache is built, so the steps hand it on and keep no name for it. The files: the `finally` stays in `applyBundle`. A job's passphrase lives in the closure or sealed on its row, and is an argument to nothing that logs.

**Pinned today by** `remote.test.ts`, `remote-apply.test.ts`, `remote-ci.test.ts`, `remote-schema.test.ts`, `remote-restart.test.ts`, `remote-device.test.ts`, `remote-undo-access.test.ts`, `remote-approvals-cli.test.ts` and `remote-conformance.test.ts`.

## Acceptance criteria

- [ ] `tests/remote-refusals.test.ts` holds the code a client sees for each refusal and each neighbouring pair, made before the first change and not changed after.
- [ ] `applyBundle` is the five steps, none nested more than three deep, and its refusals and answers are functions tried by a table with no site.
- [ ] The jobs, the bundles and the trust rules are a file each, and `createRemote` holds the route tables, the wiring and what is left.
- [ ] A refusal that needs only the headers is given before the body is read.
- [ ] `tests/remote-conformance.test.ts` passes unchanged, and so does a site on the release before against this one.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
