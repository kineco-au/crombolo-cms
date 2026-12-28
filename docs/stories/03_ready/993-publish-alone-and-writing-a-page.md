# 993 — Publish alone and writing a page

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who gives a group Publish and nothing else, I want to know whether its people can write, so that a reviewer is only a reviewer.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, low.** *Save and publish* and *create and publish* ask only for Publish (`packages/content/src/operations.ts`, `packages/api-management/src/authorization.ts`), so somebody who may not save can write any text and put it live, or make a page. `docs/permissions.md` gives writing to Update and making to Create. It may have been copied from
Umbraco on purpose.

**Waits for the maintainer:** ask for Update or Create as well, or say in the docs that Publish includes them.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] As decided by the maintainer, for pages and Library items, with the docs saying the same.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
