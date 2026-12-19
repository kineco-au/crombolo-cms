# 655 — Applying a change asks what merging it asks

**Epic:** I — Hardening · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As the owner of a site, I want a change applied in one step to need what the same change needs when it is staged and merged, so that there is one set of permissions whichever way it arrives.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-03.

Story 650 says a staged change needs Apply changes and, as any merge does, each change's own permission. `PUT changes` without `stage` (`remote-changes.ts:519`, and the Management API's route) goes through `apply` and `mergeStaged` (`change-transfer.ts:2282-2330`) to the raw `core.operations.merge` (`server.ts:2662`). `mergeRefusals` and `fileRefusals` run only in `mergeNow` (`workspaces.ts:1216`).

So someone with Apply changes and nothing else writes pages outside their start place and languages, types, `schema/schema.ts`, languages, webhooks, settings and the site's table rows; with Install code as well, `site/` code, which `docs/permissions.md` calls an administrator's alone. The same change staged and merged in the back office is refused. Group files and code keep their own guards on this path.

**A decision for the maintainer.** A CI sign-in has no areas (`remote-ci.ts:194`), so the per-kind checks would refuse every deploy from CI. The options:

1. Apply changes stays the deploy permission for CI and exchange sign-ins alone; a person's own sign-in is held to the per-kind checks.
2. Everyone is held to the per-kind checks, and CI is given what it deploys by a group of its own.
3. Direct apply stays as it is, and the docs say Apply changes is everything a change may carry but groups and code.

## Acceptance criteria

- [ ] The option chosen is recorded here and in `docs/permissions.md` and `docs/changes.md`.
- [ ] Under 1 or 2: `apply` runs the same refusals as `mergeNow`, naming each change, before anything is written; `crombolo changes apply` prints them.
- [ ] `site/` code stays an administrator's, or the doc stops saying so, by the option chosen.
- [ ] Tests that fail before the fix: a non-administrator with Apply changes applying a change that holds a page outside their start place, a data type and a settings file is refused on the remote and the Management API routes, as the merge of the same change staged is.
- [ ] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [ ] `docs/release-notes.md` carries it under `### Security`.
