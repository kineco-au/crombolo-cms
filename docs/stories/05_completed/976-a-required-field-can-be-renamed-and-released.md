# 976 — A required field can be renamed and released

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want to rename a required field, or make a field required with a default, and be able to release it, so that production starts.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced 2026-12-29.

- A required field that is renamed is looked for by its new name only, so every page counts as having no value (`packages/schema/src/check.ts`). Production refuses to start, a strict `upgrade` refuses, and `--fix` can’t help.
- A field that varies by language, made required with a default, can never be released where a page has it in one language and not another: the check counts each of the site’s languages, one the page isn’t in included, and the fix skips a page with a value in any (`upgrade.ts`). `--force` doesn’t help.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A renamed required field is released with its values, with and without a default.
- [x] A default fills each language a page has and lacks a value in, and no other language is counted.
- [x] After `types check --fix`, `upgrade` goes through.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **What the tests showed.** `tests/required-field-released.test.ts`, committed failing: all 11 failed on SQLite. A renamed field had “no value” on a page that had one, with a default `--fix` reported filling it, and a field by language was counted 6 times where 2 values were missing, German among them, which no page was in.
- **Found by its key.** `affectedProperties` in `packages/schema/src/check.ts` looks for the property by its key and then its name, and answers the name its values are under now (`heldAs`), which the check and the fix both read by. Two fields that swap names keep each its own text.
- **The languages a page has.** `culturesLacking` and `culturesOf` say, for the check and the fix alike, which of a page’s languages lack a value; a page in none yet counts in the default one. The check of pages already live uses the same rule.
- **The fix** writes the default in each of those languages. A field that only starts to vary at the release is still one value, so it is written once and carried to each.
- **Under a prepared release** (`packages/schema/src/sync.ts`) a renamed field’s new requirement, editor and language setting wait for the cut-over, which was so only where its name stayed.
- **Runs.** On SQLite, the story’s own tests, every pair of operations (2,974 tests) and six integration files (65). On Postgres, the story’s own tests with those round them (277) and the pairs of types (670). All pass.
