# 1317 — A command that can't be loaded says why

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who runs `crombolo`, I want to be told which file couldn't be loaded and why, so that I can put it right.

## Context

Found 2027-01-01 from two failed runs of `tests/command.test.ts`, whose logs said nothing of the cause. Where one command's file, or one that it imports, can't be read or parsed, every command that loads them all ends with this and nothing else:

> Attempted to assign to readonly property.

Tried in a checkout with `packages/cli/src/commands/types/list.ts` made unreadable. The error that Bun throws for such a file has a `name` that can't be set. oclif sets it, to add which command it was loading (`addErrorScope`, `lib/config/plugin.js`), and the error from that takes the place of the first.

A file that parses and then fails as it runs is another case: oclif warns with the command and the message, and then says that the command isn't found.

## What to build

- The first error, with the file it is about, in place of the one from setting its name. It ends as it does now, with `exit_code` 1, and the JSON error has the same message.
- The mend is ours, around where the commands are loaded (`packages/cli/src/load.ts`). oclif isn't patched.

## Implementation

- **Test first:** `tests/command-not-loaded.test.ts`, with a plugin of the command line whose command, or a file it imports, is cut short. Both failed, with *Attempted to assign to readonly property* in the log.
- **`CommandsPlugin`** (`packages/cli/src/load.ts`) is oclif's plugin with the first such error kept as its commands are loaded. The load ends with that one, whatever oclif makes of it. oclif isn't patched, and any other error is its to tell, as before.
- **`unloadable`** (`packages/cli/src/unloadable.ts`) makes the words: *A command can’t be loaded.*, the file with its line where the error has one, and what is wrong. An error that can't read a file names it in its own words.
- **A file that can't be read** is in the same test as a table, since a test in the container may read any file. It was tried in a checkout: *A command can’t be loaded. EACCES reading "…/commands/types/list.ts"*.
- **The pairs and sequences of `938`** try what is done to items, and this does nothing to one.

## Acceptance criteria

- [x] With a command's file cut short so that it can't be parsed, `crombolo` says what is wrong in it and names the file. `tests/command-not-loaded.test.ts`.
- [x] The same where the file can't be read, and where it is a file that a command imports. The imported file is in the same test. The unreadable one is in its table, and was tried by hand.
- [x] The JSON error says the same.
- [x] An error of another kind is said as before, and a whole command line loads as before. `cli-plugin`, `cli`, `cli-access` and `command` pass.
- [x] No new command, and no operation for the pairs and sequences of `938`.
- [x] Release notes.
