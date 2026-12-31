# 1287 — A publish that sets an extension from the command line ends, on Postgres too

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who publishes a workspace from the command line, I want the command to end once it has published, so that a script goes on and I'm not left wondering what it is waiting for.

## Context

`crombolo workspace publish "The change" --yes`, where the workspace holds an extension's setting, says "published", and the setting is live. On Postgres the command then never ended: three of three were stopped at 150 seconds, with no connection to the database left open. On SQLite it ends in under two seconds, and a publish of a page ends on both.

## Acceptance criteria

- [ ] `workspace publish` of an extension's setting ends once it has published, on SQLite and on Postgres.
- [ ] So does any command that closes a site while an extension of it is starting.
- [ ] What it left running is stopped, and no process of the extension outlives the command.
