# 1288 — A webhook given a type that isn't there says so on Postgres as on SQLite

**Epic:** Q — A site from the command line · **Priority:** could · **Size:** S · **Release:** 0.120.0
**Depends on:** —

## Story

As someone who sets up a webhook from the command line, I want a content type I mistyped to be named, so that I know what to put right.

## Context

`crombolo webhooks new … --content-type nothing` and `webhooks update … --content-type nothing` are refused on SQLite with 8 and 'There is no content type "nothing".' On Postgres they end with 1 and `invalid input syntax for type uuid: "nothing"`. Nothing is saved on either.

A type is looked up by its alias, and then by the same text as its key (`packages/server/src/remote-webhooks.ts`, the `byKey(alias)` after `byAlias(alias)`). Postgres keeps keys as `uuid` and refuses the text. It has been so since webhooks came to the command line in 0.107.0 (story 708).

## Acceptance criteria

- [ ] Both commands say 'There is no content type "nothing".' and end with 8, on SQLite and on Postgres.
- [ ] The same lookup, a name tried as a key, is looked for elsewhere in the server and the command line. Each place found is mended or listed here with why it is right.
