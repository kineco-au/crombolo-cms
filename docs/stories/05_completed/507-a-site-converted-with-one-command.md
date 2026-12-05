# 507 — A site converted with one command

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** 496, 498, 499, 502, 503, 504, 505

## Story

As someone running a site on the old format, I want one command that converts it, so that
I can upgrade to the release that reads only the new one.

## Context

Decided 2026-12-04: a hard cut-over. No release reads both formats, so a site converts
before it upgrades. This command is the one place that still reads TOML. This repository
holds about 460 TOML files and some 200 test files that name TOML (counted 2026-11-21).

## What to build

- **`crombolo upgrade definitions`,** with `--dry-run`.
- **It reports before it changes anything:** every type that allows more than one
  template, and every page whose stored template is not its type's default.
- **Types move** in beside their templates under `components/`, by kind and named by
  alias, with a real folder for each `folder` setting; a template in such a folder moves
  with its type.
- **A template that drew several types** becomes one shared component and a short template
  per type.
- **Each template is typed from its type.** One that then fails the check is reported and
  left for a person.
- **Set-up, forms, workflows and content** convert as 502 to 504 define.
- **The schema hash is equal before and after,** so the next boot syncs nothing.
- **Comments are carried** where they can be placed.
- **This repository's sites, site templates and fixtures** are converted with it.

## Found when planning (2026-12-05)

- **What a 0.92 site holds that today's reader refuses:** a type file's `components = [...]`
  and `default-component` (498 made them problems). A template is
  `components/<alias>.tsx`, `components/pages/**/<alias>.tsx` or the folder form
  `<alias>/page.tsx` (206, withdrawn in 498). A page's chosen template is in the database
  (`template_id`), which 509 drops; files and bundles from 0.92 do not say it.
- **This repository already has one template per type** (498): the SPA's seven types each
  have a short template over `components/appPage.tsx`, so the repository's sites test the
  rest of the conversion, and a fixture tests the split.
- **What exists to build on:** `siteFiles` (508) writes a set's definitions with their
  imports resolved; `setupText` (502) the set-up, forms and workflows; `printContentFile`
  (504) content; `checkTypes` (499) the type check `types check` runs; `hashSchemaSet` the
  hash the boot compares. Nothing yet types an existing template from its type, and no
  writer places a comment.
- **About 508 TOML files** in the repository: the six sites (about 480, content included),
  `apps/site` (14) and the CLI's templates (4). 278 test files name TOML; those that write
  it inline go in 509, with the reader.
- **`crombolo init` must switch with the sites:** a TOML `init` given a converted
  template or bundle holds both forms of its settings and media types, and is refused
  (found building 508).

## Decided when planning (2026-12-05)

- **A type with several templates keeps its default.** The default becomes the type's
  `<alias>.tsx`; each other template moves, untouched, to `components/shared/<name>.tsx`;
  the report names them and the pages that used them, which render with the default from
  then on. The run completes. Not chosen: refusing until settled, or asking per type.
- **The pages are read from the site's database,** read-only through its config, as
  `types check` and `upgrade check` do: each page by name and path with the template it
  had. With no database reachable, the report says so and is made from the files alone.
- **The template lines are taken off before reading:** the command reads each type file's
  `components` and `default-component` itself and hands the package's loader the file
  without them. The schema package is unchanged; 509 moves that loader into the command.
  Not chosen: a legacy mode in the loader.
- **`crombolo init` switches to TypeScript here,** with the repository's sites, templates
  and bundles (moved back from 509): `schema/schema.ts`, the four media types as
  `.type.ts`, a Next site's webhook as `schema/webhooks/nextRevalidate.ts`, no
  `schema/content-types/`. Everything the repository ships is then one form. Not chosen:
  leaving the sites and init to 509.

## Plan

1. **Read** (`packages/cli/src/support/upgrade-definitions/read.ts`): the site's files with
   each type's template lines taken off and kept; `loadSchemaDirectory` over that copy;
   the templates found by alias in all three 0.92 places; the pages' stored templates from
   the database when it answers.
2. **Report** (`report.ts`), printed before anything is written and the whole of
   `--dry-run`: every type with more than one template, each page on a non-default one,
   each template drawing several types, and every file that will be written, moved or
   removed. `--json` gives the same.
3. **Write** with `siteFiles` (508): types beside their templates by kind and `folder`,
   data, media and member types, settings, languages, user groups, webhooks, domains,
   forms and workflows; content with `printContentFile`. The TOML files are removed, and
   nothing is written until everything has been made in memory.
4. **Templates** (`templates.ts`): each moves beside its type, its relative imports
   followed; a new `typedTemplate` edit imports the type and writes `PageProps<typeof x>`
   or `BlockProps<typeof x>`. A template drawing several types becomes
   `components/shared/<name>.tsx` and a short template per type that renders it, as 498
   did for the SPA by hand. Others a type listed go to `components/shared/`.
5. **Comments:** a file's leading comment goes above its export, and the comment above a
   table or property above its entry; one with no place is listed in the report.
6. **Check:** `hashSchemaSet` before and after must agree, or nothing is written;
   `checkTypes` runs after, and a template that fails is named and left as written.
7. **The command,** `crombolo upgrade definitions [--dry-run] [--json] [--yes]`, under
   the upgrade group, with its spec, docs and the CLI reference.
8. **Init:** `scaffoldFiles` as decided, with the tests 508 found
   (`templates`, `sites`, `built-in-media-types`, `crombolo-demo`, and the domains,
   walkthrough, new-site, hello-world and workspace integration files).
9. **The repository:** the command run over the six sites, `apps/site` and the CLI's
   templates; their bundles rebuilt; `tests/fixtures` converted where a file is TOML.
10. **Tests:** a 0.92-shaped fixture with a type of three templates, a template drawing
    two types, comments, forms, a workflow and content, converted and booted with its
    hash unchanged and every page rendering as before; `--dry-run` writing nothing; a
    template that fails the check named.
11. **Docs:** the command in `docs/schema-as-code.md` and the CLI reference; the upgrade
    notes say to update the packages and run it before the site starts (507 and 509 ship
    in one release, so 0.92 has no command to run); the release note.

## Built (2026-12-05)

- `packages/cli/src/support/upgrade-definitions.ts` (one module, not three) and
  `crombolo upgrade definitions [--dry-run]`; `--json` is every command's. `--yes` was
  not added: nothing is asked, and nothing is written unless the result loads as the
  same schema.
- Found while converting, and fixed here:
  - A type may compose a page type (decided 2026-12-05), as Umbraco and TOML allow:
    `apps/site` did. The reader and `pageType`'s typing take one.
  - `formPicker`'s value is the form (`SchemaForm | null`), as the converter resolves it;
    typing the converted templates found it typed as text.
  - A TOML date is written as its ISO text, and a media sidecar's top-level key (an
    image's `altText`, which the TOML reader passed over) as a value.
  - A bundle built from a site carries its TypeScript schema files, a picked type
    travels as its own file, and an install stages the site's components beside a
    schema that came without them, so its imports resolve.
  - In development, a changed TypeScript definition, under `schema/` or beside its
    template, is synced as a TOML file was.
  - `generate --schema <dir>` reads the types in the components folder beside it.
- The generated docs pages (`scripts/docs-site.ts`) are written in TypeScript.

## Not in this story

- Removing the TOML readers from the server (509).

## Acceptance criteria

- [x] `--dry-run` lists what would change and writes nothing.
- [x] A converted site boots with an unchanged schema hash and syncs nothing.
- [x] Every page of a converted site renders as it did.
- [x] The SPA site's shared template becomes a shared component and seven templates.
- [x] A site with a type allowing two templates is told so before anything is written.
- [x] A template that fails the check after conversion is named, and the rest are
      converted.
- [x] Every site, site template and fixture in this repository is in the new format, and
      the suite passes on them.
- [x] The upgrade notes say to run the command before upgrading.
