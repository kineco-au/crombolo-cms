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
  extension item it changed: the version it was based on is not the one installed now. It is
  settled as any conflict is (update from Shared, or take a side), so the change the merge
  makes is against the version installed then. This is what makes the version a change names
  true of its edits.
- **An extension's own install and upgrade changes** (`459`) name their version as any change
  does: an upgrade's change waits until the receiving site has upgraded, and is then held as
  already here.

## Acceptance criteria

- [ ] A change touching items an extension owns names each extension and the version installed
      where the change was made (`ChangeBundle.extensions`); one touching none names none, and a
      bundle written before 0.86.0 names none and is treated as touching none.
- [ ] Staged on a site with an older version, the staged workspace shows it waiting, naming the
      extension and both versions, and Apply answers 409 with the same words; after the
      extension is upgraded to that version, Apply applies it.
- [ ] A one-step apply onto an older version answers 409 with the same words; nothing changes.
- [ ] Onto a newer version, or a site without the extension, it is refused, 409, before
      anything is staged, naming the extension and the versions (or that it isn't installed).
- [ ] A change made where an item is not an extension's, onto a site where it is, is refused,
      409, naming the item and the extension.
- [ ] A workspace based before an upgrade has a conflict at merge on each extension item it
      changed, settled as any conflict is; the merged change names the version installed then.
- [ ] An upgrade's own change, staged on a site not yet upgraded, waits, and once the site
      upgrades it is held as already here.
- [ ] The check (`PUT changes?check=true`), the stage answer and the remote protocol carry the
      waiting and the refusals.
- [ ] Tests on both dialects, two sites side by side (`siteBeside`); `changes.md`,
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
