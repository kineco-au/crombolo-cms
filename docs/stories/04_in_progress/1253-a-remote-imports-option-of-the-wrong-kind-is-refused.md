# 1253 — A remote import’s option of the wrong kind is refused

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1210

## Story

As somebody who sends an import to a site with a client of my own, I want an option whose value is of the wrong kind to be refused by its name, so that `"dryRun": "true"` is never carried out as an import.

## Context

`1210` refuses options that aren't a JSON object. Within one that is, an option is read as given only where its value is what the site expects, and as not given otherwise. So `{"dryRun": "true"}` was sent as a check and is an import, and an answer that isn't one of the three is no answer.

`crombolo` sends the right kinds. This is for other clients.

## Acceptance criteria

- [ ] On `bundles`, `members-file/import` and `users-file/import`, each option the route knows is refused where its value is of the wrong kind, naming it, and nothing is imported. On SQLite and Postgres.
- [ ] An option the route doesn't know is ignored, so a newer client goes on working with an older site, and `docs/remote-protocol.md` says so.
- [ ] What `crombolo` sends is taken as before.
