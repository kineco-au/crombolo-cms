# 504 — Content files in TypeScript, checked against their types

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** 496

## Story

As someone seeding a site with content, I want pages and Library items written as files
checked against their types, so that a wrong property is found before the import.

## Context

Content files are most of a site's TOML and the noisiest to write by hand. If the epic's
scope has to shrink, this is the story to leave out: the proposal says so.

## What to build

- **Pages, Library items, media sidecars, a Library folder's `.folder.toml` and the
  dictionary** in the restricted form, each typed by its content type:

  ```ts
  import { page } from '@crombolo/crombolo/content'
  import { homePage } from '../../components/pages/homePage.ts'

  export default page(homePage, {
    name: { 'en-US': 'Home', 'es-ES': 'Inicio' },
    values: { 'en-US': { title: 'Crombolo' } },
  })
  ```
- **Read, never run,** as types are.
- **Exports write this form.**

## Decided when planning (2026-12-05)

- **In the epic, in TypeScript.** Content files are most of the TOML a site has left, and
  the epic ends with none outside 507's converter. Not chosen: JSON (no editor check),
  or leaving content in TOML (a second exception for 509).
- **Checked by the CMS's reader, not the compiler.** `site build --check` and
  `site apply` check every file as today, with lines, and need no compiler at any size.
  The editor checks the file that is open. `types check --static` leaves `content/` out
  of what it compiles. Whether the compiler can check a site of thousands of pages, and
  how fast, is story `512`, measured once TypeScript 7.1 is stable (`373`). Not chosen:
  the compiler always, or the compiler on request.
- **Long text is a template literal,** `` html`<h2>…</h2>` `` for HTML taken as written
  (what `{ html = "…" }` says in TOML), and a plain backtick string for Markdown. The
  restricted parser already reads a template literal and refuses `${…}`. Not chosen: a
  file beside the page, or both.
- **A block imports its element type; a picker keeps its path.** `{ type: card, values:
  { … } }` types a block's values by the element's file, so a wrong property in a block
  fails in the editor as one on the page does. A page, media item, Library element or
  form is named as today (`'/home/about'`, `'/logos/mark.png'`, `forms/contact-sales`)
  and checked when the site is built, so a page file imports only types and a move
  rewrites no content. Not chosen: importing content files, or strings for all.
- **The sample sites stay TOML until 507,** whose converter moves them whole and is
  tested on them. 504 reads both forms; its tests use fixtures of their own.

## Plan

1. **The helpers,** in a new `@crombolo/crombolo/content` entry point: `page(type, {…})`,
   `element(type, {…})` for the Library, `media({…})` for a sidecar, `folder({…})` for a
   Library folder and `dictionary({…})`, each returning its argument, `const`, as
   `schema.ts`'s do. `html` is a tag returning its text marked as HTML.
2. **Values typed by the type.** A data type carries what a content file writes beside
   what a template reads (499's `ValueOfEditor`): `WrittenOfEditor` maps each editor to
   its shorthand in `bundles.md`, "Values" (a string for text, `string | Html` for rich
   text, a path for a picker, a list of paths where it takes several, `Block<…>` items
   typed by the element's written values for a block list, grid or single block,
   `boolean`, `number`, a list of strings for tags, ISO text for a date). A content type
   carries its properties' written values as a second phantom parameter, so
   `page(homePage, {…})` checks `values` against them, its compositions' included. An
   editor it does not know, or a data type given its value (`dataType<MyValue>`), takes
   `unknown`. Every property is optional, since a draft may leave any out. A culture is
   a key of its own, `values: { 'en-US': { … } }`, as `[values.fr-FR]` is.
3. **Read, never run.** A `content` reader in `@crombolo/schema` (the set-up reader's
   pattern: `readSetupDefinition` shaping the restricted form into the TOML parser's
   tables) turns each file into the `data` a TOML file gives `SeedItem` today, so
   `seed/compile.ts` and `seed/values.ts` are unchanged. The type import is resolved
   to its alias; a block's `type` import likewise. A finding's line comes from the
   parser's spans, so a `.ts` file needs no `seed/lines.ts`.
4. **Where the files are.** `seed/read.ts` takes `<segment>.ts` beside `<segment>.toml`
   (both refused), a sidecar `mark.png.ts`, a folder's `.folder.ts` and
   `content/dictionary.ts`, whose items are objects whose string values are
   translations and object values children, as the TOML's tables are. The default
   export is the item: a page's name is its file's, which need not be an export name.
5. **`content export` writes TypeScript** when the site's types are in TypeScript, as
   502's set-up does: long rich text as a template literal, blocks with their element
   type imported, everything else as `site apply` reads it back. TOML otherwise, until
   509.
6. **`site build --check`** reports a `.ts` file's findings with its line, as a `.toml`
   file's. `types check --static` leaves `content/` out of the files it compiles.
7. **Docs:** `docs/content-transfer.md` and `docs/bundles.md`, "Content files", describe
   both forms; the release note.

## Not in this story

- The compiler over all of a site's content, and its time: `512`.
- Converting the sample sites and `build:template`'s generated pages: `507`.
- Removing the TOML reader for content: `509`.

## Built (2026-12-05)

- **Reading:** `parseContentModule` in `definition-parse.ts` reads `export default
  helper([type,] { … })`, and `` html`…` `` in a content file alone. `readContentDefinition`
  (`content-definitions.ts`) turns it into the data its TOML gives, the type and a block's
  type resolved to their aliases (each type file parsed once, `ContentTypeCache`), with a
  locator from the parser's spans. `seed/read.ts` takes `.ts` beside `.toml` (both is
  `two-forms`), `mark.png.ts`, `.folder.ts` and `content/dictionary.ts`; a `SeedItem`
  carries `locate`, which `seed/compile.ts` uses for a finding's line.
- **The dictionary:** `readDictionaryFile` (`dictionary-file.ts`) picks the reader by
  extension, over `dictionaryEntries`, split from `readDictionaryToml`; `dictionary
  import` and a checkout's dictionary use it.
- **Typing:** `DataType<Value, Written>` and the content types' `Written` parameter, from
  `WrittenOfEditor` (`WrittenEditors`, blocks typed by their element) and `WrittenOf`;
  the built-ins name their editor. `@crombolo/crombolo/content` (`content.ts`): `page`,
  `element`, `media`, `folder`, `dictionary`, `html`, `ContentValues` (languages by
  `xx-YY` or an ISO 639-1 code the type has no property of, `alias@environment`).
- **Writing:** `printContentFile` (`content-write.ts`), with a verbatim `text` kind in the
  definition writer; `exportSeed` takes `typescript` places, which `content export` gives
  for a site whose types are in TypeScript. `followingContent`, called from
  `definitionEdits`, follows a moved or renamed type; `renamedContentProperty` serves the
  CLI's property rename.
- **The check:** `checkTypes` compiles through a config beside the site's that extends it
  and excludes `content/`, removed afterwards.
- **Measured** in the test container: 3,030 pages (30 sections of 100, two blocks each)
  read in 0.64 s and checked by `site build --check` in 0.60 s; as TOML, 0.52 s and 0.48 s.
- **Tests:** `tests/content-files-ts.test.ts`, `tests/content-file-types.test.ts`.

## Not as planned

- **`template` is not offered** in a page file: 498 stopped reading it.
- **The site's `tsconfig.json` is left alone:** `types check` leaves `content/` out with a
  temporary config beside it, so the editor still checks an open file with the site's
  settings.
- **A language named by its code alone** (`fr`) is typed from the ISO 639-1 list, less
  the type's own property names, as `compile.ts` reads it.
- **A media sidecar does not name a media type** when exported, as its TOML does not.
- **The dictionary is not exported,** as before: `content export` writes no dictionary.

## Acceptance criteria

- [x] A site's content as TypeScript imports to the same pages, Library items, media and
      dictionary as from TOML.
- [x] A page file with a property its type does not have does not compile.
- [x] A content file is read without being run.
- [x] An export of a site writes files that import back to the same content.
- [x] A site of several thousand pages is checked by `site build --check` in a time measured
      and written down (the compiler's time is `512`).
- [x] A block's values are checked in the editor against its element type's file.
- [x] `docs/content-transfer.md` and `docs/bundles.md` describe the files.
