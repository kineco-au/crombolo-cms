# 539 — An upgrade is not refused for a hash it changed itself

**Epic:** E — Cross-cutting · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As someone upgrading a site from 0.92 to 0.95, I want `crombolo upgrade` to take my
unchanged definitions as unchanged, so that a site with any types at all can be upgraded
in production without a new version number it does not need.

## Context

Found upgrading a 0.92 site with content types, forms and a workflow to 0.95.1 (2026-12-07):

1. `crombolo upgrade definitions --no-workspaces` converted the TOML files to `.type.ts`.
   It checks that the converted set hashes the same as the TOML did (both hashed by
   0.95.1), and it does.
2. `crombolo upgrade --backup-taken`, in production mode, ran the framework steps
   (`RenameFormWorkflowsToHandlers`, `DropPageTemplates`), then refused:

   ```
   upgrade refused: 1 outstanding finding(s).
   the definitions changed without a new version (still 0.3.0); `crombolo site build` or
   `crombolo push` from the site gives them one, or deploy with a newer revision
   ```

The definitions had not changed. `hashSchemaSet` did. 0.92 hashed the written TOML.
0.95 hashes the canonical form (`canonical.ts`, `load.ts`). So the hash 0.92 stored in
`schema_state` never equals the hash 0.95 computes for the same definitions. In production
mode, `syncSchema` takes a same-version, different-hash set as a change made without a new
version (`sync.ts`, the `cmp === 0` branch). `runCheck` therefore reports `sync-refused`,
and `runFix` stops.

The same files hashed by each release (a `schema.toml` with one content type):

| Release | `hashSchemaSet` |
|---|---|
| 0.92.0 | `b1db556b…` |
| 0.95.1, after `upgrade definitions` | `435339c0…` |

So every 0.92 site with a type is refused, unless it is given a version or revision it
would not otherwise need. A site whose `site.toml` version is fixed by its own release
process cannot do that just to upgrade.

The refusal also comes after the framework steps have run. The database is then ahead
of 0.92. 0.92 logs that it runs on a database ahead "by steps which only add", but its
own boot check (`pendingMigrations` in `runCheck`) still throws `UpgradeStateError`. So
the site can only go forward or be restored from its backup. That part is in a past
release; it is noted here only because it makes the refusal costly.

## Acceptance criteria

- [x] A database whose current schema state was hashed by an earlier release's
      `hashSchemaSet` is not refused as "changed without a new version" when its
      definitions are the same. For example, a state records which hashing wrote it, or a
      framework step re-hashes or forgets the stored hash; the design is open.
- [x] Definitions that really did change without a new version are still refused in
      production, as now.
- [x] A test upgrades a database left by 0.92 (or a fixture of its `schema_state` row
      and TOML files) with at least one content type, in production mode, through
      `upgrade definitions` and then `upgrade --backup-taken`, and it succeeds.
- [x] `upgrade check` says the same as `upgrade` about such a database.
- [x] Check and tests are clean.

## Cause

0.93 replaced the TOML writers `hashSchemaSet` hashed with `canonical.ts` and
`canonical-form.ts`, meant to keep 0.92's text byte for byte. They do, but for two
changes 0.93 made on purpose, each with a framework step:

- a content type no longer carries `components` / `default-component`, the page
  templates `DropPageTemplates` takes out (story 509);
- a form's `[[workflow]]` became `[[handler]]`, with `run` beside `type`
  (story 511, `RenameFormWorkflowsToHandlers`).

So the hash moves only for a database last synced by 0.92 or earlier, whose types
had templates or whose forms had workflows. From 0.93 on the hashed text has not
changed. Every such site still has its TOML, since `upgrade definitions` is what
takes it off TOML. The 0.92 hash cannot be recomputed from the converted files:
the templates are gone from them.

## Decisions

- **The converter records the pair** (chosen over forgetting the stored hash once
  in a framework step, and over an operator flag). `upgrade definitions` reads the
  TOML, so it can hash the set as 0.92 did as well as 0.95 does. It writes both,
  and a production sync takes the old hash as the same definitions only while the
  files still hash to the new one. A real change is still refused.
- **The pair lives in `schema.ts`:** `siteSettings({ version, upgradedFrom: { hash,
  to } })`. It travels with the definitions wherever they go (deploys, bundles, the
  schema store, workspaces). It is not part of the hash.

## Plan

1. **The 0.92 hash.** `hashSchemaSet092(set, extras)` in `@crombolo/schema`: the
   canonical text, with each content type's `components` / `default-component`
   lines where 0.92 wrote them and each form's handlers written as 0.92's
   `[[workflow]]` (no `run`, no `validator`). `extras` carries the template lines,
   which the set no longer has. It is the only place the 0.92 text lives.
2. **The converter.** `upgrade definitions` reads each type's templates and each
   form's workflows from the raw TOML, computes `hashSchemaSet092` (before) and
   `hashSchemaSet` (after), and writes `upgradedFrom` into the `schema.ts` it
   writes. It writes nothing when the two hashes are equal (no templates, no
   workflows). It reports the pair.
3. **The settings.** `siteSettings` and `schemaSettingsFromTable` take
   `upgradedFrom: { hash: string, to: string }`, both 64-hex, and refuse anything
   else. It goes on `SchemaSet` beside `urls`, but not into `hashSchemaSet`.
4. **The sync.** In `syncSchema`'s `cmp === 0` branch, when
   `current.hash === set.upgradedFrom?.hash && hash === set.upgradedFrom.to`, the
   definitions are the same: the stored hash is replaced with `to`
   (`updateSchemaStateHash`, not a new state, since nothing changed), and the
   result is `skipped-same`. In a dry run (`upgrade check`) it reports the same
   without writing. Any other mismatch is refused in production as now.
5. **Saves from the back office** keep `upgradedFrom` in `schema.ts` as they keep
   the other keys. Removing it is the operator's job once every environment is
   upgraded: the docs say when it can go.
6. **Tests:**
   - fixtures of 0.92 TOML (a type with templates, a form with a workflow) whose
     0.92 hashes were taken by 0.92's own `hashSchemaSet` from the v0.92.0 tag and
     pinned as constants, so `hashSchemaSet092` is held to the real thing;
   - the converter writes the pair, and nothing when the hashes agree;
   - in production mode, `upgrade definitions` then `upgrade --backup-taken` on a
     database whose `schema_state` row holds the 0.92 hash succeeds, and
     `upgrade check` agrees beforehand;
   - a further edit after conversion is still refused;
   - `upgradedFrom` with a malformed hash is refused at load.
7. **Docs:** `docs/packaging-and-upgrades.md` on `upgrade definitions` and the pair,
   `docs/schema-as-code.md` on `upgradedFrom`, release notes with the upgrade note: a site
   converted before this release runs `upgrade definitions` again from its TOML.

**Out of scope:** the refusal coming after the framework steps have run. `runCheck`
cannot read the site part until the framework's own steps have run, so checking
the sync first is a larger change of its own.

## Implementation

- `@crombolo/schema`: `hashSchemaSet092(set, templates)` and `storedBy092(stored, set)`
  (`load.ts`); `canonicalContentType` takes 0.92's template lines and `canonicalForm`
  writes its handlers as `[[workflow]]` for it. `SchemaSet.upgradedFrom`, read from
  `siteSettings({ upgradedFrom: { hash, to } })` (64 hex digits each, refused otherwise)
  and written back by the settings writer; not part of `hashSchemaSet`.
- `syncSchema`: at the same version, a state holding `upgradedFrom.hash` while the files
  hash to `upgradedFrom.to` is `skipped-same` with `rehashed`, and the state takes `to`
  (not in a dry run). `runUpgrade` does not take a `rehashed` check as nothing to do, so
  the upgrade records it. `raiseVersionIfChanged` does not raise the version for it.
- `upgrade definitions` records the pair in `schema.ts`, written even where there was no
  `schema.toml`, and says so; nothing when 0.92 hashed the set as this release does. A
  workspace's converted copy records none (`planConversion(…, false)`).
- Writers at the same version keep it: the back office's URL settings save, a bundle's
  settings section, a transfer of settings. A new version leaves it behind.
- `tests/upgrade-definitions-hash.test.ts`: the 0.92 hashes pinned from the v0.92.0 tag
  (a type with two templates and a form with a workflow; a plain type, hashed the same by
  both); the record read back and a malformed one refused; a save keeping it and a new
  version dropping it; `upgrade definitions`, then `upgrade check` and
  `upgrade --backup-taken` in production on a database at 0.92's hash, the state taking
  the new one and a later upgrade without the record; a change after conversion still
  refused.
- Docs: `schema-as-code.md`, `packaging-and-upgrades.md`, release notes (0.95.2).
