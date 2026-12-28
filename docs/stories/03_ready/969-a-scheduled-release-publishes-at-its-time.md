# 969 — A scheduled release publishes at its time

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who schedules a release, I want what I agreed to when I scheduled it to hold at its time, so that it goes out.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

Scheduling a release asks whether a draft in Main may go live with it. The agreement is written with the draft’s name, then filtered out as it is stored (`packages/server/src/releases.ts`, `namesDraft`). At its time the draft isn’t agreed to, so the release isn’t published, and
scheduling again does the same. Only a member with no approval is affected. It came of `817` and `842` together.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A release scheduled with that agreement is published at its time, if the draft is the one agreed to.
- [ ] A draft saved since is still not agreed to, and is said, as `842` has it.
- [ ] The same for members with an approval, and for a workspace scheduled alone.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
