# 703 — Where Main takes changes only by a merge, a publish no workflow covers can go to Main in one step

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** next
**Depends on:** 669, 696, 702

## Story

As an editor on a site whose Main takes changes only by a merge, I want to publish a page that no
workflow covers straight into Main from the prompt that asks for a workspace, so that a one-page
fix takes one step, not a name, a save into a workspace, then finding the workspace and merging it.

## Context

With `mainMergeOnly` (the merge-only setting), Save or Publish in Main opens 669's prompt ("Main
takes changes only by a merge"). Its only way forward is *Create workspace*: the change is held in
a new named workspace, and the tab switches to it. Getting it into Main then takes a separate
merge. For one page no workflow covers, the person could merge it themselves at once (650), so the
extra steps add nothing. The change still goes through a workspace and a merge, and is recorded as
one.

Asked for by another session. Decided with the maintainer on 2026-12-21: no dialog. Publish
itself goes to Main, and a declared merge choice moves onto the button. The board is artboard 34.
The words on artboards 34 and 10 were approved on 2026-12-21.

## Decisions

1. **No dialog.** In Main, where the person may merge the change and no workflow covers it,
   *Save and publish* makes the save and publish in a workspace named after the page (as
   *Create workspace*'s field starts), merges it at once as that person, and leaves the tab in
   Main. Nothing is sent for approval.
2. **A declared choice is a split button.** With one merge choice declared (696, 702), the button's
   menu is that choice's options (e.g. *Publish now*, *Wait for the next release*); its main click
   is the choice's default. The answer picked is recorded on the change. With none declared, the
   button is a plain *Publish to Main*.
3. **Fallbacks keep 669's prompt:** *Save* without publishing (a draft still needs a workspace
   to hold it); more than one merge choice declared (a menu cannot ask two questions); the person
   may not merge it; a workflow covers it (artboard 10's prompt). Both prompts are retitled
   *New workspace*, with an info box under the title giving the reason: "Main takes changes only
   by a merge, so this change needs a new workspace.", or, where a workflow covers it, "<Workflow>
   covers this page, so this change needs a new workspace." (artboard 10 updated).
4. **Inside a named workspace nothing changes:** Publish stays within it, and the choice is asked
   at the merge.
5. **The command line does it too:** `--merge` on the content commands that save or publish
   (`crombolo content publish <page> --merge`), with `--choice key=option` (696). It opens a
   workspace named after the page, makes the change there and merges it at once as the signed-in
   person, as 700's `site import --merge` does for an import. It is refused, naming why, where a
   workflow covers the change or the person may not merge it, and nothing is written.

## Proposed

- The workspace and merge are recorded exactly as if made by hand: the change, the audit log's
  merge entry, `Crombolo.WorkspaceMerged`.
- A merge that fails (a conflict, a refusal) leaves the change in its workspace and switches the
  tab there, saying why.

## Acceptance criteria

- [ ] On a merge-only Main, *Save and publish* on an uncovered page the person may merge puts it in
      Main as a merge, by that person, through a workspace named after the page, with no dialog;
      the tab stays in Main.
- [ ] With one merge choice declared, the button is split: its menu is the choice's options, its
      main click the default, and the answer recorded is the one picked. With none, it reads
      *Publish to Main*.
- [ ] Each fallback (covered, not theirs to merge, *Save* alone, more than one choice) opens 669's
      prompt, titled *New workspace* with the info box giving its reason; inside a named workspace nothing changes.
- [ ] `--merge` (with `--choice`) on the content commands publishes to a merge-only Main in one
      step, and is refused, writing nothing, where the change is covered or not theirs to merge;
      `-o json` answers the change made. `cli:spec` updated.
- [ ] A failed merge leaves the change in its workspace, the tab switched there, with the reason
      shown.
- [ ] Nothing changes on a site whose Main is not merge-only.
- [ ] The design board shows the button in Main and each fallback.
- [ ] Tests (the button's model and a browser journey), docs (`docs/workspaces.md`, "Main takes
      changes only by a merge"), release notes.
