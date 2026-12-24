# 798 — One command writes every generated file

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** to be decided
**Depends on:** —

## Story

As someone building a story, I want one command that brings every generated file up to date, so that a
test does not fail for one I forgot.

## Context

Asked for by the maintainer 2026-12-24. The command-line reference being out of date was the most common
test failure in the 247 build agents' logs read that day: 18 of them met it.

Each generated file has its own script, and a change to one can put another out of date: a command's new
flag changes `docs/cli/`, which changes the demo site's reference pages.

| Command | Writes |
|---|---|
| `cli:spec` | `docs/cli/clispec.json`, `docs/cli/commands.md` |
| `docs:config` | the settings in `docs/configuration.md` |
| `api:snapshot` | the API surface |
| `build:template` | the demo site's documentation pages |
| `localizations:build` | the back office's wording for each language |
| `editors:table` | `packages/schema/src/editors.gen.ts` |

`db:types` is left out: it needs a Postgres database, so it is run on its own after a migration, as now.

## Decisions

Taken as defaults, the maintainer's to change:

1. **`bun run generate`** runs them in the order they depend on each other, and says which files changed.
2. **`bun run generate --check`** writes nothing, names what is out of date and exits 1. It is not part of
   `bun run check`, which would become slower: the tests that hold each file stay, and now name this command.
3. **The API surface is said, not hidden.** A change to what extensions and sites rely on is listed in
   full, as a contract change must be a decision.
4. **The commands it runs stay,** for one at a time.

## Acceptance criteria

- [ ] `bun run generate` leaves every generated file up to date in one run: a second changes nothing.
- [ ] It names each file it changed, or says that none did, and lists each addition to and removal from the
      API surface.
- [ ] `--check` writes nothing and exits 1 naming each file out of date.
- [ ] One that fails stops it, says which, and exits 1.
- [ ] It leaves no `packages/cli/oclif.manifest.json` behind, and formats what it writes as the repository is.
- [ ] Each test that holds a generated file says to run `bun run generate`.
- [ ] A test changes a command's flag in a copy and finds the reference and the demo site's page both updated.
- [ ] `docs/development.md` and `AGENTS.md`, "Definition of Done", name the command.

## Notes

- `generate:types` reads the API contracts and is run when they change, with a version of its tool pinned:
  include it only if it gives the committed files unchanged.
- `build:template` must run after `cli:spec` and `docs:config`.
