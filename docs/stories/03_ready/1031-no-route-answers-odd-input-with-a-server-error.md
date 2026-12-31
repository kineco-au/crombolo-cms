# 1031 — No route answers odd input with a server error

**Epic:** I — Hardening · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As somebody calling the API, I want a mistake in what I send refused with a reason, so that I can put it right and nothing is half done.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. No release is set for it yet.

Suggestion 12 of the plan for 0.117.0. Several faults of that release were a 500 for something that should have been refused: `1004`, `1005`, `1013`.

**Known already:**

- `POST /crombolo/management/api/v1/dictionary/import` with no body, from somebody signed in, is a server error: `Unexpected end of JSON input`, at `PostDictionaryImport` in `packages/api-management/src/handlers/dictionary.ts` (line 195), which reads the body as JSON and takes it to be there. Found 2026-12-31 while `1237` was built.

## Acceptance criteria

- [ ] Every route of the Management API, the Delivery API, the back office’s own routes and the remote protocol is sent input made from its own description: values missing, of the wrong kind, too long, ids that don’t exist, are of another kind or are in the bin.
- [ ] None answers 500, and none changes anything it then refuses.
- [ ] A route with no description is listed, and fails the test until it has one or a reason.
- [ ] Each fault found is a story of its own, or fixed here where it is one line.
- [ ] No `crombolo` command: it adds tests only.
