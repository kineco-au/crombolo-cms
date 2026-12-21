# 716 — A covered page says on its buttons that it saves to a workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** —
**Depends on:** 669, 684, 703

## Story

As an editor opening a page a workflow covers, I want the buttons at the foot of it to say that my
change is saved to a workspace, so that a *New workspace* dialog does not take me by surprise once I
have made it.

## Context

Asked by the maintainer, 2026-12-21. In Main, a page one or more workflows cover shows the usual
*Save* and *Save and publish*. Neither can do what it says: the server refuses a covered change
(story `669`) and the back office then opens the *New workspace* dialog (`covered-prompt.js`), after
the person has pressed a button that promised something else. That dialog only makes a new workspace:
there is no way in it to put the change in one already open.

Story `703` met the same surprise where Main takes changes only by a merge and no workflow covers the
page: its *Publish to Main* takes the place of *Save and publish* while a condition holds
(`publish-to-main.js`), with no fork commit. The same pattern fits here.

## Decided

Maintainer, 2026-12-21: on a page one or more workflows cover, open in Main, *Save* is a dropdown
button, as *Save and publish* is, holding:

- **Save as New Workspace**
- **Save Into Workspace**

Administrators keep a plain *Save* as well.

## Decisions to take

1. **What *Save as New Workspace* asks.** The workspace's name, filled in with the page's, as today's
   dialog does but now expected (recommended); or nothing, naming it after the page at once.
2. **What *Save Into Workspace* offers.** The open workspaces the person may change, chosen in a
   dialog or from the menu itself. One waiting for approval is read only, so is not offered. With
   none to offer, the choice is not shown (recommended) or is greyed.
3. **A workspace that already changes this page.** Refuse, and offer to open the page there
   (recommended); or let the person choose between the two versions; never replace it silently.
4. **The ways past a workflow,** which today's dialog holds: *Publish without approval*, for a
   publisher the workflow lets skip it (story `671`) and, with a reason, for an administrator (story
   `672`). In the *Save* menu (recommended), or in the dialog as now.
5. **What else shows them.** Media, Library items, and the types, code and settings a workflow covers
   by kind (story `684`) meet the same dialog; so does *Save* on a page where Main takes changes only
   by a merge. All of them (recommended), or pages first.
6. **Unpublish, Schedule and Publish with descendants,** which hang off the button being replaced: left
   out in Main on a covered page (recommended), or kept, each asking for a workspace.

## To approve on the design board

- The bar on a covered page in Main, with and without a workspace to save into, and for someone who
  may skip the workflow.
- Choosing the workspace, and one that already changes the page.
- The words, their capitals included: the rest of the bar reads *Save and publish*.

## Acceptance criteria

- [ ] On a covered page in Main *Save* is a dropdown holding the two choices, and an administrator has
      a plain *Save* too, from when the page opens, a new page beneath a covered one included.
- [ ] *Save as New Workspace* makes the workspace, saves the change in it and leaves the person there.
- [ ] *Save Into Workspace* saves the change in the workspace chosen and leaves the person there; one
      waiting for approval, or that they may not change, is not offered, and the server refuses it.
- [ ] Nothing typed is lost when a save is refused, cancelled or fails.
- [ ] A page no workflow covers, one whose workflow is turned off, and any page in a workspace keep the
      buttons they have.
- [ ] A page that becomes covered while it is open is still caught by the server, with today's dialog.
- [ ] No new command: `--workspace <name>` already makes or uses a workspace on each command that
      changes covered content (stories `669`, `684`), and a test holds both.
- [ ] Unit tests of which buttons show, and a browser test of each journey, run in CI.
- [ ] `docs/workflows.md`, `docs/workspaces.md` and the release notes.
