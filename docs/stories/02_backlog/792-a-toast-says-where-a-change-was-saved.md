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

## Proposed

- **A toast, wherever a workspace is made for someone or saved into,** naming the workspace, with a link
  that opens it.
- **The same words everywhere,** in the back office's own toast.
- **Where the tab has moved into the workspace,** the toast still says so, as the page looks the same.

## Open decisions

1. **The words.** Suggested: "Saved in Spring sale", with *Open* as the link. To be approved.
2. **After a publish in one step,** where the workspace is merged and closed at once. Recommended: none,
   as the change is in Main.
3. **How long it stays.** Recommended: as the back office's other toasts, and until closed where the
   change could not be merged.
4. **The line at the top of the page** after a publish that could not be merged ("Not published to Main:
   … Your change is kept here."). Recommended: it stays, with the toast beside it.
5. **A site's own button** (story `785`). Recommended: the back office shows the toast for it too, so that
   a site's code need not.

## Acceptance criteria

- [ ] Each of the places above shows the toast, naming the workspace, and its link opens that workspace
      on the item saved.
- [ ] It is the back office's own toast, never the browser's `alert`, and is read out by a screen reader.
- [ ] Nothing is shown twice for one save.
- [ ] No operation is added, so there is no command.
- [ ] The words, approved first.
- [ ] A browser test of each place, release notes.

## Notes

- `UMB_NOTIFICATION_CONTEXT` and `peek` are how the plugin's other screens show one
  (`created-notifications.js`).
- `covered-save.js` moves the tab with `switchWorkspace`; `publish-to-main-line.js` writes the line.
