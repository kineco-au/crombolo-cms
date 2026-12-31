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

- [ ] `crombolo components new` and `crombolo assets new` with a workspace are refused, in words, where nobody is signed in or the person may not change its files; the file is the person's in the audit log.
- [ ] Without a workspace they work as now.
- [ ] A test fails for a command that takes a workspace and asks for no sign-in.
- [ ] The release notes have it.
