# 536 — Every demo template walked through from packed packages

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** M
**Depends on:** 533, 534, 535

## Story

As the maintainer, I want every push to `main` to make each demo template the way a user
does, from the packages a release would publish, so that an upgrade never ships a demo
site that does not start.

## Context

The integration suite makes sites with the repository's own CLI and workspace packages.
Stories 533 to 535 only show when crombolo comes from npm: a global CLI, a site with its
own copy, and extensions installed from a registry. Nothing tested that path.

## Decisions (2026-12-07)

- **A local registry, in the integration suite only.** The test packs every `@crombolo`
  package as the release does and serves them from a registry it runs itself, for the
  `@crombolo` scope; other packages come from npm. No job after publish.

## Acceptance criteria

- [x] The test installs the CLI globally into a folder of its own, from the local
      registry, as `bun add -g @crombolo/cli` does.
- [x] For each demo template, `crombolo init`, `crombolo install` and `crombolo start`
      make a running site whose pages answer 200 and whose log has no errors.
- [x] It runs in CI's integration job on every push to `main`.
- [x] The README's getting started is that walkthrough, and the developer's getting
      started moves to a document of its own.

## Implementation (2026-12-07)

- `tests/integration/from-packages.integration.ts` packs every package with
  `publish-packages.ts --dry-run --pack-all`, serves them from a registry of its own
  (npm for everything else), installs the CLI globally into a scratch `BUN_INSTALL`, and
  for each demo template runs `init`, `install` and a plain `start` in a temp folder. It
  checks the home page and the pages it links to (the Delivery API for the headless two),
  no ERR line, and every extension root recorded.
- It runs in CI's integration job with the rest of `tests/integration/`.
