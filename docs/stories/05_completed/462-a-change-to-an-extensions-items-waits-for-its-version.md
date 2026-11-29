# 462 — A change to an extension's items waits for the version it was made with

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 459

## Story

As someone moving changes from the site where content is made to another site, I want a
change to an extension's pages or types to wait until the receiving site runs the same version
of that extension, so that an edit made against one version is never applied over another's.

## Context

Since `459` an extension owns its root, the pages it ships and its content, media and data
types (`extension_item`), under the same keys on every site that installs it; each site
installs and upgrades the extension itself. A change carries pages and schema files but says
nothing of the extension version they were made with. So a change made with `shop` 2.1 can be
applied to a site still on 2.0: values for fields 2.0's types do not have, or a page 2.1
reshaped, written over what 2.0 expects. The reverse, a change made with 2.0 applied over 2.1,
can bring back what the upgrade replaced.

A change touching nothing an extension owns is unaffected, and applies as it does today.

## Decisions (2026-11-29)

- **Gate on the version, not on what changed between versions.** A change that touches any
  item an extension owns names that extension and the version installed where it was made.
  Comparing the versions' types was considered and rejected as more machinery for a wait that
  upgrading ends anyway.
- **On the receiving site:**
  - **The same version installed:** the change applies as any change does.
  - **An older version installed:** the change stages, and its staged workspace says it is
    waiting ("Made with shop 2.1; this site has 2.0. Upgrade shop to apply it."). Apply is
    refused, 409, until the version matches; once the site upgrades, Apply goes through, with
    nothing sent again. A one-step apply (no stage) is refused, 409, with the same words.
  - **A newer version installed, or the extension not installed:** refused, 409, before
    anything is staged, naming the extension and both versions, or saying it is not installed
    here. Waiting would never let it through; it is made again where it came from once that
    site runs the same version.
  - **The item belongs to an extension here, but not where the change was made** (the
    extension removed there, or never installed): refused, 409, naming the item and the
    extension, as above.
- **Where it was made, a workspace based before an upgrade** has a conflict, at merge, on each
  extension item it changed that the upgrade replaced in Shared (narrowed when built, the
  user's call): the version it was based on is not the one installed now. It is
  settled as any conflict is (update from Shared, or take a side), so the change the merge
  makes is against the version installed then. This is what makes the version a change names
  true of its edits.
- **An extension's own install and upgrade changes** (`459`) name their version as any change
  does: an upgrade's change waits until the receiving site has upgraded, and is then held as
  already here.

## Acceptance criteria

- [x] A change touching items an extension owns names each extension and the version installed
      where the change was made (`ChangeBundle.extensions`); one touching none names none, and a
      bundle written before 0.86.0 names none and is treated as touching none.
- [x] Staged on a site with an older version, the staged workspace shows it waiting, naming the
      extension and both versions, and Apply answers 409 with the same words; after the
      extension is upgraded to that version, Apply applies it.
- [x] A one-step apply onto an older version answers 409 with the same words; nothing changes.
- [x] Onto a newer version, or a site without the extension, it is refused, 409, before
      anything is staged, naming the extension and the versions (or that it isn't installed).
- [x] A change made where an item is not an extension's, onto a site where it is, is refused,
      409, naming the item and the extension.
- [x] A workspace based before an upgrade has a finding at merge on each extension item it
      changed that the upgrade replaced in Shared (reworded 2026-11-29, the user's call: an item
      the upgrade left alone is not flagged), settled by updating from Shared, answering its
      conflicts, or accepting it; the merged change names the version installed then.
- [x] An upgrade's own change, staged on a site not yet upgraded, waits, and once the site
      upgrades it is held as already here.
- [x] The check (`PUT changes?check=true`), the stage answer and the remote protocol carry the
      waiting and the refusals.
- [x] Tests on both dialects, two sites side by side (`siteBeside`); `changes.md`,
      `extensions.md`, `remote-protocol.md` and the release notes.

## Plan

1. **What a change names** (`packages/transfer/src/change-bundle.ts`): `ChangeBundle.extensions?:
   Array<{ id: string; name: string; version: string }>`. `exportChange` and
   `exportWorkspace` look up each page key and type key the change carries in
   `extension_item` (`packages/data/src/repositories/extension-items.ts`) and name each owner
   once, with its installed version. No migration: it is computed at export.
2. **What the receiving site compares** (`packages/server/src/change-transfer.ts`): before
   staging, for each named extension, the installed version here; and each carried item this
   site's `extension_item` holds whose owner the change does not name. Older here: staged,
   marked waiting (the staged workspace's state, beside `stagedChanges`). Newer, missing, or
   owned here only: the refusal, alongside the existing `lackingIn` refusals.
3. **Apply** (`apply`, the staged workspace's merge): refused while waiting, recomputed against
   the version installed now, so an upgrade releases it with nothing stored but the waiting
   mark.
4. **The merge where it was made** (`workspace-merge-run.ts`): a workspace records, at its
   base, the versions of the extensions installed then (the workspace's base state; computed,
   if the base already says it, else a column, migration 113 or the next free); an extension
   item the workspace changed whose owner's version differs now is a conflict, worded "made
   with shop 2.0; shop 2.1 is installed now".
5. **The back office** (`workspaces-page.js`): the staged workspace's merge view says it is
   waiting and disables Apply, with the words above.
6. **Tests** (`tests/change-transfer.test.ts`, a 462 block): each case above, on both dialects,
   with an extension installed at two versions on two sites.
7. **Docs:** `changes.md` (what a change names, the waiting), `extensions.md` (upgrading the
   receiving site releases what waits), `remote-protocol.md` (the stage answer's waiting and
   the refusals), the release notes.

## Implementation

- **What a change names** (`ChangeBundle.extensions`, `packages/transfer/src/change-bundle.ts`;
  `packages/server/src/extension-versions.ts`): each export looks up the page keys it carries
  and the type keys its schema files define (`typeOfSchemaFile`, `extension-root.ts`) in
  `extension_item` (`ExtensionItemRepository.ownersOf`) and names each owner once,
  `{ id, name, version }`. A change made here names the version whose content stood here when
  it was made (`TransferRunRepository.versionAt`, the standing install or upgrade of the
  package then), else the one installed; an open workspace's export and page edits since a
  point, the one installed. One touching none writes `extensions: []`; a bundle without the
  field (before 0.86.0) is taken as touching none; a site bundle names none; a send-back
  names its parts' extensions. No migration.
- **The receiving site** (`checkVersions`, called from `stage` in `change-transfer.ts` beside
  `lackingIn`): each named extension against the version installed here
  (`installedExtensions`, from the site's installed packages). Older here: staged, its
  `StagedChange.extensions` kept and `waiting` on the stage outcome; newer, missing, or an
  item this site's extension owns that the change does not name: refused before anything
  is staged, with the other refusals. A one-step `apply` stages with `refuseWaiting`, so a
  change that would wait is refused with the same words and nothing is staged.
- **Apply** (`WorkspaceMerging.run` in `node-operations.ts`): a workspace holding a staged
  change is refused (409) while any extension it names is not at that version here
  (`waitingIn`), recomputed each time, so an upgrade releases it. This is the merge itself,
  so the back office's Apply, the workspace routes, the remote protocol's
  `workspaces/{key}/merge`, `PUT changes` and a workspace opened to work in all meet it.
  `WorkspaceMerging.waiting` gives the words to `GET <plugin>/api/workspaces/{key}/merge`
  (`waiting`).
- **Where it was made** (`upgradedSince`): a workspace holding no staged change has, for each
  extension item it changed whose base is not what Shared holds now (a page's base event not
  Shared's head, a type file's base not Shared's text), a finding
  `extension-upgraded:<key>` when the version standing at the workspace's opening differs from
  the one installed now ("\"Widget\": made with Shop 1.0.0; Shop 2.0.0 is installed now.").
  `WorkspaceMergeOptions.findings` (`workspace-merge-run.ts`) adds them to the merge's own, so
  they are accepted, listed and refused as findings are; the preview adds them to the plan.
  Answering the page's conflicts or updating the workspace from Shared re-bases the item and
  ends it; accepting `extension-upgraded` merges it as it is. The change it makes names the
  version installed then.
- **The remote protocol** (`remote-changes.ts`): the check's and the stage's answers carry
  `waiting`; the stage's carries `refused: true` when refused before staging, as the check's
  did. `crombolo workspace push` and `pull` print each `waiting` line.
- **The back office** (`workspaces-page.js`): the merge view lists what it waits for under
  *Waiting* and keeps Apply off, its status line saying the first.
- **Tests** (`tests/extension-versions.test.ts`, both dialects, two sites side by side, the
  second on a database of its own on Postgres, with an extension installed at two versions):
  what a change names (and none; a bundle without the field taken as touching none; `[]`
  refused for an item the extension here owns); staged onto an older version it waits, the
  check, the stage answer, the merge view and Apply all say so, a one-step apply is refused
  and changes nothing, the upgrade releases it; onto a newer version or a site without it,
  refused at stage, check and apply, nothing staged; an item owned only here refused; a
  workspace based before an upgrade, its page settled by answering its conflicts and by
  accepting, the merged change naming 2.0.0; a type file settled by updating from Shared; an
  upgrade's own change waiting, then applied and held.
- **Docs:** [`changes.md`](../../changes.md) ("An extension's version"),
  [`extensions.md`](../../extensions.md), [`remote-protocol.md`](../../remote-protocol.md), the
  release notes (a feature and an upgrade note).

### Changed from the plan

- **Plan 4 (the source's base versions) has no column:** the version at the workspace's base
  is the one standing at its opening, from the package's installs and upgrades
  (`content_transfer_run`), and an item counts only where its own base is not what Shared
  holds now. That is what lets updating from Shared, or answering the page's conflicts,
  settle it without anything stored. It differs from "each extension item it changed" in one
  case: an item the upgrade left as it was (its base still Shared's now) has no finding,
  since its edit is as true of the new version as of the old.
- **It is a finding, not a field conflict:** accepted with `extension-upgraded` ("take a
  side": the workspace's), or ended by re-basing the item; the back office's existing
  accept list shows it.
- **Plan 3's refusal is in the merge,** not only in `apply`, so every path to a staged
  workspace's merge meets it, including one opened to work in.
- **Plan 6's tests are their own file,** `tests/extension-versions.test.ts`, not a block in
  `change-transfer.test.ts`: they need real installs and upgrades of a packed extension, as
  `extension-same-keys.test.ts` does, which that file's sites do not have.
- **"Held as already here"** for an upgrade's own change needed nothing new: once the site
  has upgraded, its items stand as the change leaves them, so the merge writes nothing of
  them and records the change as applied, and staging it again skips it.

### Test runs (2026-11-29)

- Full suites: SQLite 5493 pass, 13 skip, 0 fail (an earlier run's one failure, the dialect-skip
  rule on an early return in the new file's `siteBeside`, fixed); Postgres 5494 pass, 14 skip,
  0 fail.
- Integration on Postgres (`CROMBOLO_INTEGRATION_DB=postgres`): 29 pass, 2 skip, 0 fail.
- `tests/extension-versions.test.ts`: 7 pass on each dialect; `extension-same-keys` unchanged.
- `bun run check` clean.
