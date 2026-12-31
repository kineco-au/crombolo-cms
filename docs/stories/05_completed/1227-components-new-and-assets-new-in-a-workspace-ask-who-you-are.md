# 1227 — `components new` and `assets new` in a workspace ask who you are

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who runs a site, I want a file put into a workspace from the command line to say who put it there and be allowed to them, so that a workspace has nothing in it that nobody answers for.

## Context

Read by the builder of `1120`, 2026-12-31, and not run: `crombolo components new` and `crombolo assets new` ask for no sign-in, as they write a file in the site's folder. They ask for none with `--workspace` either, where they change a workspace in the database. That was so before `1120`.

## Plan

1. A failing test: each command with `--workspace`, with nobody signed in.
2. With a workspace named, by the flag or `CROMBOLO_WORKSPACE`, they ask for the sign-in and the rights the other commands that change files in a workspace ask. With none, as now.
3. Any other command that takes `--workspace` and declares no access is found by a test over them all.

No operation is added.

## Acceptance criteria

- [x] `crombolo components new` and `crombolo assets new` with a workspace are refused, in words, where nobody is signed in or the person may not change its files; the file is the person's in the audit log.
- [x] Without a workspace they work as now.
- [x] A test fails for a command that takes a workspace and asks for no sign-in.
- [x] The release notes have it.

## Implementation

- **Both commands** declare what `forms new` does: a site command, for the Code section. Where commands need a sign-in, each is refused with nobody signed in, and to a person whose groups don't give Code.
- **In the audit log** each file made in a workspace from the command line is an entry in the person's name: *Create*, the file, *In the workspace "Shop"* (`fileAudit` in `packages/cli/src/support/file-audit.ts`). `forms new` is written through the same function and had no entry either; it has one now.
- **Without a workspace:** since `1120` both need one, named by the flag or `CROMBOLO_WORKSPACE`, and are refused as usage without it. That is as it was, except that where commands need a sign-in and nobody is signed in, the sign-in is asked for first. Where they need none (`CROMBOLO_CLI_ACCESS` at `open`) both work with nobody signed in, as the other commands do.
- **The rule** is in `tests/cli-access.test.ts`: a command that takes a workspace, changes something and asks for no sign-in fails it. Two are named there: `start`, which serves the site, and `site check`, which only ever runs as a dry run. `components list` and `assets list` change nothing, and ask for a sign-in themselves with a workspace named.
- **Not in the pairs of `938`:** no operation is added, and what each does to a workspace is unchanged.

*What the tests written first showed:* `assets new` wrote its file into the workspace with nobody signed in, and for a person without Code. `components new` asked for a sign-in already, and not for the section. Neither was in the audit log.

Tests: `tests/files-in-a-workspace-cli.test.ts`, `tests/cli-access.test.ts`.
