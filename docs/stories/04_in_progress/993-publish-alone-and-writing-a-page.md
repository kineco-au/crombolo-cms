# 993 — Publish alone and writing a page

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who gives a group Publish and nothing else, I want to know whether its people can write, so that a reviewer is only a reviewer.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, low.** *Save and publish* and *create and publish* ask only for Publish (`packages/content/src/operations.ts`, `packages/api-management/src/authorization.ts`), so somebody who may not save can write any text and put it live, or make a page. `docs/permissions.md` gives writing to Update and making to Create. It may have been copied from
Umbraco on purpose.

**Decided by the maintainer, 2026-12-28:** *save and publish* asks for Update as well as Publish, and *create and publish* for Create as well. Publishing a page as it was last saved needs Publish alone, as now.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Both are refused without the second permission, for pages and Library items, in Main and in a workspace, from the back office, the management API, the command line, an extension and an agent.
- [ ] Somebody with Publish alone still publishes, schedules and takes down what others saved, a branch included.
- [ ] The back office offers them *Publish* and not *Save and publish*.
- [ ] The levels *Edit and publish* and *Full control* are as they were. The release notes say which custom groups to look for, and what to give them.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
