# 1004 — A folder of types may have any name

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who sorts types into folders, I want to call a folder what I like, so that a space in its name doesn’t stop anybody publishing or take pages down.

## Context

Reported by people who host Crombolo, 2026-12-28, on 0.116.0 with SQLite, schema files, `mainWorkspaceOnly: true` and file watching off, reproduced by them on a new site. First put down to renaming the folder; it is the name.
The causes were then found by reading. Not yet reproduced here.

**Member types.** A member type is in a folder with a space or an accent in its name (*La lb*, *Pæ*). A workspace that makes any page type is published: `GET /member-type/{id}` straight after answers 404, and about 200 ms later 200, at every such publish. With a member of that type the publish is refused with 409,
*member type "md" was removed from schema/ but 1 member(s) of it exist; restore the file, or retire it deliberately with --force-retire-types*. From then on nobody can publish a change to any type.

- `SEGMENT` in `packages/server/src/schema-transfer.ts` takes a-z, digits, dots, dashes and underscores alone. `schemaFilesIn` passes over every other file unsaid, so the publish takes the type for deleted.
- The same list of files is read by `crombolo types check`, `types export`, sending and fetching a site’s schema, and the check for sensitive fields in files, which pass over those types too.

**Templates.** A page type is in *Rb rc*, *Ræ* or *Rf.g*, and the workspace was opened after it was put there. `POST /template` with the type’s alias, then publish: the file lands beside the type, the type’s `defaultTemplate` stays `null`, and its pages answer 404.

- `FOLDER` in `packages/render/src/templates.ts` is the same rule without the dot.

The back office takes any name for a folder. *Ka*, *Kb* and *Na-nb* are fine.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Types of every kind, data types, forms, workflows and templates work in folders named with spaces, accents, other scripts, dots and marks: made, moved, renamed, published, undone, exported, sent to another site, and served to visitors.
- [x] What a folder may be called is one rule, asked where it is named. A name that can’t be a folder is refused there, with why. The rule still keeps every path in its place (`654`).
- [x] A file that is passed over is said, by the check and in the log. A publish never retires a type whose file is there.
- [x] A site already in this state publishes, and shows its pages, after the upgrade with nothing to do by hand.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first** by `tests/folder-names.test.ts`. A member type in *La lb* or *Pæ*, with a member: the publish answered 409, *member type "customer" was removed from schema/ but 1 member(s) of it exist*; without one, the type was 404 straight after.
  A page type in *Rb rc*, *Ræ* or *Rf.g*: the template landed and `defaultTemplate` stayed `null`. The tree refused dots and marks, the Management API took anything, even `..`, and a new type asked for in a folder that couldn't be was put at the top, unsaid.
- **One rule** in `packages/core/src/folder-names.ts`. `folderNameProblem` and `sameFolderName` are asked where a folder is named: `nameFolder` (`definition-folders.ts`) for the tree, forms, workflows and a new type's place, and `createFolderPort` for the Management API.
  `isPathPart` is what readers ask of what is there: wider, and still one place inside its folder (`654`). `definitionPath` leaves out a part that isn't.
- **Readers changed:** `schemaPathOf`, `templatesIn`, a component's alias and a deferred part's path, and the address of an island, which is now encoded. Imports whose path has an apostrophe in it are followed and written in the other quotes.
- **Passed over** (`folderNameFindings`): a path with `\`, which `654` never keeps, and a template under a `?`, which Bun doesn't load from. Said by `crombolo types check` and in the log at each sync. A publish that changes types is refused, naming the file, while a definition is under a `\`; a template under a `?` stops none. Either folder can be renamed in the tree.
- **Case and accents.** A name is kept in Unicode's composed form. Two folders side by side apart by case or form alone are refused, and named by the check where they are there already. A folder's case can be changed, on macOS too.
- **A template moved in the tree** is looked for where it is now at once, also with file watching off.
- **Recovery.** Nothing is stored that has to be put right: the files are read as they are when the site starts.
- **Not changed:** folders of actions, routes and middleware, which are part of an address; the `crombolo upgrade` steps for sites from older releases, which don't follow an import with an apostrophe in its path.
- **No new command, no migration.** `docs/schema-as-code.md`, "What a folder may be called".
