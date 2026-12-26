# 867 — The History tab in a workspace has no Save button

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** XS · **Release:** 0.116.0
**Depends on:** —

## Story

As someone looking at an older version, I want only the buttons for restoring it, so that I'm not offered a save that has nothing
to do with what I'm looking at.

## Context

Seen while building `846`. With the History tab open, its restore buttons take the place of the saving ones in the bar at the foot
(`714`, `SAVING_ACTIONS` in `history-views.js`). In a workspace, *Save* stays beside them.

**The cause,** read in the code: a workspace's *Save* and its *More* menu are buttons of their own
(`workspace-bar-model.js`), and so are those of a page a workflow covers (`covered-save-model.js`). Only the usual ones are
told to go when the tab opens. So a covered page in Main should show the same fault.

## Acceptance criteria

- [x] In a workspace, the History tab of a page, a Library item and a media item shows its restore buttons and no saving ones.
- [x] The same in Main for an item that a workflow covers.
- [x] Leaving the tab brings the workspace's own buttons back, with unsaved changes kept.
- [ ] A browser test covers one of each. No command: it is what a screen shows.
- [x] Release notes say so.

## Implementation

- **The fault in Main,** seen before the fix: a covered page kept all its saving buttons, an administrator's and an editor's. A covered
  Library or media item did not, as its buttons take on the conditions of the ones they stand in for (`registerCoveredKinds`).
- **The fix:** `SAVING_ACTIONS` in `history-views.js` names the buttons of the workspace's bar and of the covered ones, from the
  models that make them. A unit test fails for a button of these screens that isn't in it.
- **Seen on a throwaway site:** each of the three in a workspace, covered in Main and not covered, with a name and a field typed and
  kept.
- **As before:** with the current version or the draft chosen there is nothing to restore, so the bar is empty.
- **Not seen yet:** the browser test (`tests/browser/history-bar.browser.ts`) runs in CI.
