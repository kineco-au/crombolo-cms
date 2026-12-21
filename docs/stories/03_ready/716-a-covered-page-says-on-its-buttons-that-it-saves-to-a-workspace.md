# 716 — A covered page says on its buttons that it saves to a workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** —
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

Planned with the maintainer, 2026-12-21:

1. **An administrator's plain *Save* keeps the draft in Main,** with no dialog and no reason, recorded
   in the audit log. Nothing goes live by it: publishing without approval still asks for a reason. It
   changes story `669`'s rule, by which nobody's covered change is made in Main, for this alone.
2. **A publish button shows only to those who can use it:** *Publish without approval*, for an
   administrator, with a reason (story `672`), and for a publisher every covering workflow lets skip it
   (story `671`). *Unpublish*, *Schedule* and *Publish with descendants* go with it.
3. **A workspace that already changes the page is refused,** and nothing is saved: the person is told so
   and offered the page there.
4. **Everywhere today's dialog follows a *Save*:** pages, media, Library items, the types, code and
   settings a workflow covers by kind (story `684`), and *Save* where Main takes changes only by a
   merge (story `703`).

Taken as defaults, not asked:

- **One *Save* button.** For an administrator a click saves and the arrow opens the two choices; for
  anyone else a click opens them, so nothing is done that was not chosen.
- ***Save and preview* is a dropdown too,** with the same two choices, as it saves first: the preview
  opens from the workspace. For an administrator a click saves the draft in Main and previews it.
- ***Save as New Workspace* asks for the name,** filled in with the item's.
- ***Save Into Workspace* is not shown** where there is no workspace to offer: only those the person may
  change are, so never one waiting for approval.
- **The page in the other workspace opens in a new tab,** so what was typed in Main is still there.
- **Where Main takes changes only by a merge,** an administrator has no plain *Save* either.

## Design

Approved 2026-12-21, words included: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 36.
The choices read *Save as new workspace* and *Save into workspace*, in the capitals of the bar's other
buttons. An editor sees two buttons, *Save* and *Save and preview*; *Publish without approval* takes
the place of *Save and publish* for those who may use it, with its menu.

**Built after** `698`, `699`, `714` and `692`.

## Acceptance criteria

- [ ] On a covered page in Main *Save* is a dropdown holding the two choices, and an administrator has
      a plain *Save* too, from when the page opens, a new page beneath a covered one included.
- [ ] *Save and preview* offers the same two choices, and previews the page in the workspace.
- [ ] *Publish without approval* shows only to those who may use it, with *Schedule publish*, *Publish
      with descendants* and *Unpublish* in its menu; nobody else sees a publish button.
- [ ] An administrator's plain *Save* keeps the draft in Main, in the audit log, and publishes nothing;
      the server refuses the same save from anyone else.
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
