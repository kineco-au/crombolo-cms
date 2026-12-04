# 509 — No TOML left, and a page's stored template dropped

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
**Depends on:** 496, 497, 498, 499, 500, 501, 502, 503, 504, 505, 506, 507, 508

## Story

As a maintainer, I want the old format and the stored template gone, so that there is one
way a site is written and nothing reads a setting that means nothing.

## Context

The last story of the epic, and the one after which its branch is merged. Until here the
branch reads both formats so its own sites keep working; no release is cut from it before.

## What to build

- **The TOML readers and writers go,** with every mention in code, tests and docs.
  `bunfig.toml`, Bun's own file, is the exception, and the TOML reader inside
  `crombolo upgrade definitions`.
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

- [ ] No TOML file is read by the server, and a test fails if one is added to the
      repository outside the two exceptions.
- [ ] A site holding TOML is refused at boot with the files and the release that converts
      them.
- [ ] The migration runs on SQLite and Postgres, and every test rewind undoes it.
- [ ] The full suite, the integration suite and the browser suite pass on the branch.
- [ ] No doc at the root of `docs/` describes TOML as the format.
- [ ] The release notes list the migration and the upgrade steps.
