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

- [x] A test shows each fault first, committed failing.
- [x] The shared check of Main and the check of a workspace start no compiler: `checkComponents` is told whether types are wanted. A test holds that `POST changes/check` spawns none, with a `tsconfig.json` and a component changed.
- [x] `crombolo components check`, `crombolo types check` and `crombolo upgrade definitions` check types as before.
- [x] Where a server does check types itself (214) and knows its memory limit, it does so only with room for it; otherwise it says that types were not checked, and why.
- [x] A server runs one type check at a time: one asked for meanwhile shares it where the files are the same, or waits.
- [x] No operation is added, so nothing joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** With a `tsconfig.json` and a compiler of the site's own that only notes when it runs (`tests/support/stand-in-compiler.ts`): a check since a change that touched `components/`, and one of everything, each started it (`tests/shared-check.test.ts`). In development, two reports asked for at once started two compilers, one asked for after a file changed started a second beside the first, and one started with 594 MB of a 1,024 MB limit free (`tests/type-checks-on-a-server.test.ts`).

**The checks of Main and of a workspace** give `checkComponents` `types: false`. It checks types unless told not to, so the command line is unchanged.

**A server's own type checks** go through `packages/server/src/site-types.ts`: the background check after a save (214), and a developer report's where live reload is off (806).
- One compiler runs at a time. One asked for meanwhile shares it where no file it reads has another size or time, and otherwise waits for it to end. A shared check is stopped only when nobody wants it any more.
- It starts only with 700 MB of the limit free (`room()` of the memory watch, 699): the compiler peaked at 600 to 645 MB on a site with no components. With no limit known it starts as before.
- Refused, it says how much it takes and how much is free: in the terminal once until there is room again, and in *Page tools* and `crombolo content inspect`. The next save asks again.

**Operations of `938`:** none is added.
