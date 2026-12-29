# 1062 — A start refused for a removed type and a lost value can be forced

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 975

## Story

As a developer whose site refuses to start, I want the commands it names to get it going whatever it was refused for, so that I am never left putting files back by guesswork.

## Context

Read in the code by the builder of `975`, 2026-12-29. Not tried.

A start is refused where a change to the types removes a type that is in use, and where it would lose a value (`975`). Each has its own way on: `crombolo types sync --force-retire-types` and `crombolo upgrade --force "<reason>"`. Where one change does both, `upgrade --force` refuses the type and `types sync --force-retire-types` refuses the value, so neither works. The way round would be to put the type's file back, force the upgrade, then remove the type.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A site refused for both is started by the commands its own message names, in the order it names them, and each says what it will lose. Neither forces what the other is for without being told to.
- [x] `crombolo upgrade check` lists both at once.
- [x] Both are recorded, with who and why.
- [x] Tried on a site that has just refused to start, on both databases, as `refused-start.integration.ts` does for one.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the failing tests showed

`tests/integration/refused-start.integration.ts`, 2026-12-29, on a site with a changed field of an item and the type of another item removed:

- The start named only the type (`content type "story" was removed from schema/ but 1 document(s) of it exist ("Kept story"); … retire it deliberately with …`), and nothing of the value that would be lost.
- `crombolo upgrade --force "<reason>"` refused the type and gave no way on but `crombolo upgrade check --fix`, which does nothing for it.
- No command goes over both: `crombolo upgrade` has no `--force-retire-types`.

## Implementation

- **One command goes ahead with both:** `crombolo upgrade --force "<reason>" --force-retire-types`. The option is only taken beside `--force`, so there is always a reason to record. `--force` alone still refuses a type in use, and `crombolo types sync --force-retire-types` alone still refuses to lose a value; each names the command for both.
- **The start names both.** `syncSchema` (`packages/schema/src/sync.ts`), refused for a type, tries the files once more without writing anything, and answers every type in use they remove (`removed`) and what else they would lose (`lost`). `schemaRefusal` (`packages/server/src/schema.ts`) puts both in the message, which the log of a running development server has too.
- **`crombolo upgrade check` listed both already.**
- **Recorded:** the upgrade's row in the ledger has who (`applied_by`), and in its note why and each type retired. The upgrade prints each thing it went over (`forced`, and `forcedOver` with `--json`).
- **Tests:** `tests/integration/refused-start.integration.ts`, the real command line on a site that has just refused to start: 6 pass on SQLite and 6 on Postgres.
