# 867 — The History tab in a workspace has no Save button

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** XS · **Release:** to be decided
**Depends on:** —

## Story

As someone looking at an older version, I want only the buttons for restoring it, so that I'm not offered a save that has nothing
to do with what I'm looking at.

## Context

Seen while building `846`. With the History tab open, its restore buttons take the place of the saving ones in the bar at the foot
(`714`, `SAVING_ACTIONS` in `history-views.js`). In a workspace, *Save* stays beside them. The cause hasn't been looked for.

## Acceptance criteria

- [ ] In a workspace, the History tab of a page, a Library item and a media item shows its restore buttons and no saving ones, as in
      Main.
- [ ] Leaving the tab brings the workspace's own buttons back, with unsaved changes kept.
- [ ] A browser test covers one of each. No command: it is what a screen shows.
- [ ] Release notes say so.
