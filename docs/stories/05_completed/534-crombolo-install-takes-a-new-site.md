# 534 — `crombolo install` takes a new site, and its extensions

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As someone who has just made a site with `crombolo init`, I want `crombolo install` to
install it, so that the CLI alone takes me from an empty folder to a running site.

## Context

`init` lists `@crombolo/crombolo` under `peerDependencies`, because a host that runs a
site provides the CMS (story 192), and `bun install` installs it all the same.
`crombolo install` looks only in `dependencies`, so it refuses every site `init` makes:
"The site does not depend on @crombolo/crombolo, so it cannot run." It also knows nothing
of extensions in roots of their own (story 326): it checks only the site's dependencies.

## Acceptance criteria

- [x] `install` takes the CMS's range from `dependencies` or `peerDependencies`.
- [x] It installs every extension root under `extensions/`: one already recorded in
      `crombolo.extensions.json` from its own lockfile, one only declared (story 535) with
      the CMS's own extension install, which records it.
- [x] It checks each installed extension as it checks one installed as a dependency, and
      names what it installed.
- [x] Unit tests cover both; story 536 runs it end to end.

## Implementation (2026-12-07)

- `crombolo install` (`packages/cli/src/commands/install.ts`) reads the range of
  `@crombolo/crombolo` from `dependencies` or `peerDependencies`, and installs the site's
  extension roots: a recorded root with `bun install`, a declared one with
  `installExtension`, which records it.
- Tests: `tests/cli-install.test.ts`.
