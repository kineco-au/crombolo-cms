# 1058 — Checking Main doesn't start a compiler nobody reads

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone running Crombolo on a small server, I want checking Main as a whole to use no memory it doesn't need, so that a check after a publish never takes the site down.

## Context

Reported by people who host Crombolo, 2026-12-29, on 0.116.0. The cause is confirmed in the source; the memory figures are theirs, and not measured again here.

`POST changes/check` runs the shared check (406). Its `problems()` in `server.ts` calls `checkComponents(...)` and returns only `report.problems`, but `checkComponents` (`components.ts`) always awaits `checkTypes(siteDir)`: the TypeScript compiler runs, the check waits for it, and its answer is dropped.

It happens when the check is of everything, or a change since the one checked from holds a file under `components/`. `compilerFor` falls back to the compiler the command line ships, so a site that never asked for type checks starts it too.

Measured by the hosts in a container: the compiler alone peaks at 600 to 645 MB on a site with no components, as the packages' TypeScript sources are loaded. Beside a server holding 430 MB, in a container of 1,024 MB, the compiler was killed; beside one holding 520 MB, the server was too. A server was killed for memory while such a check was in hand. That the compiler was running at that instant is likely, not proven.

The memory watch (699) can't help: nothing asks it before the compiler starts.

The check of a workspace (`workspace-schema.ts`) also reads only `problems`. Its copied folder has no `tsconfig.json`, so no compiler starts there today; it should say so rather than rely on it. What the check of Main reports doesn't change: `crombolo components check` and `crombolo types check` go on checking types.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The shared check of Main and the check of a workspace start no compiler: `checkComponents` is told whether types are wanted. A test holds that `POST changes/check` spawns none, with a `tsconfig.json` and a component changed.
- [ ] `crombolo components check`, `crombolo types check` and `crombolo upgrade definitions` check types as before.
- [ ] Where a server does check types itself (214) and knows its memory limit, it does so only with room for it; otherwise it says that types were not checked, and why.
- [ ] A server runs one type check at a time: one asked for meanwhile shares it where the files are the same, or waits.
- [ ] No operation is added, so nothing joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
