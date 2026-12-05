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

## Not in this story

- Removing the TOML readers from the server (509).

## Acceptance criteria

- [ ] `--dry-run` lists what would change and writes nothing.
- [ ] A converted site boots with an unchanged schema hash and syncs nothing.
- [ ] Every page of a converted site renders as it did.
- [ ] The SPA site's shared template becomes a shared component and seven templates.
- [ ] A site with a type allowing two templates is told so before anything is written.
- [ ] A template that fails the check after conversion is named, and the rest are
      converted.
- [ ] Every site, site template and fixture in this repository is in the new format, and
      the suite passes on them.
- [ ] The upgrade notes say to run the command before upgrading.
