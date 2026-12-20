# 685 — Files a deploy brings belong to the change that brought them

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** none

## Story

As a host keeping a served copy of a site in step with its editing copy, I want the site files an
import deploys to be part of the change that brought them, so that reporting that change served
covers its types and templates, and pages of those types are not held back for ever.

## Context

Reported 2026-12-20 by an integration of 0.105.0; not a 0.105 regression.

A site set up as an editing copy and a served copy (story `395`): a host applies the editing copy's
changes to the served copy and reports each with `PUT <plugin>/api/changes/served`. The served view
counts a type as served only when the change that last touched it was reported, or came before the
oldest one reported.

An import into the editing copy deploys new site code (types, templates, components), then installs
its content bundle. When the server restarts on the new code, the boot sync
(`reconcileSiteFilesLocked` in `server.ts`, and `reconcileSiteFiles` without a run in
`bundle-install.ts`, story `493`) records the changed files as an `outside` change, "Changed outside
the back office"; the bundle is then recorded as its own change. The host carries the import to the
served copy and reports the bundle's change served, but never the `outside` change, which it did
not apply. From then on `needsOf` / `neededBy` (`content-events.ts`, `served-schema.ts`) name that
outside change as unserved in every published page of the affected types, so a host holding pages
until what they need is served holds them for ever. Seen with 97 files, a page type's definition
among them.

## Decided 2026-12-20

**The deployed files are recorded in the run that brought them** (`how.run`): the boot sync, finding
an import or install run pending, puts the files it finds in that run's change rather than an
`outside` one, so reporting the bundle's change served covers them; the served view's rule stays as
it is. Not "served up to this change", which would also mark served a genuine outside edit. Ships in
the next release, not as a 0.105.x patch.

## Acceptance criteria

- [x] After an import that deploys code and then installs a bundle, the affected page types are not
      named as needing an unserved change once the bundle's change is reported served.
- [x] An edit made outside the back office, with no change carrying it, is still recorded as
      `outside` and still held back as now.
- [x] Tests on both databases reproducing the report: two copies, an import whose code changes a
      page type, a restart on the new code, the bundle's change reported served, a page of that
      type published, and its `Change.Needs` not naming "Changed outside the back office".
- [x] `docs/changes.md` (or wherever the served view is described); release notes.

## Built (2026-12-20)

- **The pending run** (`packages/server/src/site-files.ts`): an import or install that commits
  marks its run pending (`markRunPending`, key-value `Crombolo.SiteFiles.PendingRun`), right
  after its own reconcile in `installBundleContent`. A start-up's reconcile (`start: true`:
  `server.ts`, and the deploy step's `applySchema` in `packages/cli/src/support/types.ts`)
  puts what it finds in that run's change rather than an `outside` one, and clears the mark.
  A start-up that does not reconcile (`CROMBOLO_SYNC_SCHEMA_AT_BOOT=false` with a schema
  folder) clears it too; one in compatibility mode leaves it for a server on the new files.
  A mark naming a change the site no longer holds is ignored.
- **A revert** (`revertSections`) marks its own run pending when it has one, as its code
  put back waits for a restart too; with none, it ends the reverted run's wait.
- **The bundle's change is reportable.** `PUT …/changes/served` refused an import's change:
  `ChangeRepository.held` looked only at `change_key`, which an import's run does not set,
  while the changes list and the served view know it by its bundle's id. `held`, and
  `ServedChangeRepository.newest`/`since`, now take `change_key ?? bundle_id`, as
  `fileVersions` and the changes list already did. Without it the criterion could not be met.
- **Tests** (`tests/served-after-import.test.ts`, both databases): the report reproduced — a
  making copy's site file, the editing copy reporting a change served, the import, the new
  `.type.ts` landing before the restart, the restart, the import's change reported, and the
  page's `Needs` empty and never "Changed outside the back office"; an edit outside with no
  import pending is still `outside` and held back; the start-up after an import ends its wait.
- **Docs:** `docs/changes.md` ("When it reconciles", "An import's files arrive with the
  restart", "What the served copy holds"); release notes with an upgrade note.

### Decisions taken

- **Only start-up syncs take the pending run.** The other reconciles with no run (a workspace
  opening, before a merge or an export, before an import) still record `outside`, so a save
  made while the site runs is never folded into an import, and a site that never restarts
  after a content-only import is not affected.
- **Every import or install marks its run pending,** not only one that installed code: the
  report's code arrived by a deploy beside the import, which the import cannot see.
- **The CLI's deploy-step sync** says "recorded N file(s) with the import that brought them"
  when the files went to the pending run.

### Not covered

- Code deployed and the server restarted *before* the import runs is still `outside`: no run
  exists yet to take it. The host's order has to be import, then restart on the new code.
