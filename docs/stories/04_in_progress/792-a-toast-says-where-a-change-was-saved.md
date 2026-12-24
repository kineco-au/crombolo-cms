# 792 — A toast says where a change was saved

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** to be decided
**Depends on:** 716, 777

## Story

As someone whose change was saved in a workspace, I want to be told which, with a way to it, so that I
know where my work is.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24. Asked for by the maintainer.

The back office saves a change somewhere other than where the person was looking in several places:
*Save as new workspace* and *Save into workspace* (stories `716`, `720`, `777`), a publish from Main that
a workflow covers (story `669`), a publish in one step that could not be merged (story `703`), and a
site's own button whose change is kept for approval (story `785`). Some move the tab into the workspace,
some open another tab, and one writes a line at the top of the page. None says it the same way.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **"Saved in <workspace>", with *Open*,** which opens the item in that workspace. Where the tab has moved
   there already, *Open* is left out, as it would do nothing. A link to the workspace's own page, and one
   back to Main, were offered and not chosen.
2. **It takes the place of "Document saved"** where a change made in Main goes into a workspace. A plain
   save, in Main or in a workspace, says what it does now. Showing both, and saying it on every save in a
   workspace, were offered and not chosen.
3. **For a publish, only when the change is kept,** beside the line at the top of the page that says why
   ("Not published to Main: …"). One that goes live says only what it says now. Never for a publish, and
   both times, were offered and not chosen.

Taken as defaults, not asked:

- **It fades as the back office's other toasts do.** The line at the top stays until closed.
- **The back office shows it for a site's own button too** (story `785`), where the change is kept in a
  workspace or sent for approval. The tab stays in Main there, so *Open* is offered.
- **No drawing:** it is the back office's own toast, with words and a link.

## Where it shows

| What was done from Main | The tab | *Open* |
|---|---|---|
| *Save as new workspace*, *Save into workspace*, of a page, a Library item, media, a type, code or a setting | moves there | no |
| A change a workflow covers, or in a site that changes Main only from a workspace, kept through the prompt | moves there | no |
| A publish kept because it could not go live | moves there | no |
| A site's own button, kept or sent for approval, or `saveDraft` into a workspace | stays in Main | yes |

Anywhere else the build finds a change kept in a workspace with the tab left in Main, *Open* is offered.

## Acceptance criteria

- [ ] Each row above shows "Saved in <workspace>" once, with *Open* where it says, and *Open* shows the
      item in that workspace.
- [ ] "Document saved", and its like for the other kinds, does not show beside it. A plain save says what
      it did before.
- [ ] A publish that goes live shows no such toast; one that is kept shows it with the line.
- [ ] It is seen after the tab has moved, a page that reloads to do so included.
- [ ] It is the back office's own toast, never the browser's `alert`, and is read out by a screen reader.
- [x] A save that is refused or cancelled does not show it.
- [x] No operation is added, so there is no command.
- [ ] A browser test of each row, release notes.

## Notes

- `UMB_NOTIFICATION_CONTEXT` and `peek` are how the plugin's other screens show one
  (`created-notifications.js`).
- `covered-save.js` moves the tab with `switchWorkspace`; `publish-to-main-line.js` writes the line.

## Implementation

- **The toast** is `saved-in.js`, a layout of its own in the back office's notifications, so it fades and is
  read out as they are. What it decides is `saved-in-model.js`. `workspaces.js` installs it.
- **A tab that moves:** `moveToSaved` switches, then says it, for *Save as new workspace* and *Save into
  workspace* (`covered-save.js`, `covered-save-button.js`, `publishing-steps.js`), the covered prompt
  (`covered-prompt.js`) and a kept publish (`follow`). What is to be said is in `sessionStorage` over the
  switch, for a page that reloads on the way. Where the switch fails, the toast has *Open*.
- **In place of the save's own:** `quietly` closes each success toast shown while the save runs, through the
  notification context's list. Warnings and errors stay. A kept publish no longer says it was published,
  scheduled or unpublished.
- **A site's own button:** `publishing.js` says it on `crombolo:published`, where the tab is in Main.
  *Open* opens the page in that workspace in a tab of its own. A refusal with `keptIn` now raises the event too.
- **Every write the covered prompt sends again** shows it, not only a save: a move, a sort or a delete in the tree.
- **Left as it is:** an import into a workspace (story `695`), whose screen names the workspace and has *Open the
  workspace*.
- **Tests:** `tests/saved-in.test.ts` and `tests/publishing-contract.test.ts`; in the browser suite
  `covered-save`, `covered-save-kinds`, `covered-prompt`, `covered-kind-prompt`, `publish-to-main` and
  `publishing`. The browser tests are written and not yet run, so the criteria they show are not ticked.
