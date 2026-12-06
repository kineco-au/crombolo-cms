# 509 — No TOML left, and a page's stored template dropped

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** 496, 497, 498, 499, 500, 501, 502, 503, 504, 505, 507, 508

## Story

As a maintainer, I want the old format and the stored template gone, so that there is one
way a site is written and nothing reads a setting that means nothing.

## Context

The last story of the epic, and the one after which its branch is merged. Until here the
branch reads both formats so its own sites keep working; no release is cut from it before.

## What to build

- **Nothing in the CMS mentions TOML** (confirmed 2026-12-05): no reader, writer,
  dependency, file name, comment, message, test or doc says it, in the packages, the
  back office, `tests/`, `scripts/` or the docs at the root of `docs/`. Two exceptions
  only: `bunfig.toml`, Bun's own file, and the TOML reader inside
  `crombolo upgrade definitions` (507), the one way a site converts before it upgrades
  (kept there rather than in a package of its own, decided 2026-12-05). The records of
  what was, the release notes, `docs/stories/`, `docs/proposals/` and `docs/scans/`,
  are left as written.
- **Found 2026-12-05, beyond the readers:** the TOML library in `packages/cli` and
  `packages/schema`'s dependencies (the converter's only); `remotes.toml`, which the
  command line still warns of and `crombolo profile import` copies; the site files'
  `.toml` extension (`site-files.ts`) and the schema upload's `.zip,.toml`; Source's
  `toml` language (`type-tabs.js`); `ship.toml` in `crombolo audit stream`'s example;
  and about twenty files whose comments name a `.toml` file.
- **The public package's TOML writers go** (decided planning 508, 2026-12-05):
  `writeContentType`, `writeDataType`, `writeMediaType`, `writeMemberType`,
  `writeLanguages`, `writeSchemaVersion`, `fileNameFor` and `writeDomainsFile` leave
  `@crombolo/crombolo/transfer`, an exception to the deprecation promise recorded in
  `docs/api.md`; `siteFiles` replaces them.
- **A site, bundle or change still holding TOML is refused,** naming the files and the
  last release that converts them.
- **A check keeps TOML out** of the repository.
- **A migration drops a page's stored template,** and whatever holds a type's list of
  templates and its default. It names the release it ships in.
- **No type is called as a content file's helper** (decided 2026-12-05, found by 507):
  `page`, `element`, `media`, `folder`, `dictionary` and `html` are refused as a type's
  alias, since a content file importing such a type would clash with the helper and the
  form allows no `as`. 507's converter already refuses a site with one; here every site
  is held to it, and the fixtures using `page` (about 137 files) are renamed as they are
  converted.
- **Every doc and README is swept** (asked 2026-12-05): the root docs, every README, the
  template READMEs and the product site's guides under `sites/crombolo/docs/` say
  nothing of TOML files, checked with a search of the repository before the release.
  Completed and abandoned stories, past release notes, proposals and scans are left.
- **The docs describe one format:** `schema-as-code.md`, `writing-components.md`,
  `rendering.md`, `adding-a-page.md`, the README.
- **The release notes** carry the upgrade steps: convert, then upgrade. They also say
  what changed in who may do what: a type is edited with the Code grant, carried with
  "Install code", and locked where the code is locked.

## Decided (2026-12-05)

- **The columns go in this release:** a page's `document_version.template_id` and the
  `content_type_template` table are dropped, with the code that still copies them. Going
  back to 0.92 means restoring the backup and the TOML files, which 0.92 needs anyway.
- **The dictionary's readable file is TypeScript:** `crombolo dictionary export` and
  `import` take the `dictionary({ … })` form `content/dictionary.ts` uses, beside `.udt`.
- **The size is L,** one story, the fixtures converted with it.

## Plan

1. **The schema package reads no TOML:** a file's text becomes tables only through the
   TypeScript reader; the builders from tables to the model stay, named for what they
   are. The TOML writers (`write.ts`) and their exports leave `@crombolo/crombolo/transfer`.
2. **The converter keeps the TOML reader** (`upgrade-definitions.ts`): it parses the TOML
   itself and hands the package's builders the tables.
3. **A TOML file is refused:** loading a schema, starting a site, building or installing a
   bundle, and applying a change name every `.toml` file found and say to run
   `crombolo upgrade definitions` from 0.93.
4. **The server and the command line:** content, the dictionary, webhooks, domains, the
   schema's export and upload, workspaces, changes and bundles read and write TypeScript
   only; `remotes.toml` and `profile import`'s copy of it go; Source loses `toml`.
5. **The migration** drops the template columns; every test rewind undoes it.
6. **No type is called as a content helper**, every site held to it.
7. **The tests and scripts** are converted, and the ones that only tested TOML go.
8. **A test keeps TOML out**, with the exceptions above.
9. **Docs and READMEs swept;** release notes with the upgrade steps and who may do what.

## Decided while building (2026-12-05)

- **The profiles file keeps its form,** `[name]` sections of `key = "value"`, read by a
  parser of the command line's own (`profiles-file.ts`) rather than a TOML library.
- **A Library form element's file imports its form,** `element(contactUs, { … })`; the
  type made from a form is called `<form>Element` (was `<form>Form`), renamed by the
  form-type sync at the next start, since it is matched by key.

## Implementation

- **The one reader of the old files** is `packages/cli/src/support/legacy-definitions.ts`,
  used only by `upgrade-definitions.ts`; it parses with Bun's own TOML parser and hands
  the package's `*FromTable` builders the tables. Nothing else imports it.
- **Refused:** `OLD_FORMAT_EXTENSION` and `OLD_FORMAT_MESSAGE` in
  `packages/schema/src/load.ts`; the seed reader's finding is `old-format`, and a
  non-`.ts` file under `content/` is `not-content-file`.
- **Removed:** `types rewrite`, `profile import`, the `remotes.toml` warning,
  `dictionary-toml.ts`, `form-word-upgrade.ts`, `seed/lines.ts`, the TOML writers and
  the webhook and domains TOML parsers; `crombolo dictionary export|import` take `.ts`
  or `.udt`.
- **The locator** (`locate.ts`) reads each definition's file as written and walks a
  problem's path through it (`tabs[0].properties.body.width`), so a file whose model
  cannot be built is still named, with its part and key.
- **Reserved aliases:** `CONTENT_HELPERS` in `validate.ts`, shared with the converter.
- **An extension** may list `components/(pages|blocks|compositions)/**.type.ts`, and
  `extension-root.ts` reads its types from them.
- **Migration 118, `DropPageTemplates`** (`page-templates-dropped.ts`, release 0.93.0):
  drops `document_version.template_id` and `content_type_template`, kind `expand` as
  076 was. The converter still reads a 0.92 database's template choices before it runs.
- **The canonical hash text** of a definition (`canonical.ts`) is unchanged, so a site's
  recorded hashes and schema versions carry over.

## Acceptance criteria

- [x] No TOML file is read by the server.
- [x] A test fails on any mention of TOML, case ignored, in the packages, `tests/`,
      `scripts/` or the docs at the root of `docs/`, or on a `.toml` file in the
      repository, outside the two exceptions and the records of what was.
- [x] A site holding TOML is refused at boot with the files and the release that converts
      them.
- [x] The migration runs on SQLite and Postgres, and every test rewind undoes it.
- [x] The full suite, the integration suite and the browser suite pass on the branch.
- [x] The release notes list the migration and the upgrade steps.
