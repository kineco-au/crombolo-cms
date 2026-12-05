# 509 — No TOML left, and a page's stored template dropped

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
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
- **`crombolo init` writes TypeScript** (moved here from 508, 2026-12-05): `scaffoldFiles`
  writes `schema/schema.ts`, the four media types a new site owns
  (`siteMediaTypeFiles`) as `.type.ts`, a Next site's webhook as
  `schema/webhooks/nextRevalidate.ts`, and no `schema/content-types/` folder. Not
  before: while bundles may be TOML, a TypeScript `init` started with one holds both
  forms of its settings and media types and is refused, and bridging that would be code
  for a form about to go. 508's attempt broke `init` + `start --bundle`, `site build`,
  `pull`, `bundle deploy`, the hostnames, walkthrough and workspace integration tests,
  and the `templates`, `sites`, `built-in-media-types` and `crombolo-demo` tests, which
  move with it.
- **A site, bundle or change still holding TOML is refused,** naming the files and the
  last release that converts them.
- **A check keeps TOML out** of the repository.
- **A migration drops a page's stored template,** and whatever holds a type's list of
  templates and its default. It names the release it ships in.
- **The docs describe one format:** `schema-as-code.md`, `writing-components.md`,
  `rendering.md`, `adding-a-page.md`, the README.
- **The release notes** carry the upgrade steps: convert, then upgrade. They also say
  what changed in who may do what: a type is edited with the Code grant, carried with
  "Install code", and locked where the code is locked.

## To decide when planning

- **Whether the column goes in this release,** or is left unread for one so a site can go
  back.

## Acceptance criteria

- [ ] No TOML file is read by the server.
- [ ] A test fails on any mention of TOML, case ignored, in the packages, `tests/`,
      `scripts/` or the docs at the root of `docs/`, or on a `.toml` file in the
      repository, outside the two exceptions and the records of what was.
- [ ] A site holding TOML is refused at boot with the files and the release that converts
      them.
- [ ] The migration runs on SQLite and Postgres, and every test rewind undoes it.
- [ ] The full suite, the integration suite and the browser suite pass on the branch.
- [ ] The release notes list the migration and the upgrade steps.
