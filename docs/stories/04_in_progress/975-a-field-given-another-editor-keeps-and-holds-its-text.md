# 975 — A field given another editor keeps and holds its text

**Epic:** T — Types and templates · **Priority:** must · **Size:** L · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want to change a data type’s editor and have old and new values both kept, so that nothing goes blank.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **Storage stays as it was:** a data type given another editor keeps its old storage (`packages/schema/src/sync.ts`, `packages/api-management/src/handlers/data-type.ts`). Text typed in what was a date is dropped unsaid. Over 512 characters in what was a text box fails on Postgres.
- **Values aren’t converted:** `types check --fix` saves the new editor, then looks for what changed and finds nothing (`upgrade.ts`). The next check passes.
- **The second time round:** a field changed to a data type, back, and to it again is taken as converted already, so it goes blank on the live site (`check.ts`, the ledger).
- **Brought back as another type:** a removed field added again with another data type shows its raw form or nothing, though `docs/schema-as-code.md` says that the check tells of it. Media and member types’ fields are never looked at.
- **Made in the back office:** a data type is always stored as text, and by its editor when it comes from a file, so the same field can be `5` on one site and `"5"` on another.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] For each pair of built-in editors, a value written before the change and one written after are both read back right, or the change is refused with why, before anything is written.
- [ ] `types check` finds each of the cases above for page, media, member and block types, `--fix` converts them, and the check after it is clean because they are.
- [ ] A field changed back and forth is converted each time.
- [ ] What a template is given for a value doesn’t depend on where the data type was made. Sites that have both are put right by the upgrade, or named by the check.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
