# 655 — Applying a change asks what merging it asks

**Epic:** I — Hardening · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As the owner of a site, I want a change applied in one step to need what the same change needs when it is staged and merged, so that there is one set of permissions whichever way it arrives.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-03.

Story 650 says a staged change needs Apply changes and, as any merge does, each change's own permission. `PUT changes` without `stage` (`remote-changes.ts:519`, and the Management API's route) goes through `apply` and `mergeStaged` (`change-transfer.ts:2282-2330`) to the raw `core.operations.merge` (`server.ts:2662`). `mergeRefusals` and `fileRefusals` run only in `mergeNow` (`workspaces.ts:1216`).

So someone with Apply changes and nothing else writes pages outside their start place and languages, types, `schema/schema.ts`, languages, webhooks, settings and the site's table rows; with Install code as well, `site/` code, which `docs/permissions.md` calls an administrator's alone. The same change staged and merged in the back office is refused. Group files and code keep their own guards on this path.


## Decision (2026-12-19)

**Everyone is checked.** Applying a change in one step runs the same per-kind refusals as merging it, for every applier, CI and exchanged sign-ins included. A CI client is given what it deploys by a group of its own: the areas and permissions its changes need. Sites deploying from CI set that group up before upgrading; the release notes' upgrade note says how, and `crombolo upgrade check` names a CI client whose groups hold Apply changes but no areas.

## Acceptance criteria

- [ ] The decision is recorded in `docs/permissions.md` and `docs/changes.md`.
- [ ] Under 1 or 2: `apply` runs the same refusals as `mergeNow`, naming each change, before anything is written; `crombolo changes apply` prints them.
- [ ] `site/` code stays an administrator's, or the doc stops saying so, by the option chosen.
- [ ] Tests that fail before the fix: a non-administrator with Apply changes applying a change that holds a page outside their start place, a data type and a settings file is refused on the remote and the Management API routes, as the merge of the same change staged is.
- [ ] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [ ] `docs/release-notes.md` carries it under `### Security`.
