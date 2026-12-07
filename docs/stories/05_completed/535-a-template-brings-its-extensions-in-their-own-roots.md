# 535 — A template brings its extensions in roots of their own

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** S
**Depends on:** 534

## Story

As someone starting from Harbourstone, I want its redirects extension to run, so that the
template I start from works as it is shown.

## Context

A template names its extensions in `site.json`'s `bundles`. `init` writes each into the
site's `package.json`, the way before story 326, and grants it in `crombolo.config.ts`.
Since 0.61 an extension installed as a dependency is not started: Harbourstone boots with
"@crombolo/simple-redirects is not started: it is installed as a dependency of the site".

## Decisions (2026-12-07)

- **`install` installs them.** `init` writes each extension's root, `extensions/<id>/`,
  with a `package.json` naming it, and still grants it in the config; `crombolo install`
  (story 534) installs the root and records it. `init` stays offline.

## Acceptance criteria

- [x] A site made from a template with extensions has none in its `package.json`, a root
      under `extensions/` for each, and its grant in `crombolo.config.ts`.
- [x] After `crombolo install` and `crombolo start`, Harbourstone's redirects extension is
      started, and its screen and redirects work.
- [x] Unit tests cover what `init` writes; story 536 runs it end to end.

## Implementation (2026-12-07)

- `init` writes `extensions/<id>/package.json` for each extension a template wires
  (`scaffoldFiles`, `rootManifest`); the site's `package.json` names only
  `@crombolo/crombolo`.
- `declaredRoots` (`packages/backoffice-host/src/extension-roots.ts`) lists roots with no
  record line. At boot each is not started, logged as not installed yet
  (`NOT_INSTALLED_YET` in `extension-discovery.ts`), and the config may name it.
- Tests: `tests/extension-roots-declared.test.ts`, `tests/extension-discovery.test.ts`,
  `tests/templates.test.ts`.
