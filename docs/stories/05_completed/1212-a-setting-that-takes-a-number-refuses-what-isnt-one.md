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

**Decided by the maintainer, 2026-12-31:** a number out of range stops the start as one that is no number does, as built. Before this story both were read as the default without a word, so `CROMBOLO_AUDIT_RETENTION_DAYS=-1` meant 365 days. `crombolo upgrade check` names each before an upgrade and is blocked by it.

## Acceptance criteria

- [x] Every number setting refuses text that is no number, at the start, by name: a test goes through the list.
- [x] A value each setting accepted before and that is a number gives the same config as before.
- [x] `crombolo upgrade check` names a setting the start would refuse.
- [x] `docs/configuration.md` says what each takes, by `bun run generate`.
- [x] The release notes have it, with the upgrade note: a site with a mistyped number no longer starts, and which settings to look at.

## Implementation

**What the tests showed before the change:** no number setting refused text: 56 of 83 tests failed, and `crombolo start` with `CROMBOLO_RENDER_TIMEOUT_MS=10s` was not refused: it was still running when the test's minute was up. The 27 that passed are the values that are read as before.

**What was found:** the premise that `positiveNumber` refused text was wrong. It, `nonNegative`, `nonNegativeNumber` and `numberSetting` all passed over what they couldn't use and took the default, without a word. Only `CROMBOLO_LIVE_SITE_TIMEOUT_MS` refused, and only on a site that sets `liveSite`.

What each kind did, and does now. *Text* is refused for all.

| Takes | Settings | Empty | Out of range, before |
| --- | --- | --- | --- |
| a number | those read with a bare `Number(…)` | as before: 0, or unset where it was | read as it is, and still is |
| a number above 0 | workspaces' sites and processes, memory, media cache, lock time, tokens' days, start attempts | the default | the default; now refused |
| a number, 0 or more | links, purge, caches, the memory limit, the heap interval | unset | the default; now refused |
| a whole number, 0 or more | what is kept for so many days or months | 0, as before | the default; now refused |

- **One list:** `takes` on a number setting in `SETTINGS` (`packages/server/src/settings.ts`) says what it may be, and `config` where `crombolo.config.ts` holds it. The reference and the documentation site show it.
- **One parser:** `numberSetting(name)` (`packages/server/src/number-settings.ts`) reads one for the config; `numberSettingProblems(config, env)` answers a sentence for each that is refused. `loadConfig` throws them all at once, so every start and every command refuses alike. The few read outside the config (`CROMBOLO_LOCK_TIMEOUT_SECONDS`, S3's, `OTEL_*`) are in the list, so they are refused there too.
- **Out of range is refused as text is,** where it was passed over before: a `-1` that meant 365 days is a setting that means something nobody wrote. `CROMBOLO_MEMORY_LIMIT_MB=0` still says that there is no limit, and `Infinity` is still a number to a setting that takes any.
- **`crombolo.config.ts`:** `liveSite.timeoutMs`, `links.maxDays`, `siteSearch.keepSearchesMonths` and `commerceCache` keep their own checks, which say more.
- **`crombolo upgrade check`** says each on a line of its own, is blocked by it, and lists it in `refusedSettings`.

Switches are left for `1188`.

**Tests:** `tests/number-settings.test.ts` goes through the list. Three older tests that expected a mistyped number to be passed over now expect a refusal, or leave it out, and `tests/settings-list.test.ts` counts `numberSetting('…')` as reading a setting. On SQLite; nothing here writes the database.
