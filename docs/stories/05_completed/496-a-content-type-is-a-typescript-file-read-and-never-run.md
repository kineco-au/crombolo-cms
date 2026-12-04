# 496 — A content type is a TypeScript file, read and never run

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** —

## Story

As someone building a site, I want each content type written as a TypeScript file, so that
a wrong reference is an error in my editor and my comments stay where I put them.

## Context

Types are TOML today. References between them are strings, found wrong only at validation,
and no writer keeps comments. The design, its alternatives and its costs are in
`docs/proposals/types-and-templates.md`.

This is the first story of the epic: the format and the reader. Everything else builds on
it.

## What to build

- **One type per file, in a restricted form:** imports, and one exported call whose
  argument is literals, arrays, object literals and imported names of other definitions.
  No functions, computed values, spreads or conditionals. The vocabulary is today's, in
  camelCase.
- **A helper per kind:** `pageType`, `blockType` and `composition`, returning one common
  type that differs by its kind, each taking only what its kind may say. `mediaType`,
  `memberType` and `dataType` beside them. The sketch is in the proposal, "One type
  underneath, a helper for each kind"; it was not compiled.
- **Beside the templates, by kind** (decided 2026-12-04): `components/pages/`,
  `components/blocks/`, `components/compositions/`. `schema/content-types/` goes;
  `schema/` keeps `media-types/`, `data-types/` and the rest. `is-element` goes: the
  folder says it.
- **In those three folders a `.ts` file is a definition** and a `.tsx` file a template. A
  `.ts` there that is not a definition is refused; helpers live in `components/shared/`.
- **Sub-folders are real** (decided 2026-12-04): `components/pages/blog/blogPost.ts`. A type's
  `folder` setting goes; where the file sits is its folder.
- **A file is named for its alias,** and the exported name is the alias. An alias is
  unique across all three kinds, wherever the file sits.
- **A reference is an import:** data type, composition, allowed child, block element,
  checked by kind. Allowed children are written as a getter (decided when built, below).
- **Read, never run.** The CMS reads the file's syntax and never imports it, so a type
  arriving from elsewhere stays data.
- **Outside the form is refused,** naming the file, the line and what is allowed, by
  `types check --static` and at boot. So is a helper that disagrees with its folder.
- **The same model underneath:** the reader gives the `SchemaSet` the TOML reader gives,
  so sync, validation, hashing, versions and keys are unchanged. Comments and layout do
  not change the hash.

## Decided when planned (2026-12-04)

- **A parser of our own reads the files.** It reads exactly the restricted form and
  nothing else, so what it cannot read is refused and the parser is the guard. No new
  dependency. It keeps positions and comments, which 497's writer needs. The form holds no
  type syntax, so it is a parser of a small part of JavaScript. Not chosen: a JavaScript
  parser library with a separate check on top, and TypeScript's own parser, which on
  TypeScript 7 is only under `unstable` entry points and would make TypeScript a run-time
  dependency (story 373).
- **Tabs hold their properties,** as the TOML does today.
- **`notes` stays a field:** the model underneath does not change.

- **A type with no template file has no page,** and its definition says nothing about it.
  Not chosen: `template: false`, which would have told a mistake from an intention at the
  cost of a line in every settings type.

## The design

- **Where:** `packages/schema`, beside the TOML reader (`load.ts`, `parse.ts`), which
  stays until 509. `loadSchemaDirectory` gives one `LoadedSchema` from both: TOML under
  `schema/content-types/`, TypeScript under `components/pages/`, `blocks/` and
  `compositions/`. One alias in both is refused.
- **The parser** reads a file into imports and one exported call, each value with its
  place in the text, and each comment with the node it sits on. It knows: `import` and
  `import type` of named bindings from a relative path or the package; `export const
  <name> = <helper>({...})`; object and array literals; strings in single and double
  quotes, and template strings with no `${}`; numbers; `true`, `false`, `null`; a bare
  name that an import brought in; trailing commas; line and block comments. Anything else
  stops it with the line, the column and what may stand there.
- **From that to the model:** camelCase keys become the TOML's names; an imported name
  becomes the alias of what it names, found by following the import to its file, which
  must be a definition of the kind the place asks for; the kind comes from the helper and
  must agree with the folder; the alias is the exported name and must be the file's name.
- **The helpers** are `@crombolo/crombolo/schema`: typed functions that return their
  argument. They exist for the compiler and are never called by the CMS.
- **The hash** is taken from the model, not the text, as it is for TOML, so a comment or
  a reordering inside a file changes nothing.
- **Workspaces and changes** still carry TOML until 505; this story reads from disk only.

## Plan

1. The parser, with its refusals, tested on text alone.
2. Parse tree to `SchemaContentType`, `SchemaDataType` and the media and member types,
   with references resolved by import.
3. `loadSchemaDirectory` reads both formats; the folder and helper agree; an alias is
   unique.
4. The helpers and their types in the public package; type tests for what must not
   compile.
5. `types check --static` and boot report the refusals.
6. A fixture site with the demo's types in both formats, and the test that their hashes
   are equal.
7. `docs/schema-as-code.md`.

## To confirm when built

- That a property's alias cannot be a whole number, since an object's keys that are would
  be read in number order, not written order.
- That the helpers' types carry a composition's properties through; the proposal's sketch
  was not compiled.
- What `schema/content-types.d.ts` and `generate` do with a type that is TypeScript,
  until 499 retires them.

## Not in this story

- Writing the files (497), templates (498, 499), the back office (500, 501).
- Languages, groups, forms, workflows and content files (502, 503, 504).
- Removing the TOML reader. On the branch both readers exist until 509; see the epic's
  note in `docs/stories/README.md`.

## Acceptance criteria

- [x] A site whose types are TypeScript files in the new folders boots, and its schema
      hash equals that of the same types in TOML.
- [x] A file outside the form is refused at boot and by `types check --static`, with its
      file, its line and what is allowed.
- [x] `pageType` under `components/blocks/` is refused, named.
- [x] A helper `.ts` file under `components/pages/` is refused, named; the same file under
      `components/shared/` is not read as a definition.
- [x] Two types with one alias in different folders are refused together.
- [x] `allowAtRoot` on a block type, and a page type in `compositions`, do not compile.
- [x] A composition's properties are typed on a type that takes it.
- [x] A type file that would run code when imported is read without running it.
- [x] A comment or a reordering in a file leaves the hash as it was.
- [x] `docs/schema-as-code.md` describes the format.

## Decided when built (2026-12-04)

- **`allowChildren` is a getter, always:** `get allowChildren() { return [contentPage] }`.
  A page type that allows itself, or two that allow each other, do not compile as a plain
  list: TypeScript refuses a definition that names itself in its own call, and nearly every
  site has a `contentPage` that allows `contentPage`. A getter, with the helper typed
  loosely in that one place, compiles, as zod 4 does for a schema that holds itself. The
  compiler still refuses a name that does not exist; that each is a page type is the
  check's. Not chosen: names as strings, one file for the site's tree, and returning zod
  objects, which have the same limit and would need the file run.

## What was built (2026-12-04)

- **The parser** (`packages/schema/src/definition-parse.ts`): imports and one exported
  call, values with their places, comments on the entry or item they sit on. Anything
  else stops it with the line, the column and what may stand there.
- **Definition to model** (`definition.ts`): the file's object becomes the tables the TOML
  gives, and the TOML's own builder makes the model from them (`contentTypeFromTable`,
  `dataTypeFromTable` in `parse.ts`), so the two cannot drift. A reference is followed to
  its file and held to its kind. A problem the builder finds is said at the file's line,
  under the name the file uses (`tabs[0].properties.title.name`).
- **The loader** reads both: `components/pages/`, `blocks/`, `compositions/` at any depth,
  and `schema/data-types/`, `media-types/`, `member-types/`. The helper agrees with the
  folder, the file is named for its export, an alias is one type's across both formats.
- **The helpers** are `@crombolo/crombolo/schema` (`packages/crombolo/src/schema.ts`), with
  what ships by alias: the built-in data types, `seoFields`, `cacheFields`, the menu and
  file types, and the system media types.
- **A line number** in a boot error and in `SchemaError`, where a problem has one.
- **Tests:** `tests/definitions.test.ts` (the two formats give one model and one hash;
  comments and order; never run; the refusals), `tests/definitions-types.test.ts` (what
  does not compile; a type that allows itself), and a boot and a command-line test.
- **Docs:** `docs/schema-as-code.md`, "Definitions in TypeScript"; `docs/api.md`.

## Not as planned

- **Nothing writes over a definition until 497.** The back office and the `types` commands
  refuse to change one and name its file, a rewrite of every file leaves them out, and a
  key the sync assigns is not written into one. Without this a save wrote TOML over the
  `.ts` file, or a second file of the same alias.
- **`template: false` is gone,** as decided when planned; nothing was built for it.
- **A TypeScript page type has no template until 498:** `components` is not a key here.
- **The components folder** is passed to the loader by boot, status and the `types`
  commands. The other callers take `components` beside `schema/`, which is wrong only
  for a site with `CROMBOLO_COMPONENTS_DIR` set elsewhere. For 505.
- **A data type deleted in the back office** comes back at the next boot while its `.ts`
  file is there: the delete has no way to refuse. For 497.
- **Postgres was not run:** nothing in the data layer changed.

## Confirmed when built

- **A property's alias that is a whole number** is no trouble for the reader, which keeps
  the order written; the model's own rule on aliases still applies.
- **The helpers' types carry a composition's properties through**
  (`tests/definitions-types.test.ts`).
- **`generate` and `content-types.d.ts`** work from the model, so a TypeScript type is in
  them as a TOML one is.
- **For 499:** a block type and a block list's data type may name each other today only
  because `dataType` gives a fixed type. Typing a data type by its value may bring the
  circle back there.
