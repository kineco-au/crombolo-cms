# 1179 — A refusal is written one way

**Epic:** P — The command line · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1091, 1187

## Story

As a developer, I want a refusal to have the same form and exit code wherever it comes from, so that my scripts can tell *refused* from *try again*.

## Context

Item 8 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Four files use the shared form of a refusal and a dozen have a table of their own. A rollback that needs approval ends with 8, *refused*, in the folder, and with 6, *try again*, on a hosted site.

With `1091`, which has every route say what it asks of the person. `1169` (a site that doesn't offer a command) is the same kind of work and may be built with it.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. Every place a refusal is made or turned into an exit code, with the code it ends in, in a table here. Where two differ for one cause, which is right.
2. One `refused(kind, words, items)` on the server and one mapping to exit codes on the command line.
3. The dozen tables go. `docs/cli/` lists each code once, generated.

## Acceptance criteria

- [ ] One cause ends in one exit code, in a folder and with `--profile`: a test runs each refusal both ways.
- [ ] The codes that changed are listed in the release notes under *Upgrading*.
- [ ] A test fails where a file keeps a table of its own.
- [ ] `bun run generate` writes the list of codes.
- [ ] No new command and no operation added.
- [ ] Release notes, with what people would notice.
