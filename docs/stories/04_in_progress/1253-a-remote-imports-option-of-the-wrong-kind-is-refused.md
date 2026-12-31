# 1253 — A remote import’s option of the wrong kind is refused

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1210

## Story

As somebody who sends an import to a site with a client of my own, I want an option whose value is of the wrong kind to be refused by its name, so that `"dryRun": "true"` is never carried out as an import.

## Context

`1210` refuses options that aren't a JSON object. Within one that is, an option is read as given only where its value is what the site expects, and as not given otherwise. So `{"dryRun": "true"}` was sent as a check and is an import, and an answer that isn't one of the three is no answer.

`crombolo` sends the right kinds. This is for other clients.

## Acceptance criteria

- [x] On `bundles`, `members-file/import` and `users-file/import`, each option the route knows is refused where its value is of the wrong kind, naming it, and nothing is imported. On SQLite and Postgres.
- [x] An option the route doesn't know is ignored, so a newer client goes on working with an older site, and `docs/remote-protocol.md` says so.
- [x] What `crombolo` sends is taken as before.

## Implementation

**What the tests showed first:** 42 values of the wrong kind, 19 for a bundle, 12 for a members file and 11 for a users file, each taken as not given (`tests/remote-import-options.test.ts`).

**Each option has a kind,** in a table for each route beside `importOptions` (`packages/server/src/import-options.ts`): true or false, text, or an answer. The route answers 400 `bad-options` with the first that is wrong, as *Crombolo-Options: dryRun is not true or false*. Nothing is written by then, and the file isn't read.

- **`null` is of the wrong kind.** `"dryRun": null` was an import. An option not wanted is left out.
- **An answer** is `take-bundle`, `keep-local` or `skip`. For a members or users file `resolveAll` is `take-bundle` or `skip`, the two it acted on: `keep-local` was taken as no answer.
- **`deleteFiles` and `keepEdits` were refused already,** in codes of their own, `files-to-delete` and `bad-keep-edits`. The second is documented, so both stay.
- **An option the route doesn't know is ignored,** as it was. `docs/remote-protocol.md` didn't say so for an import, and does now. A client that needs one looks for its capability first, as `crombolo` does for `keepEdits` and `deleteFiles`.
- A test holds the bundle's table to what the route reads, so a new option can't arrive without a kind.

No operation is added, so there is no new command and no new pair of operations.
