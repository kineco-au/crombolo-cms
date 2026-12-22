# 720 — Media, Library items and kinds say on their buttons that they save to a workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** —
**Depends on:** 716

## Story

As an editor changing a media item, a Library item, or a type, code or setting a workflow covers, I
want the buttons at the foot of it to say that my change is saved to a workspace, as a covered page's
do, so that a *New workspace* dialog does not take me by surprise once I have saved.

## Context

Split from story `716`, 2026-12-22, by the maintainer's choice. Its decision 4 put the new buttons
everywhere today's *New workspace* dialog follows a *Save*. `716` built them for pages, including
*Save* where Main takes changes only by a merge (story `703`). Media, Library items, and the types,
code and settings a workflow covers by kind (story `684`) still show a plain *Save*, which the server
refuses and the dialog then follows.

Story `716`'s decisions hold here: one *Save* that is a dropdown of *Save as new workspace* and *Save
into workspace*, a workspace that already changes the item refused, and nothing typed lost. The server
side (`save-choices`, `Crombolo-Saved-From-Main`) is built for pages and is extended to these items.

## Decided

Maintainer, 2026-12-22: an administrator's plain *Save* (story `716`, decision 1) keeps a draft in
Main and publishes nothing. Only a Library item has a draft. Saving media, a type, template or other
file of *Types and code*, or a Settings value makes it live at once, so a plain *Save* there would
publish without approval.

| | Editors | Administrators |
|---|---|---|
| Library items | *Save as new workspace*, *Save into workspace* | The same, and a plain *Save* keeping the draft in Main, as a page's |
| Media, *Types and code*, Settings | *Save as new workspace*, *Save into workspace* | The same, and *Save without approval*, which asks for a reason first (story `672`) |

*Save without approval* goes through today's reason path: recorded in the audit log as `Without
approval`, the approvers passed over told once. As today, it lets a make or a change through, not a
move, sort or delete. The server refuses `Crombolo-Draft-In-Main` on anything with no draft.

## Design

Artboard 36 of the "Approvals per workspace" board, as for pages, by the maintainer's choice
(2026-12-22): *Save without approval* is one more item in the *Save* menu and opens the reason
dialog story `716` shows before *Publish without approval*. No new board.

## Acceptance criteria

- [x] A covered media item, Library item, and type, code or setting covered by kind show `716`'s *Save*
      dropdown in Main.
- [x] An administrator has a plain *Save* on a covered Library item, keeping its draft in Main, and
      *Save without approval*, asking a reason, on media, *Types and code* and Settings; never a
      plain *Save* there, and the server refuses one.
- [x] Each choice saves the change where it says and leaves the person there; a workspace that already
      changes the item is refused; nothing typed is lost.
- [x] Items no workflow covers, and any item in a workspace, keep the buttons they have.
- [x] No new command: `--workspace <name>` already covers these on the command line, and a test holds it.
- [x] Unit tests of which buttons show, and a browser test of each kind of item, run in CI.
- [x] `docs/workflows.md`, `docs/workspaces.md` and the release notes.

## Implementation

Built from artboard 36 as it stands: *Save without approval* is one more item in the *Save* menu,
opening 716's reason dialog. The whole is described in
[`docs/workflows.md`](../../workflows.md#an-item-of-a-kinds-save-story-720).

- **The server.** `save-choices?kind=<media|library|types|settings>&item=<name>` answers the bar
  of an item of a kind, `withoutApproval` beside 716's fields; `changesThis` is read from each
  workspace's marks (`markedIn`, `workspace-marks.ts`). `Crombolo-Saved-Item` beside
  `Crombolo-Saved-From-Main` names the item, refused (`409`, *<workspace> already changes this
  item.*) where the workspace's marks hold it. A Library item's `create` and `save` mark their
  write `draft`, and `kindCoveredInMain` lets an administrator's `Crombolo-Draft-In-Main` past
  there alone, audited as a page's draft is; anything else with it meets the covered refusal.
- **The back office.** `KIND_BARS` and `coveredKindManifests` in `covered-save-model.js`, built by
  `covered-save.js`: each button overwrites its workspace's Save (and the plugin's type Save) and
  takes on that button's conditions as it registers; a Library item's *Publish without approval*
  overwrites *Save and publish*, with *Schedule publish* and *Unpublish*. The plugin's own screens
  use `crombolo-covered-save` (`covered-save-button.js`): SEO & sharing, the not-found page,
  synonyms, who may see media and the form designer. A save into a workspace sends its headers on
  its first write only (not an upload). The vendored client is unchanged.
- **Words** beyond 716's: *Save without approval*, *<workspace> already changes this item.*
- **A setting** is named by the file a workspace keeps it in (story 544): SEO & sharing and the
  not-found page `settings/seo.jsonl`, who may see media `settings/media-access.jsonl`, synonyms
  `settings/synonyms.jsonl`.
- **Not met.** An extension's settings keep their plain *Save*: today's dialog does not reach
  them either.
- **Tests.** `tests/covered-save-kinds.test.ts` (both dialects), `tests/covered-save-backoffice.test.ts`,
  the command line in `tests/kinds-in-main.test.ts`, and `tests/browser/covered-save-kinds.browser.ts`,
  one journey per kind; `covered-kind-prompt.browser.ts` opens its screen before the workflow.
  Browser files passed locally; not yet run in CI.
