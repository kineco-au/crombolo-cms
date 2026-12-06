# 521 — A site converted to the new layout

**Epic:** U — The Components tab · **Priority:** must · **Size:** L
**Depends on:** 520, 527

## Story

As someone upgrading a site, I want one command to move my types into the new layout, so
that I do not move files and rewrite imports by hand.

## Context

`520` reads content types from one folder tree, and `527` reads the other definitions from
`components/`. A site from before them keeps content types under `components/pages/`,
`blocks/` and `compositions/`, and the rest under `schema/`. Decided planning `520`: a hard
cut-over, so nothing reads the old layout once they ship. 0.93 converted definitions the same
way (story `507`): a command, and a refusal at start that names what is still in the old
format.

## Decided when planning (2026-12-06)

- **`crombolo upgrade definitions` does it,** extended from `507`: it takes any older site,
  TOML (0.92) or TypeScript in the 0.93 layout, to this layout. One command for the start
  refusal and the upgrade notes to name.
- **Open workspaces are converted with the site.** Each workspace's copied files are given
  their new keys, their imports rewritten, and their merge bases rewritten the same way, so
  a merge after the conversion finds only the workspace's own changes.
- **A bundle, change or extension made before 0.94 is refused,** naming the old paths,
  until it is made again with 0.94. Nothing converts one as it installs: published
  extensions need a new version.

## What to build

- **The command** moves each content type and its template from `components/pages/`,
  `blocks/` and `compositions/` into `components/content-types/`, and each data, media and
  member type, form and workflow from `schema/` into `components/`, keeping their
  sub-folders and naming each as `527` does (`.type.ts`, `.form.ts`). A data, media or
  member type's `folder:` line becomes the folder its file is put in. It rewrites the
  imports that name them as a move in the back office does (`file-moves.ts`): content files,
  templates, shared code and definitions. It says what it would do before doing it
  (`--dry-run`), and does nothing to a site already converted.
- **Workspaces:** the same moves and rewrites applied to every open workspace's
  `workspace_file` rows and their texts, base and current, in one transaction with the
  rest, or not at all.
- **Two folders of the same name** under different kinds become one.
- **Two files that would land on the same path** stop the conversion, naming both, and
  nothing is moved.
- **A site still in the old layout is refused when it starts,** naming the folders and the
  command, as `OLD_FORMAT_MESSAGE` does for TOML.
- **A bundle, a change or an extension in the old layout is refused,** naming the files,
  in the reader (`transfer/load.ts`) and at `extension check`.
- **The upgrade notes** say to convert before starting, and that extensions need a
  version made with 0.94.

## Acceptance criteria

- [x] A site with types of all three kinds, data, media and member types, forms and
      workflows, in folders, converts, starts, and passes `types check`.
- [x] Imports between templates, definitions, content files and shared code are right
      afterwards.
- [x] Running it twice changes nothing the second time.
- [x] A clash of paths is refused with both files named, and nothing is moved.
- [x] A workspace open across the conversion merges afterwards with only its own changes.
- [x] A site not converted is refused at start with the command to run.
- [x] A bundle and an extension in the old layout are refused, naming the files.

## Implementation

- **The rule** is `OLD_LAYOUT_FOLDERS` in `@crombolo/core` (`old-layout.ts`): each old folder
  and the one it moves to, with `oldLayoutFolder(path)` and the two messages, so the loader,
  the bundle reader, a change and an extension package read it alike.
- **At start** `loadSchemaDirectory` adds one problem per old folder still holding a file
  (`oldLayoutFolders`), naming the command, so the boot is refused as for TOML.
- **The command** is `crombolo upgrade definitions`: a site with nothing left in TOML is
  given `planLayout` (`packages/cli/src/support/upgrade-layout.ts`). `movedKey` says where a
  file goes (a form `.form.ts`, a type's `folder:` line its folder); every source file's
  relative imports follow through the back office's `followMoves`, now exported. A clash of
  two files, or with one already there, refuses before anything moves.
- **Workspaces:** `moveWorkspaceFiles` rewrites every `workspace_file` row's path and the
  imports in its base and current text, files only a workspace has included, then
  collects unused texts. The files move inside that transaction; a database that is there
  and will not open refuses (`withLayoutDb`). The site's own list (`site_file`) is left to
  the start-up reconcile, which records the move as a change made outside the back office.
- **Arrivals:** the bundle reader (`transfer/load.ts`), `changeFileProblem` and
  `extensionPackageProblems` refuse the old layout, naming the paths.
- **Tests:** `tests/upgrade-layout.test.ts`, on SQLite and Postgres.
