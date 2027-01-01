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

## Acceptance criteria

- [ ] With a command's file cut short so that it can't be parsed, `crombolo` says what is wrong in it and names the file.
- [ ] The same where the file can't be read, and where it is a file that a command imports.
- [ ] The JSON error says the same.
- [ ] An error of another kind is said as before, and a whole command line loads as before.
- [ ] No new command, and no operation for the pairs and sequences of `938`.
- [ ] Release notes.
