# 1287 — A publish that sets an extension from the command line ends, on Postgres too

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who publishes a workspace from the command line, I want the command to end once it has published, so that a script goes on and I'm not left wondering what it is waiting for.

## Context

`crombolo workspace publish "The change" --yes`, where the workspace holds an extension's setting, says "published", and the setting is live. On Postgres the command then never ended: three of three were stopped at 150 seconds, with no connection to the database left open. On SQLite it ends in under two seconds, and a publish of a page ends on both.

**Why**, seen with a line written at each step on Postgres:

1. The publish commits, and Postgres tells every node at once that the extension's settings changed. The command's own process is one of them.
2. It begins to bring the extension up to date, and nobody waits for that.
3. The command is done and closes the site 5 to 8 ms later. It stops the extension's process as it was, and the database is closed.
4. 20 ms after that the extension's new process starts, taken up by a site that has closed. Nothing stops it.

The command then lasts as long as that process does. One with no routes of its own stops when nothing has used it for 5 minutes, and the command ended then, after 303 and 307 seconds. One with routes is never stopped so. It is the same however fast the extension starts.

**On SQLite** nothing tells the process: it would find the change at its next look, and the command has ended by then.

**Since** 0.112.0 by the code, when saved settings came to start an extension again (story 825). Tried on 0.117.1: `extension settings … --workspace` and then `workspace publish --yes` doesn't end. It says "published", by the code: what it printed wasn't kept.

**A server** goes through the same steps if it is stopped within moments of such a publish. It ends all the same, as it leaves by itself once it has closed.

## Built

A site that is closing starts no extension, and waits for one that is already starting, so that it is stopped with the others (`stopJobs`, `packages/server/src/core.ts`). It is in the closing itself, so it holds for every command. The setting is in the database, and the site's servers take it up as before.

A setting that stops an extension from starting is still published without a word. The command never waited for the extension on either database, and doesn't now.

The failing test: `tests/command-ends-cli.test.ts`, with an extension that takes 3 seconds to start. It had not ended after 45 seconds on Postgres, and passed on SQLite.

## Acceptance criteria

- [ ] `workspace publish` of an extension's setting ends once it has published, on SQLite and on Postgres.
- [ ] So does any command that closes a site while an extension of it is starting.
- [ ] What it left running is stopped, and no process of the extension outlives the command.
