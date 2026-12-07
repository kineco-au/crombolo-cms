# 533 — A global `crombolo` runs the site's own

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As someone who installed the CLI once, with `bun add -g @crombolo/cli`, I want `crombolo`
run inside a site to behave exactly as the site's own crombolo does, so that the site I
start is the site I built.

## Context

Found walking Harbourstone through the published 0.95.1 CLI (2026-12-07). A global
`crombolo start` loads the CMS from the global install's copy of every `@crombolo`
package, while the site's pages import the JSX runtime from the site's own copy. Two
`RawHtml` classes are loaded, the runtime does not recognise the other's rich text, and
every page answers "Something went wrong" (500). `bun start`, which runs the site's own
`node_modules/.bin/crombolo`, serves every page.

## Decisions (2026-12-07)

- **Hand off, silently.** Inside a site with `@crombolo/cli` installed, the global
  `crombolo` runs the site's own CLI with the same arguments, stdin, stdout and signals,
  and exits with its code. Outside a site (`init`, `--help` in an empty folder) the global
  copy runs as it is.

## Acceptance criteria

- [x] From a folder at or below a site whose `node_modules/@crombolo/cli` is another copy,
      `crombolo` runs that copy, with the same arguments, and exits with its exit code.
- [x] The same copy (a workspace link, or the site's own bin) runs itself: no hand-off, no
      loop, and a site whose CLI predates this one is run as it is.
- [x] Ctrl-C reaches the site's command, as it would without the hand-off.
- [x] Unit tests cover which copy runs; story 536's walkthrough covers it end to end.

## Implementation (2026-12-07)

- `packages/cli/src/handoff.ts`: `siteCli` walks up from the working directory to a
  `node_modules/@crombolo/cli/bin/crombolo.ts` that is not this copy (by real path), and
  `handOff` runs it with the same arguments and stdio, forwarding SIGTERM and SIGHUP, and
  exits with its code. `CROMBOLO_HANDED_OFF` stops a second hand-off.
- `packages/cli/bin/crombolo.ts` hands off before loading anything else.
- Tests: `tests/cli-handoff.test.ts`; end to end in story 536's walkthrough.
