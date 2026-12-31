# 1212 — A setting that takes a number refuses what isn’t one

**Epic:** B — Packaging and upgrades · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who sets a site up, I want a number I mistyped to stop the site with the setting’s name, so that a setting never quietly means something I didn’t write.

## Context

Found 2026-12-31 while the long functions were read for [`decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and read again in the code by a second reader. Not run: the first step is a test that fails.

`configFrom` in `packages/server/src/config.ts` reads many number settings with a bare `Number(…)`. Text that is no number becomes `NaN`, which nothing refuses, and what a comparison with it does differs from setting to setting. `positiveNumber` in the same file refuses such text for the settings that use it.

Switches are read two ways as well: `envFlag` is on for anything but `false`, so `=0` turns one on, while other switches need exactly `true`. That is noted here and left for `1188`, which gives each setting one parser; this story is the numbers.

## Plan

1. The list of settings read as a number, each with what it does today for text, an empty value, a negative and a fraction.
2. One parser: a number, with whether zero and negatives are allowed. Text that is none stops the start with the setting's name and what it takes, as `positiveNumber` does.
3. A setting from `crombolo.config.ts` is held to the same as one from the environment.
4. `crombolo upgrade check` names a setting that the next start would refuse, so nobody learns of it at a restart.

No command is added.

## Acceptance criteria

- [ ] Every number setting refuses text that is no number, at the start, by name: a test goes through the list.
- [ ] A value each setting accepted before and that is a number gives the same config as before.
- [ ] `crombolo upgrade check` names a setting the start would refuse.
- [ ] `docs/configuration.md` says what each takes, by `bun run generate`.
- [ ] The release notes have it, with the upgrade note: a site with a mistyped number no longer starts, and which settings to look at.
