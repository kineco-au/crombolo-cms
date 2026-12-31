# 1252 — A definition changed in a workspace from the command line is in the audit log

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1227

## Story

As someone who runs a site, I want the audit log to say who changed a type in a workspace from the command line, so that a workspace has nothing in it that nobody answers for.

## Context

Read by the builder of `1227`, 2026-12-31. `crombolo components new`, `assets new` and `forms new` with a workspace are in the audit log since `1227`. `types new`, the commands that change a type and `forms remove` write a workspace's files through the same function, and leave no entry.

## Plan

1. Failing tests: `types new` and each command that changes a type, with `--workspace`, then the audit log: signed in, and at `open` with nobody signed in.
2. The function they share records what it puts in a workspace, for every caller.
3. A guard: a command that changes something in a workspace is tried with its entry, or named with why it isn't.

No command and no operation is added.

## Acceptance criteria

- [ ] `types new` and each command that changes a type, with a workspace, leave an entry for each file, in the person's name.
- [ ] Where commands need no sign-in and nobody is signed in, the entry has the name the other commands record.
- [ ] A command that writes a file into a workspace and records nothing fails a test, or is named there with why.
- [ ] The release notes have it.
