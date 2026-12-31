# 1188 — A site’s settings are read, merged, checked and resolved, each apart

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want `configFrom` to be five functions over one set of parsers, so that a setting is read one way and a wrong value is caught in one place.

## Context

Item 2 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `configFrom` (`packages/server/src/config.ts:1435`) is 512 lines, 505 its own, with 188 branches and no awaits. `loadConfig` (1419) calls it after `removedSettings`, `renamedSettings` and `numberSettingProblems`. It reads the environment and `crombolo.config.ts`, writes nothing, and decides the config or the first problem.

**Part of it is done.** `1212` gave every number one parser (`numberSetting`, `number-settings.ts`), put what each takes in `SETTINGS` (`settings.ts`), and refuses all that are wrong at once. `docs/configuration.md` is generated from `SETTINGS` already. So nothing is left to do here for numbers or for the docs.

**What is left:**

- **Lists.** A comma list is split in twelve places, though `clientIds` (2041) does it. A list of client ids is checked in five: users, groups, members, and who acts for members and for forms.
- **Switches,** read four ways: `envFlag` (1988), on for anything but `false`; `=== 'true'`; `!== 'false'`; and `envFlag(…) === true`.
- **Order.** Checks stand among what is worked out, so a check may read a value made just above it.
- **Two ideas of development.** `schemaWritable` and `upgradePolicy` follow `NODE_ENV`; error details, developer tools, live reload and others follow the merged `development`. Live reload also asks that `NODE_ENV` is not `test`.
- **Given or left unset** matters for `schemaWritable`, `runtimeInstalls`, `cliAccess` and those that follow `development`: an unset one follows, one given as `false` doesn't.
- `setting(name)` reads `Bun.env` itself (`settings.ts:1795`), so `configFrom` can't be given another environment.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it, so the first step is to find each function again and to correct this doc where it has changed. Read on 2026-12-31 on the 0.118.0 branch at `552a0b692`. Nothing was run. The line numbers are of that day and will move.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

**What it waits for.** Every step is firm. `1119` takes `mainWorkspaceOnly` away, `1220` adds where code comes from and `1221` changes a default from 50 to 8, all in 0.118.0, so step 2's table is made after them. `1180` waits for this one.

## To decide

**Whether a switch may be anything but `true` or `false`.** Today `=0`, `=no` and a typing mistake turn some switches on and leave others off. This story keeps that, and its table shows it for each one. `1212` left the question here; mending it changes what sites do, so it isn't part of a refactoring.

| | Means | For | Against |
|---|---|---|---|
| **A, a story of its own that refuses them** | `=0` stops the start and names the setting, as a mistyped number does since `1212`; `crombolo upgrade check` names it before the upgrade | Nobody has a switch on that they wrote as off; the same rule as numbers | A site that starts today with `=1` or `=0` must change it first |
| B, a story of its own that understands them | `0`, `no` and `off` are off, `1`, `yes` and `on` are on; the rest is refused | Fewer sites are stopped | A switch that is on today by `=0` goes off, which `upgrade check` must say |
| C, left as it is | The docs say which switches read what | Nothing breaks | The surprise stays |

A is recommended. Whichever is chosen, this story is built the same.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **`setting(name, env = Bun.env)`** and `numberSetting(name, env = Bun.env)`; `configFrom` takes `env` and passes it on. No caller changes.
2. **Hold what there is.** `tests/config-table.test.ts`: for every setting in `SETTINGS`, unset, empty, `true`, `false`, `0`, `1`, a word, a list with gaps, and its own values, each giving the config or the refusal. It also takes pairs of problems, for which is said first. The answers are kept in a file made from the code before it is changed.
3. **The parsers,** in `setting-parsers.ts`: `onUnlessFalse`, `onIfTrue`, `givenOrUnset`, `list`, `clientIdList`. Each setting's reader changes to one of them and keeps its meaning.
4. **`fromEnvironment(env, cwd, memory)`** gives what the environment says, and stays a flat list. **`mergeSettings(env, overrides)`** lays `crombolo.config.ts` over it and gives `{config, given}`, where `given` says which were set.
5. **`derived(config, given, nodeEnv)`** works out what follows from the rest, and **`resolvePaths(config, cwd)`** the paths.
6. **`settingProblems(config, given)`** gives sentences in today's order. It works over what `derived` gave; a check that must come before something is worked out, since that would throw without it, is made part of that step and noted here. `configFrom` throws the first, as now.
7. The rule of the second criterion, in `tests/settings-list.test.ts`.

**Tables of cases.** Step 2 is the table for the whole. `derived` gets its own: each setting that follows another, given as true, given as false and unset, in development and not, under `NODE_ENV` of `production`, `development` and `test`.

**Risk.** A site that starts today must start after, with the same config. Step 2 is made first for that, and is not changed by the later steps.

**Pinned today by** `config-env.test.ts` (it changes `Bun.env` and starts no site), `settings-list.test.ts` and `number-settings.test.ts`.

## Acceptance criteria

- [ ] `configFrom` is the five functions, each tried alone, and takes the environment as an argument.
- [ ] Every setting is read by one of the parsers, and a test fails where `.split(',')`, `=== 'true'` or `!== 'false'` reads the environment elsewhere in the file.
- [ ] For every setting, each value tried before gives the same config or the same refusal as before: the table of step 2, made from the code as it was.
- [ ] Which problem is reported first is as it was.
- [ ] No switch changes what it takes. The table says which read `=0` as on.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
