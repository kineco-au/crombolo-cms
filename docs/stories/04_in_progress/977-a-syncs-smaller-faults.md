# 977 — A sync’s smaller faults

**Epic:** T — Types and templates · **Priority:** could · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer, I want a sync to say what it did and refuse what won’t work, so that I can trust its report.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- A field that varies by language two compositions down isn’t refused on a type that doesn’t vary (`packages/schema/src/validate.ts`).
- A renamed field is reported as removed as well (`sync.ts`).
- An upgrade and a sync take the content and schema locks in opposite orders, so two servers can wait on each other for 15 seconds and fail.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The first is refused with the path through the compositions.
- [ ] A rename is reported once.
- [ ] Both take the locks in one order.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
