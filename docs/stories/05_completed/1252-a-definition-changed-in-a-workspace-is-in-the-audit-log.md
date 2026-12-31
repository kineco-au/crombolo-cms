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

- [x] `types new` and each command that changes a type, with a workspace, leave an entry for each file, in the person's name.
- [x] Where commands need no sign-in and nobody is signed in, the entry has the name the other commands record.
- [x] A command that writes a file into a workspace and records nothing fails a test, or is named there with why.
- [x] The release notes have it.

## Implementation

- **`placeForFiles`** (`packages/cli/src/support/kinds.ts`), which every command that changes definitions, components or assets in a workspace goes through, records each file it puts there: *Create*, *Save* or *Delete*, the file, *In the workspace "Shop"*. `1227` had it do so only where asked. So `types new`, `types update`, `rename` and `remove`, `types property …`, `types tab …` and `forms remove` leave entries now, as `components new`, `assets new` and `forms new` do. A type and its view are two entries, and a renamed type is one deleted and one created.
- **By whom:** the person signed in; with nobody signed in, where commands need no sign-in, `CROMBOLO_ACTOR` or the account's name, as any other command.
- **Other ways** a command puts a file in a workspace were recorded already: `seo set` and `unset`, `synonyms …`, `extension settings`, `media access set`, and an import. `components middleware enable` and `disable` write no file and are recorded.
- **The guard** is `tests/recorded-in-a-workspace-cli.test.ts`: a command that takes a workspace and changes something is run there and its entries looked at, or is named with why it isn't. A new one that is neither fails.
- **Not in the pairs of `938`:** no command or operation is added, and what each does to a workspace is unchanged.
- **In Main** nothing is changed: a type written straight to the site's folder leaves no entry there, as before.

*What the tests written first showed:* `types new`, every command that changes a type, and `forms remove` left no entry, signed in or not.
