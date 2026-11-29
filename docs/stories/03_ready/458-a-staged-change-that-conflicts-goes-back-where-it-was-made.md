# 458 — A staged change that conflicts goes back to where it was made

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 457

## Story

As someone whose staged changes conflict with what was done on the site they were sent to,
I want to send that site's changes back to where mine were made, so that the difference is
settled there, nothing done on either site is lost, and what I send next applies cleanly.

## Context

A staged workspace is applied whole or rejected whole (`457`). When it conflicts, the
target has changed what the staged changes change since they were made: a fix made
directly on the target, say. Rejecting the workspace and sending it again changes nothing;
editing it on the target is what `457` stops. The target's changes need to reach the site
the staged changes came from, be settled with that site's own work there, and come back
as part of the next change.

Every merge on a site is recorded as a change, and any change exports as a bundle that
stages on another site (`383`), so the target's changes can travel back. On the source
they are staged into a new workspace to work in (`386`'s `editable`), and merged there
three ways against its Shared like any workspace: an item the source has also changed is a
conflict to settle, not an overwrite.

**What comes back has to say it includes the target's changes.** Change A from the source
sets a field to `vA`; the target's own change H set it to `vH`, so A conflicts there. H goes
back, and is settled on the source as `vS`. Today a staged workspace holding one change
merges under that change's key (`mergeStaged`), edited or not, so the source would hold a
change keyed H that says `vS`: the target skips it as applied, and A conflicts again, as
it still expects the field as it was before H. Instead:

- **A staged workspace opened to work in merges as a change of its own,** whose bundle names
  the staged changes as `includes`; they are recorded as applied there under their own keys.
  A locked one still merges under the staged change's key, as now.
- **On the target, an item that conflicts only with a change the staged changes include** is
  not a conflict: it is taken as the last staged change to touch it left it. The target's
  last change to the item is H, A expects what came before H, and S, staged after A,
  includes H, so the item is as S left it. A change to the item after H, which nothing
  staged includes, is still a conflict.

Decided on 2026-11-29: changes record what they include (rather than the source measuring its
next change from what the target holds), so each change keeps its own history.

**What goes back is whole changes, as one bundle.** Sending only the items in conflict would
let the source record H as included while holding part of it, so a later change from the
source would overwrite the rest of H without a conflict. The bundle is one change, under a
key of its own, holding the items of the target's changes behind the conflicts (oldest
first, each item as the last of them left it) and naming them as `includes`, so it travels
as any change does.

**No round can be one that changes nothing.** A merge must never loop: every conflict a
staged workspace meets has a way out that ends it. A send-back carries only changes the
source lacks, so each round brings it something new, and rounds stop once the target stops
being edited meanwhile. Where every change behind the conflicts is one the source already
holds (one that came from it, or one sent back before), sending back would change nothing:
it is refused, saying the source holds them and so what it next sends should settle them,
naming the change there that includes them where it is known, and that the workspace can
still be opened to work in here.

Carrying the bundle between the sites is the caller's: the back office's download, the
command line, or a pipeline using the remote protocol.

## Acceptance criteria

- [ ] A change bundle may name `includes`: changes whose effect it carries. Applied, each is
      recorded as applied there under its own key; one the site already holds is left.
- [ ] A staged workspace's merge report names, for each item in conflict, the change on
      this site that last changed it.
- [ ] *Reject and send back* rejects a staged workspace and gives one change bundle holding
      every item of the changes behind its conflicts and naming them as `includes`: in the
      back office (a download), as `POST <plugin>/api/workspaces/{key}/send-back`, the
      remote protocol, and the command line.
- [ ] Staged on the source, the bundle always opens a new workspace to work in: `into=`
      is refused for it, and no workspace open on the source changes.
- [ ] Merged on the source, an item the source's Shared also changed is a conflict settled
      there; a staged workspace opened to work in merges as a change of its own, including
      the staged changes, while a locked one merges under the staged change's key, as now.
- [ ] Staged on the target, an item in conflict only with a change the staged changes
      include is taken as the last of them left it; one changed there since is still a
      conflict.
- [ ] A send-back carries only changes the source lacks: a change applied here from the
      source, or sent back before, is left out. One with nothing left to carry is refused
      (409), saying the source holds them and that the workspace can be opened to work in,
      and the staged workspace is kept.
- [ ] Tests on both dialects: a page and a file changed on both sites go round the trip
      and apply cleanly, keeping both sites' edits; a target edit after the one sent back
      still conflicts; an open workspace on the source is left untouched.
- [ ] Tests that no merge loops, on both dialects:
      - **Rounds end:** the target edited again during the round trip; the second send-back
        carries only that edit, and the promotion after it applies. Two edits, two rounds.
      - **Nothing to send:** the same change promoted again without what settled it
        conflicts again, and send-back is refused naming the source's settling change,
        rather than sending what the source already holds.
      - **A conflict whose cause came from the source** (applied here from it): send-back is
        refused, and opening the workspace to work in settles and merges it.
      - **Sent back twice:** the same send-back staged twice on the source is skipped the
        second time, as held.
      - **The source moves meanwhile:** the source's Shared changed again after the
        send-back was staged is a conflict settled in that workspace, never a refusal.
      - **Every way out ends it:** after each of the above, the next promotion applies
        with no conflict, or the workspace is merged; none needs a third attempt with
        nothing changed.
- [ ] [`changes.md`](../../changes.md), the change bundle's format, the remote protocol
      table, the command line's help, and the release notes.

## Plan

1. **Format:** `includes?: string[]` on `ChangeBundle` (`packages/transfer/src/change-bundle.ts`),
   read and written; older bundles have none.
2. **The source's merge:** `mergeStaged` merges a workspace opened to work in under a key of
   its own with `includes` = its staged changes, each recorded in `applied_change`; a locked
   one as now.
3. **The target's staging:** in `stage`, an item not as the change found it is checked
   against the last change here to touch it (`change_item`); if a change staged in the same
   workspace (this one or a later one) includes it, it is taken as the last staged change
   left it, for pages, fields (`439`'s bases) and files (`457`'s base).
4. **The merge report** names each conflicting item's last change here.
5. **Send back:** `POST <plugin>/api/workspaces/{key}/send-back` discards the staged
   workspace and returns the bundle; the remote protocol's equivalent; a back-office
   button that downloads it; `crombolo changes send-back <workspace> -o <file>`.
6. **The source's staging** of a bundle with `includes` always opens a workspace to work in;
   `into=` refuses it.
7. **Send-back's contents:** the changes behind the conflicts (`change_item`), less those
   applied here from elsewhere that the source holds (`applied_change`, the bundle's
   `source`) and those sent back before (recorded with the send-back); none left is 409.
8. **Tests** (both dialects, `tests/change-transfer.test.ts`, two sites as there): the round
   trip for a page field and a file; a later edit on the target still conflicts; an open
   workspace on the source untouched; `includes` already held is left; and the loop tests
   above, in their own `describe`, each driving the round trip to its end.
9. **Docs:** `changes.md`, the bundle format, the remote protocol table, the CLI's help, the
   release notes.
