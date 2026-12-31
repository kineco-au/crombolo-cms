# 1188 — A site’s settings are read, merged, checked and resolved, each apart

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1186

## Story

As a maintainer, I want `configFrom` to be five functions over one set of parsers, so that a setting is read one way and a wrong value is caught in one place.

## Context

Item 2 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md). `configFrom` (`packages/server/src/config.ts:1412`) is 511 lines with 183 branches and no awaits: nearly pure already, and `tests/config-env.test.ts` tries it without a site by changing `Bun.env`.

Splitting a comma list is written 12 times, though `clientIds` (2070) does it; the check of a list of client ids three times. `schemaWritable` and `upgradePolicy` follow `NODE_ENV` (1483, 1542) where 1859-1874 follow the merged `development`.

Faults read here, for their own story: a number is read with a bare `Number(…)` in many places, where `positiveNumber` (2032) refuses what is none; `envFlag` (1995) is on for anything but `false`, where other switches need exactly `true`.

**A refactoring: nothing changes for people.** It is built before the other stories of 0.119.0, from the code as 0.118.0 leaves it. The lines named here are those of commit `44c7747d4` and will have moved; they were read, not run, so the first step is to find each again and to correct this doc where it is wrong.

**The shape,** as the proposal has it: the top-level function keeps the order, the transaction, the locks and every read and write. What it decides is a function of what was read, at the top of a file, exported from the package's own source and not from the supported API, and tried with a table of cases and no site. Each step is a commit that passes alone. A fault met on the way is not mended here: it gets a test that is skipped with its story's number, so that the present tests pass unchanged.

## Plan

An outline. It is planned in full before it is built.

1. `fromEnvironment(env, cwd, memory)`, `mergeSettings(env, overrides)`, `settingProblems(config)` returning strings, `derived(config, given)` and `resolvePaths(config, cwd)`; `configFrom` calls the five and throws on the first problem.
2. One parser for each kind there is today: a number, a number that must be positive, a switch that is on unless `false`, a switch that needs `true`, a list. Each setting names its parser, so the two meanings of on are seen in one table. **Which a setting uses is not changed here.**
3. The flat list of the environment stays a flat list.
4. The table of settings and parsers is what `docs/configuration.md` is generated from, if it isn't already.

**What may break.** Which problem is reported first, and a value given against one left unset (1904-1919). A site that starts today must start after, with the same config: the table of the third criterion is made first.

## Acceptance criteria

- [ ] `configFrom` is the five functions, each tried alone, and takes the environment as an argument.
- [ ] Every setting is read by one of the parsers, and a test fails where `Number(` or `.split(',')` reads the environment elsewhere in the file.
- [ ] For every setting, each value tried before gives the same config or the same refusal as before: a table made from the code as it was, before the first change.
- [ ] Which problem is reported first is as it was.
- [ ] The tests there were before pass unchanged on SQLite and Postgres: no test is changed, only added.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases.
- [ ] `bun run generate` changes nothing: nothing is added to the supported API, and no command, setting or operation is added, so nothing joins the pairs and sequences.
- [ ] The functions' lengths before and after are here, and the list that `1186` keeps is shorter by them.
- [ ] Nothing is in the release notes, as nothing changes for people. `docs/development.md` says where the code is now, where a file was added.
