# 678 — A change is copied from one workspace to another

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L
**Depends on:** 677

## Story

As an editor, I want to copy one changed page, file or item from one workspace into another, so
that work begun in the wrong workspace, or needed in two, isn't made again by hand.

## Context

Today a change moves between workspaces only by making it again. `crombolo workspace pull` brings
changes from another site, merged ones or a whole workspace, never one item and never between
two workspaces of the same site.

The pieces exist:
- a file change is one `workspace_file` row;
- a page change is the workspace's own version of the page, and since story `436` two
  workspaces may make the same new page and it merges once;
- change transfer (stories `403`, `434`, `606`) already finds what a change needs that the
  receiving side lacks, and names it.

## Decisions

Taken 2026-12-19, planning this story.

- **Copy or move, chosen each time.** A move also undoes the change in the first workspace
  (`677`) once it is in the second. The command line takes `--move`.
- **What it depends on comes along, after asking.** The ask names each item that comes too (a type,
  block or media item only the first workspace made). With a move, those are undone in the first
  workspace only where nothing else there still uses them.
- **A target that already changed the item:** the ask says so, and the target's change is replaced.
- **"Copy to workspace…"** beside *Undo change* in the Changes panel, an item's actions and its tree
  menu. It opens a dialog: pick the workspace, then *Copy* or *Move*. A board is approved before
  building. Approved 2026-12-19: artboard 14 of the approvals board, with the action beside
  *Undo change* on artboards 12 and 13.
- **Words, approved:** "Copy to workspace…", "Copy <item> to a workspace", "Workspace", "Copy",
  "Move", "Cancel", "<Copy or Move> <item> to <workspace>?", "<item> comes too.",
  "<workspace> already changed <item>. Its change will be replaced.", "<item> is in <workspace>.",
  "Back to changes".
- **The command line doesn't ask:** it refuses, listing what would come along or be replaced,
  unless given `--yes`.

## Acceptance criteria

- [x] A changed page, file or other item a workspace lists can be copied into another workspace of
      the same site, by someone who is a member of both and may change that item.
- [x] A page the first workspace made arrives under the same key, and merges once whichever
      workspace merges first.
- [x] What it depends on comes along, named in the ask; with a move, undone in the first workspace
      only where nothing else there uses it.
- [x] Refused, naming why: into a workspace that is read only (sent for approval, or staged), into
      Main, code files where code is locked, and where the person may not change the item.
- [x] The target already holding a change to the item is said in the ask, and replaced.
- [x] Recorded in both workspaces' history, naming the other.
- [x] `crombolo workspace copy <from> <to> <page or path>` with `--json`, `--move` and `--yes`,
      and the same through the remote protocol; the MCP tools class the verb.
- [x] Tests on both databases: a changed page, a new page, a type, a template, a file; each
      refusal; a dependency; the target already changed; the command. A browser test of the action.
- [x] `docs/workspaces.md`, the CLI reference and the release notes.

## Implementation notes

- **Server:** `POST /{key}/changes/copy` `{ to, page | path, move, check, confirm }` in
  `workspaces.ts` (`copyChange`), the copying itself in `workspace-copy.ts`, files written by
  `WorkspaceSchema.copyIn`. Main as either side is refused in its own route too.
- **Not change transfer.** The item is read from the first workspace and written into the
  second through `DocumentRepository.inWorkspace` and the workspace's file list, as the
  person's edits. Staging would carry a three-way base and mark the target staged, and both
  workspaces already share the site's rows, so finding what a change needs is a short walk
  of its type, the keys its values name, its parent and a file's relative imports.
- **Publishing:** a page arrives published only where the first workspace published it as it
  stands; one edited since its publish arrives as a draft. Schedules and a new order alone are
  not copied.
- **A move** reuses 677's `undoPage` and `undoFile`, after the copy has landed. Pages are written
  in one transaction under the tree's lock and files in one under the schema lock; if the
  pages fail, the files written for them are put back. The first workspace's undo runs after.
  A page made there with pages below it, and a type made there its pages use, are only copied.
- **Back office:** `workspace-copy.js` (the dialog, `ask()` for the ask), `workspace-copy-action.js`
  (`Crombolo.EntityAction.CopyChange`, on 677's condition), the Changes panel and
  `undoChoices` for the three tree menus.
- **Command line:** `crombolo workspace copy <from> <to> <page or path>` (`--move`, `--yes`,
  `-o json`); `confirmation_required` without `--yes` where something comes or is replaced.
  `DESTRUCTIVE_COMMANDS` in `@crombolo/mcp` marks it and `workspace undo` destructive.
- **Tests:** `tests/workspace-copy.test.ts`, `tests/workspace-copy-cli.test.ts`,
  `tests/workspace-backoffice.test.ts`, `tests/mcp-tools.test.ts`,
  `tests/browser/workspace-copy.browser.ts`.
