# 679 — Main's changes are brought into an item a workspace changed

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 677, 678

## Story

As an editor, I want to see when Main has changed an item my workspace also changed, and bring
Main's changes into my copy of just that item, so that I'm working on the latest and don't meet
every difference at once at the merge.

## Context

*Update from Main* (`POST /{key}/update`, `crombolo workspace sync`) brings in everything Main
changed, at once, and only for files: each is merged three ways, and where both sides changed the
same lines the workspace keeps its own and the file is a conflict to answer. A page changed in
both places is only met at the merge, field by field (story `439`), where
`rebaseWorkspacePage` begins it again from Main's latest with each answer. Nothing marks an item
Main changed after the workspace did; `crombolo workspace status` says it in aggregate.

Only items the workspace itself changed are in scope: an item it did not change already reads
Main's.

## Decisions

Taken 2026-12-19, planning this story.

- **A clash is asked there and then, in a view.** *Update from Main* on one item brings in what
  only Main changed, then, if both changed a field or block of lines, opens a view in place of the
  item's screen (not a dialog): "Update <item> from Main", *‹ Back*, a *Side by side* /
  *Combined* toggle for the whole view, and a card per clash showing *Mine* and *Main's* with what
  differs highlighted, chosen with *Keep mine* or *Keep Main's*; then *Update* or *Cancel*. A
  file's clash is headed by its lines ("Lines 3 to 4", "Line 9") and has a third choice, *Edit*:
  that block as text to change by hand, starting from mine. Nothing is left to settle later.
- **The Changes panel becomes a list and a view,** built here: the workspace's changes listed on
  the left (name, where, *Changed*, *Made here* or *Removed*, and *Changed in Main*), the selected
  one on the right with its actions (*Update from Main* when Main changed it, *Copy to
  workspace…*, *Undo change*) and what it changed, Main's and mine, side by side or combined, with
  the same toggle. It replaces the row-per-change panel of `677` and `678`; "Changes" heads it in
  the workspace bar.
- **The mark shows in the Changes list and on the item's screen,** not in the trees. On the screen
  it is a short line at the top, with the action; the action is in its Actions menu too.
- **The words:** "Changed in Main" for the mark and "Update from Main" for the action, the name the
  whole-workspace action already has.
- **A read-only workspace** (sent for approval, or staged) still shows the mark, with the action
  shown but disabled. The command line refuses, saying why.

Approved 2026-12-19, after building:

- **Read only in the Actions menu:** the entry is hidden, since Umbraco's menu entries can't be
  shown disabled; the line on the item's screen shows its button disabled, as decided.
- **All or nothing:** the view asks first, and one Update brings in Main's other changes and the
  answers together, so Cancel leaves the item as it was and the command line refuses before
  anything moves.
- **The words used beyond those above:** "Main and this workspace both changed <item>. Choose which
  to keep for each.", "<item> is up to date with Main.", "<item> can't be updated from Main: …",
  "<field>, as you want it", the field names "Name", "Template", "Who may see it", "Name
  (<language>)"; refusals 'Keep "mine" or "main".' and "Name the page or the file."; on the
  command line "both changed  <field>", `brought Main's changes into "<name>"`, "Changed in Main
  <name>", "Main and this workspace both changed <name>: <fields>." with the hint "--keep mine or
  --keep main says whose to keep"; in the history `Updated "<name>" from Main`.
- **The line's place** is a seam in the fork (`crombolo-screen-banner`), not a reach into
  Umbraco's screen (story `235`); `668`'s read-only banner uses the same place.

## Acceptance criteria

- [x] An item the workspace changed is marked "Changed in Main", in the Changes panel and on its
      screen, while Main's copy has changed since the workspace's began; an item it did not change
      is never marked.
- [x] The action brings Main's changes into the workspace's copy of that item only: a file merged
      three ways as *Update from Main* merges it, a page field by field; nothing else in the
      workspace moves.
- [x] Where both changed the same lines or field, the update view asks each with *Keep mine* or
      *Keep Main's* (and *Edit* for a file), side by side or combined; the mark goes once the item is
      up to date.
- [x] The Changes panel is a list on the left and the selected change on the right, with its
      actions and what it changed, side by side or combined; `677`'s and `678`'s tests move to it.
- [x] In a read-only workspace the mark shows and the action is disabled.
- [x] Refused, naming why: not a member, may not change the item, the workspace read only, code
      files where code is locked.
- [x] Recorded in the workspace's audit history.
- [x] `crombolo workspace update <workspace> <page or path>` with `--json`, the same through the
      remote protocol, and `workspace status` naming each item Main changed; the MCP tools class
      the verb.
- [x] Tests on both databases: a page, a type, a template, a file; a clash; an unchanged item not
      marked; each refusal; the command in text and JSON. A browser test of the mark and the
      action.
- [x] As the approved board has it: approvals board artboards 12, 15, 16 and 17, approved
      2026-12-19, with the words listed above and *Edit*.
- [x] `docs/workspaces.md`, the CLI reference and the release notes.

## Implementation notes

- **Knowing Main moved:** a page by `WorkspaceRepository.pagesBehindMain` (Main has a version newer
  than the workspace's `base_event_id`, made pages never); a file by `WorkspaceSchema.behindMain`
  (Main's text now is not its base; `site/` files never). `GET /{key}/changes` and `/files`
  answer `changedInMain`; `GET /{key}/marks` answers `main` and `readOnly`.
- **What differs and what clashes:** `GET /{key}/changes/diff?page=|path=`, built by
  `packages/server/src/workspace-update.ts` (pure): a page's fields (`threeWay`, labelled by the
  type's property names), a file's blocks (`diffIndices` for the cards, `diff3Merge` for the
  clashes, "Line 9" / "Lines 3 to 4" in the workspace's copy).
- **Bringing it in:** `POST /{key}/changes/update` `{ page | path, answers?, keep? }`
  (`updateChange` in `workspaces.ts`). A page through `rebaseWorkspacePage` with the answers; a
  file through `WorkspaceSchema.updateFile`, which merges as *Update from Main* does (`mergeOf`,
  `'update'`) and otherwise assembles the answered blocks, then rebases the file on Main's text
  and builds its rows. A file the merge refuses but whose lines merge, or one a side removed, is
  asked as one block. Audited `Update`.
- **All or nothing, unlike the plan:** the plan had the update take what only Main changed and
  then ask; here the view asks first and one request does both, so *Cancel* leaves the item as it
  was, and the command line refuses before anything moves.
- **Back office:** `workspace-changes.js` (the panel, a dialog headed "<workspace> · Changes"),
  `workspace-update.js` (the cards, the update view, `beginUpdate`), `workspace-update-line.js`
  (the line on an item's screen, drawn by `crombolo-screen-banner` (`screen-banner.js`), the
  place the fork gives the top of every item's screen; while the update view is open the banner
  has `fills` and the fork hides the rest of the screen), `workspace-update-condition.js` and
  `workspace-update-action.js` (the Actions entry). Pure helpers in `workspace-client.js`.
- **Read only:** the line's button is disabled; the Actions entry is left out, as an entity
  action cannot be shown disabled.
- **Command line:** `crombolo workspace update` (`--keep mine|main`), `workspace status`'s
  `changedInMain`; `workspace update` is in `DESTRUCTIVE_COMMANDS`.
- **Tests:** `tests/workspace-update.test.ts` (both databases), `tests/workspace-update-cli.test.ts`,
  the helpers in `tests/workspace-backoffice.test.ts`, `tests/mcp-tools.test.ts`,
  `tests/browser/workspace-update.browser.ts`; 677's and 678's browser tests moved to the new
  panel.
