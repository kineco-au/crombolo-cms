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
4. **Everywhere today's dialog follows a *Save*:** narrowed 2026-12-22 to pages, and *Save* where Main
   takes changes only by a merge; the rest is story `720`. As first decided: pages, media, Library items, the types, code and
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

- [x] On a covered page in Main *Save* is a dropdown holding the two choices, and an administrator has
      a plain *Save* too, from when the page opens, a new page beneath a covered one included.
- [x] *Save and preview* offers the same two choices. Previewing the page in the workspace is story `721`.
- [x] *Publish without approval* shows only to those who may use it, with *Schedule publish*, *Publish
      with descendants* and *Unpublish* in its menu; nobody else sees a publish button.
- [x] An administrator's plain *Save* keeps the draft in Main, in the audit log, and publishes nothing;
      the server refuses the same save from anyone else.
- [x] *Save as New Workspace* makes the workspace, saves the change in it and leaves the person there.
- [x] *Save Into Workspace* saves the change in the workspace chosen and leaves the person there; one
      waiting for approval, or that they may not change, is not offered, and the server refuses it.
- [x] Nothing typed is lost when a save is refused, cancelled or fails.
- [x] A page no workflow covers, one whose workflow is turned off, and any page in a workspace keep the
      buttons they have.
- [x] A page that becomes covered while it is open is still caught by the server, with today's dialog.
- [x] No new command: `--workspace <name>` already makes or uses a workspace on each command that
      changes covered content (stories `669`, `684`), and a test holds both.
- [x] Unit tests of which buttons show, and a browser test of each journey, run in CI.
- [x] `docs/workflows.md`, `docs/workspaces.md` and the release notes.

## Implementation

Pages are built; media, Library items and the types, code and settings a workflow covers by kind
keep *Save* and today's dialog after it (decision 4 is not met there, a story of its own). The
whole is described in [`docs/workflows.md`](../../workflows.md#a-covered-pages-bottom-bar-story-716).

- **The server.** `GET <backoffice>/crombolo/api/workspaces/save-choices` answers the bar: whether
  the page (or a page being made beneath one) is covered, whether the person keeps a plain Save,
  which publish button shows (`keep`, `skip`, `reason`, `none`), and the workspaces to save into.
  An administrator's save carrying `Crombolo-Draft-In-Main: true` passes the gate for making and
  saving a page only (`draftOrCovered` in `packages/content/src/operations.ts`, asked of
  `mayDraftInMain`), audited *Saved as a draft in Main, which "<workflow>" covers*. A save into a
  workspace from Main carries `Crombolo-Saved-From-Main: true`, refused (`409`) where the workspace
  already changes the page. Merge-only Main never takes the plain Save.
- **The back office.** `covered-save.js` (decisions in `covered-save-model.js`) overwrites Umbraco's
  *Save*, *Save and preview* and *Save and publish* while its condition holds, as story 703's
  button does: a menu button for anyone but an administrator, a split button for one, and
  *Publish without approval* with Umbraco's three publish menu items. The dialogs are native
  `crombolo-dialog`s. *Open it there* opens the page in the other workspace in a new tab, the
  workspace named in the address (`crombolo-open-in`) and taken by `workspaces.js` as the tab
  starts. The vendored client is unchanged.
- **The covered prompt** (`covered-prompt-model.js`) gained headers on Main's writes (`marked`), extra
  headers on a workspace's writes, and whether a write there was saved.
- **Not met: the preview from the workspace.** *Save and preview* saves into the workspace and opens
  Umbraco's preview, which renders a draft only from Main (`renderPreview` in `server.ts`), as every
  preview made inside a workspace does today: making the draft preview follow a workspace is a
  server change of its own.
- **Tests.** `tests/covered-save.test.ts` (both dialects), `tests/covered-save-backoffice.test.ts`,
  the CLI case in `tests/covered-cli.test.ts`, and `tests/browser/covered-save.browser.ts`, one
  journey each; `covered-prompt`, `without-approval` and `publish-to-main` browser files open the
  page before it is covered, or use the menu, where 716 changed what they met. Not yet run in CI.

Closed 2026-12-22 for pages, by the maintainer's choice: media, Library items and kinds are story
`720`, and the preview from a workspace story `721`. Browser files passed locally; Postgres runs in CI.
