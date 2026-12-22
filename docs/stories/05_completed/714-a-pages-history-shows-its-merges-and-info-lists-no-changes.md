# 714 — A page's History shows its merges, and its Info tab lists no changes

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** —
**Depends on:** 592, 675

## Story

As someone looking at what happened to a page, I want one place that lists it, so that I don't read
the same saves and publishes on two tabs.

## Context

Asked by the maintainer, 2026-12-21. A page's Info tab has a *Changes* list (story `675`) and its
History tab lists its versions (story `592`): every save and publish in Main is on both.

Only *Changes* has:

- **a merge as one entry,** with its workspace's name and who sent it. History shows its versions
  as saved or published by whoever merged;
- **the threads a merge kept.** Without it they are read only by `crombolo content comments <page>
  --merged`;
- **a change before and after, in one step.** History compares a version with the draft unless
  another is chosen;
- **a merge's own go-live time.** History has a "Scheduled on approval" entry beside it.

Only History has restoring, a language at a time, any two versions compared, an approval's steps,
unpublishes, the saves cleanup removed, and Library items.

## Decided

Maintainer, 2026-12-21: *Changes* leaves the Info tab and History stays, once History holds what
only *Changes* had.

Choosing a version shows its changes beside the list and, for a merge, its comments below them, with
no tabs. *Comments* is shown for merges only (maintainer, 2026-12-21). The
list is paged, five to a page.

The restore buttons are in the bar at the foot of the screen, where *Save* and *Save and publish* are
on the Content tab, and nowhere else: not on the list's rows, nor in the panel beside it.
*Restore ticked as draft* becomes *Restore selected properties as draft*, with no count.

**Design:** approved 2026-12-21, <https://claude.ai/artifact/RK6S7QgPVMHpRUTxAr5Thc>, artboards "714: A
merge in History" and "714: A version beside the one before it".

- **A merge is one entry:** its workspace's name, "Merged <date> by <name> · sent by <name>", and a tag
  "Goes live <date>". "Sent by" only where it was sent for approval.
- **The panel:** *Changes*, then, for a merge only, *Comments*, which says "No comments." where
  it kept none.
- **Compared with** the version before it at first; the draft and every other version can be chosen.
- **Restoring** brings back the version chosen, whatever it is compared with; for a merge, the page as
  it was just after it. The draft offers none.
- **The bar at the foot** holds *Restore selected properties as draft*, greyed until one is ticked, and
  *Restore as draft*, in place of *Save* and *Save and publish* on this tab.

## Settled by default

Not decided by the maintainer: said to them 2026-12-21, and to be changed if they say otherwise.

- **A Library item** gets the bar, the paging and the comparison with the version before too.
- **A merge whose versions cleanup removed** stays listed with its comments, with nothing to compare
  or restore.
- **One language shown** lists the merges that changed that language or what all languages share.

## Acceptance criteria

- [x] History lists each merge once, with its workspace's name, who merged it, who sent it when
      it was sent for approval, and when it goes live where that is set; its versions are not listed again beside it. A merge that wrote no version
      of the page is listed too.
- [x] Choosing a version shows every field before and after it, and for a merge the threads it
      kept below, read only, or "No comments."; any other version has no *Comments* section.
- [x] The list shows five entries a page, versions, events and removed saves alike, paged underneath
      in place of *Show older*.
- [x] An older version opens compared with the one before it; the draft and every other version
      can still be chosen; restoring works as before, whole, in one language or by property.
- [x] Languages, events, removed saves, a workspace's own history and Library items work
      as they do now.
- [x] The Info tab has no *Changes* list, and keeps General and its other boxes.
- [x] `crombolo content history` names a version's merge, who merged it and who sent it, here and with `--profile`,
      from a site on an older release too; `content comments --merged` is unchanged.
- [x] Tests on both databases, and a browser test of a merge in History, run in CI.
- [x] `docs/comments.md`, `docs/workspaces.md`, `docs/remote-protocol.md`, the CLI reference and
      the release notes.

## Implementation

- **Server:** `page-merges.ts` reads the merges into a page; `page-history.ts` gives them as `merges`,
  and a version its `merge` and the version `before` it. The compare route takes `from=none`. No
  migration. The `/changes` routes stay, as they are in the published protocol.
- **Who merged it** is the last approver of an approved merge, which is made as its sender.
- **Back office:** `history-tab.js` and `history-model.js`; the bar at the foot is `history-bar.js`,
  `history-actions.js` and `history-bar-condition.js`. `page-changes.js` is removed. *Save and
  preview* and *Publish to Main* give way to the bar with the other saving buttons.
- **CLI:** `content history` marks versions and removed saves with their merge.
- **Tests:** `page-history-merges`, `approver-comments`, `history-tab`, `undo-cli`,
  `workspace-requests-cli`; browser, `history` and `approver-comments`.

Browser tests `history.browser.ts` and `approver-comments.browser.ts` passed locally, after the
tests were fixed for the `Save…` label and the comparison's headings were kept from breaking
mid-word. Postgres is left to CI.

Words approved by the maintainer 2026-12-22, the ones chosen in the build included: "Nothing", "No longer kept.",
"…", "· goes live <date>", "The site" for a merge no person made, and the command line's merge lines.
