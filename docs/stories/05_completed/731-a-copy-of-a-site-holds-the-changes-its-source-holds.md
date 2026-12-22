# 731 — A copy of a site holds the changes its source holds

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 383

## Story

As a developer who started a local site with `crombolo pull --from`, I want it to know which of the
source's changes it already has, so that a later `workspace pull --from` brings only what was
merged there since.

## Context

Asked by another session, 2026-12-22. Read from the code, then run
(`tests/site-copy-changes.test.ts`, its first test, with the copy's import holding nothing, as
one before this did):

- A site holds a change when it applied it (`applied_change`) or made it
  (`content_transfer_run`): `ChangeRepository.held`.
- A site export carries neither table. A whole-site copy is recorded as one change of its own, the
  import's, known by its bundle's id.
- So `crombolo workspace pull --from <source>` on a fresh copy finds none of the source's changes
  held and offers them all, the newest 500. One whose result the copy already has is staged as
  nothing (story `459`). An older change to something changed again since is not, and stops the
  pull as a conflict. Run: the source merged "One" then "Two" to Home's title; the copy's
  `workspace pull --from` listed both, and with `--yes` brought neither: "One" met the copy's
  "Two" as a conflict on the title, was left in a workspace on the copy, and nothing after it
  was brought.
- The other direction is sound: a workspace made on the copy pushes back three ways, since its
  change carries each item's before and after.

## Decisions

Taken 2026-12-22, each asked on its own:

1. **The export lists them:** a site export carries the keys of the changes its site holds, and
   the import records them as held, however the copy is made.
2. **A copy made before this is not brought level:** the release notes say to take a fresh copy.
3. **An anonymised copy holds them too:** the keys say nothing of the content.

## Acceptance criteria

- [x] A test first shows what a fresh copy does today with `workspace pull --from`, and the story's
      context is corrected to it.
- [x] After `crombolo pull --from <site>`, into an empty folder or over a site, the copy holds every
      change the source held when it was taken.
- [x] `crombolo workspace pull --from <site>` on the copy then brings only what was merged there
      since, and says "Nothing to bring" when there is none.
- [x] A site file imported another way (`crombolo import`, a sealed file) holds them too.
- [x] A file made by an earlier release is taken as today, and the answer says its changes are not
      known.
- [x] An anonymised copy holds them too.
- [x] The release notes tell the owner of an earlier copy to take a fresh one.
- [x] A workspace made on the copy pushes back to the source and merges three ways there, and a
      test holds it.
- [ ] Tests on SQLite and Postgres between two real sites.
- [x] `docs/changes.md` ("Between sites"), `docs/content-transfer.md`, the CLI reference and the
      release notes.

## Implementation

**How it works.** `ChangeRepository.heldKeys()` (`packages/data/src/repositories/changes.ts`)
lists every change the site holds, as `held` answers for each: applied here and not reverted,
or made here, leaving out people runs and an import still expected. `exportSite`
(`packages/server/src/site-file.ts`) writes them as `changes.json`, `{ "held": [...] }`,
declared by the manifest's `changesManifest` and inside the integrity hash
(`packages/transfer/src/write.ts`, `CHANGES_MANIFEST`, `writeChangesManifest`; read and
checked by `readChangesManifest` in `load.ts` into `manifest.heldChanges`). The keys are never
sealed or anonymised. `installBundleContent` (`packages/server/src/bundle-install.ts`), in the
import's transaction, records each one the site lacks in `applied_change` under the import's
run (`ChangeRepository.heldWith`); one held already stays on its run, so `site revert` of the
copy takes away only what it brought, and a key longer than 36 characters (an import's bundle
id) is skipped, since the column holds a change key. Every way a site file comes in goes
through it: `pull --from` into a folder or over one, `start --from`, `site import`, a push to
a hosted site's job. An import that a workflow sends for approval (story 695) is staged by
`stageSite` with the keys as its change's `includes`, so its merge records them
(`packages/server/src/change-transfer.ts`). A file without `changes.json` imports as before;
`BundleSummary.changes` is the count, or `null` for such a file. No migration: `applied_change`
already holds what a site took from elsewhere. An older CMS refuses the new file by its
package's peer range, as before.

**Words a person sees.**
- `site export`: `  changes  N held, which a copy holds too`; `-o json` `changes`.
- `site import`, `start --from`, `pull --from` into a folder:
  `  changes  holds the N change(s) <site> held`, or for an earlier release's file
  `  changes  not known: the file comes from an earlier release, so none of its changes are
  held here` (`sayHeldChanges`, `packages/cli/src/support/describe.ts`). `-o json`:
  `bundle.changes` on `site import`, `changes` on `pull` and `push` (null for a hosted copy).

**Decisions of the build.** The keys travel in a file of their own, `changes.json`, as the
media list does, rather than in `bundle.json`, so the manifest stays short on a site with many
changes. A replace leaves what the target held before as it was (its own changes are its
history; a revert would need them). A change still gathering edits when the copy was taken is
held as it stood; a published snapshot holds a change whose drafts it does not carry
(`docs/changes.md`).

**Tests.** `tests/site-copy-changes.test.ts` (site folders, each command its own process): a
copy holding none, as before; a copy by `pull --from` over a site holds them, says so, and
`workspace pull --from` brings only a change merged since, then "Nothing to bring"; a workspace
made on the copy pushed back and merged three ways at the source; `site export --anonymise`
and `--with-site-data` (sealed) files imported with `site import` hold them, reverting takes
them away, and an earlier release's file imports holding none, saying "changes  not known".
`tests/held-changes.test.ts` (`heldKeys`, `heldWith`); `tests/content-bundle.test.ts`
(`changes.json` written, read, inside the hash, refused when undeclared, missing or
malformed); `tests/site-copy.test.ts` (a folder pulled from a hosted site, sealed and
anonymised, and a hosted site pushed to, hold its changes); `tests/covered-cli.test.ts` (a
staged import's change includes them). In `tests/site-copy-changes.test.ts` too, a site started
in an empty folder with `start --from` holds them and is offered nothing; `pull --from` into an
empty folder imports through the same `startFromFile`, and is not itself run, since it runs
`bun install`. Not run: Postgres, and the merge of an import sent for approval (what its staged
change includes is tested).
