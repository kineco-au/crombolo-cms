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
6. **Accepted and ignored where Main is not merge-only** (maintainer, 2026-12-21): `--merge` on
   `content publish` and `content update` makes the change in Main as usual, and `--choice` is
   ignored with it, as 700 decided for `site import --merge`.

## Proposed

- The workspace and merge are recorded exactly as if made by hand: the change, the audit log's
  merge entry, `Crombolo.WorkspaceMerged`.
- A merge that fails (a conflict, a refusal) leaves the change in its workspace and switches the
  tab there, saying why.

## Acceptance criteria

- [x] On a merge-only Main, *Save and publish* on an uncovered page the person may merge puts it in
      Main as a merge, by that person, through a workspace named after the page, with no dialog;
      the tab stays in Main.
- [x] With one merge choice declared, the button is split: its menu is the choice's options, its
      main click the default, and the answer recorded is the one picked. With none, it reads
      *Publish to Main*.
- [x] Each fallback (covered, not theirs to merge, *Save* alone, more than one choice) opens 669's
      prompt, titled *New workspace* with the info box giving its reason; inside a named workspace nothing changes.
- [x] `--merge` (with `--choice`) on the content commands publishes to a merge-only Main in one
      step, and is refused, writing nothing, where the change is covered or not theirs to merge;
      `-o json` answers the change made. `cli:spec` updated.
- [x] A failed merge leaves the change in its workspace, the tab switched there, with the reason
      shown.
- [x] Nothing changes on a site whose Main is not merge-only.
- [x] The design board shows the button in Main and each fallback.
- [x] Tests (the button's model and a browser journey), docs (`docs/workspaces.md`, "Main takes
      changes only by a merge"), release notes.

## Implementation notes

- **No fork commit.** The button is a plugin workspace action that `overwrites` Umbraco's
  `Umb.WorkspaceAction.Document.SaveAndPublish` while its condition holds (Umbraco drops an
  overwritten action only while the overwriting one is permitted), with one
  `workspaceActionMenuItem` per option: Umbraco's own split-button pattern (`uui-button-group`
  and its menu), as Save and publish is built. `publish-to-main.js` registers them from
  `workspaces.js` once `GET /mine` says `mainMergeOnly`; `publish-to-main-model.js` holds the
  decisions, tested in `tests/publish-to-main.test.ts`.
- **The one step** runs Umbraco's own `saveAndPublish()` inside the covered prompt's new
  `inWorkspace(key, run)` (its writes carry the new workspace's header; it answers whether it
  wrote and whether a write failed), then `POST /{key}/merge` with `accept: []`, then reloads
  the page in Main.
- **Server:** `GET /workspaces/publish-to-main/{page}` (`{ direct, page }`), `mainMergeOnly` on
  `GET /mine`, and `mergeOnlyInMain` names a covering workflow (`covered.workflow`) so the
  prompt can give its reason. Words of the refusal are unchanged.
- **The prompt:** titled *New workspace*; the reason in a `crombolo-callout kind="info"` under
  the title (`covered-prompt.js`).
- **A failed merge:** the tab switches to the workspace and `crombolo-not-published-line`
  (`publish-to-main-line.js`, in the screen banner the fork already gives) says why.
- **The command line:** `--merge` and `--choice` on `content publish` and `content update`
  (`support/merge-at-once.ts`); `-o json` answers `merged`. `cli:spec` updated.
- **Tests:** `tests/publish-to-main.test.ts` (the model, the manifests, `inWorkspace`),
  `tests/covered-prompt.test.ts` (the retitled prompt), `tests/main-merge-only.test.ts` (the
  route, the refusal naming the workflow, the one step through the API, two choices, setting
  off), `tests/publish-to-main-cli.test.ts`; browser: `tests/browser/publish-to-main.browser.ts`
  (split button, plain button, the Save fallback, a failed merge) on two merge-only sites
  `serve.ts` now boots (ports +8 and +9), and `covered-prompt.browser.ts` updated for the new
  title. The browser tests were written, not run.
- **Decisions taken:**
  1. A page not saved yet keeps Umbraco's *Save and publish*, so it falls back to the prompt:
     coverage and rights are asked of a page Main holds.
  2. In Main the button's menu holds only the choice's options, as the board draws it; Umbraco's
     *Unpublish*, *Schedule* and *Publish with descendants* hang off the button it replaces, so
     they are reached from a named workspace there.
  3. The merge is sent with `accept: []`: a merge with findings to accept fails, leaving the
     change in its workspace as any failed merge does.
  4. A save or publish refused inside the new workspace switches there (the back office already
     said why); one that wrote nothing (a variant picker cancelled) discards the workspace.
  5. `--merge` goes on `content publish` and `content update` (the commands that save or
     publish an existing page); `content new` keeps `--workspace`, as the back office does for a
     page not saved yet. `--merge` and `--workspace` exclude each other; `--choice` needs
     `--merge`; a Library item refuses it.
  6. Without merge-only Main, `--merge` was first refused (usage); the maintainer chose instead
     to accept and ignore it, with `--choice` (decision 6): `withMergeAtOnce` runs the change in
     Main and answers `merged: null`.
  7. On the command line, a change the person may not make or merge discards the workspace and
     says "Nothing was written."; a conflict keeps it, naming it.
- **Words beyond the board and the story:** "--merge is for pages, not Library items."; "Nothing was written." after a refusal; "Not published to Main: <reason> Your change is
  kept in the workspace "<name>"." on the command line, with the hint "`crombolo workspace merge
  "<name>"` merges it once that is settled."; "<name> was merged into Main." (700's words); the
  flags' summaries.
- **Differences from the board:** Umbraco's look (uui buttons, its split-button menu without
  check marks); the info box is the plugin's `crombolo-callout`; the failed-merge line is a
  warning callout in the screen banner above the page.
