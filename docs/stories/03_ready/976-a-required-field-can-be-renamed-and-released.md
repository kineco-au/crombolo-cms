# 976 — A required field can be renamed and released

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want to rename a required field, or make a field required with a default, and be able to release it, so that production starts.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- A required field that is renamed is looked for by its new name only, so every page counts as having no value (`packages/schema/src/check.ts`). Production refuses to start, a strict `upgrade` refuses, and `--fix` can’t help.
- A field that varies by language, made required with a default, can never be released where a page has it in one language and not another: the check counts each of the site’s languages, one the page isn’t in included, and the fix skips a page with a value in any (`upgrade.ts`). `--force` doesn’t help.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A renamed required field is released with its values, with and without a default.
- [ ] A default fills each language a page has and lacks a value in, and no other language is counted.
- [ ] After `types check --fix`, `upgrade` goes through.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
