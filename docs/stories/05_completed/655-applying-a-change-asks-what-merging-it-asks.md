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

- [x] The decision is recorded in `docs/permissions.md` and `docs/changes.md`.
- [x] Under 1 or 2: `apply` runs the same refusals as `mergeNow`, naming each change, before anything is written; `crombolo changes apply` prints them.
- [x] `site/` code stays an administrator's, or the doc stops saying so, by the option chosen.
- [x] Tests that fail before the fix: a non-administrator with Apply changes applying a change that holds a page outside their start place, a data type and a settings file is refused on the remote and the Management API routes, as the merge of the same change staged is.
- [x] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [x] `docs/release-notes.md` carries it under `### Security`.

## Where it is

Built 2026-12-19 on `sec-approvals`, not yet merged. The user chose option 1 of the stop
recorded here first: a migration gives a trust rule its groups.

- Migration 139 `AddRemoteTrustRuleGroups` (`packages/data/src/schema/remote-trust-groups.ts`,
  release 0.105.0): `remote_trust_rule.group_keys`, JSON, none for each rule there. The
  version moved to 0.105.0 with it.
- `ciAccess` and `ciPrincipal` (`packages/server/src/remote-ci.ts`): a CI token has the rule's
  remote permissions and the areas, start places, languages and other permissions of its
  groups, as a person in exactly them has. Administrators gives nothing; a group's remote
  verbs are not taken.
- The trust routes (`remote.ts`) take `groups` by alias or key, keep them by key, refuse
  Administrators and an unknown group, keep a rule's own on a `PUT` without them, and show
  them by alias.
- `mergeStaged` (`change-transfer.ts`), behind every one-step apply on the remote and the
  Management API, asks `mergeRefusals` and `fileRefusals` before the merge, for everyone,
  and answers each refusal as the merge preview words it, the workspace left staged.
- `crombolo remote trust add --group` (repeatable) and the new `crombolo remote trust groups
  <rule> --group`; `remote trust list` shows them; `--may apply-changes` is offered at last.
  `crombolo upgrade check` names each live rule with Apply changes and no group
  (`ciWithoutGroup`).
- `site/` code stays an administrator's: CI is never one, so it no longer applies it.
- `?check=true` reports staging's own refusals only; the merge's are asked when it applies.
- The back office's CI access screen shows nothing of a rule's groups yet; saving a rule
  there keeps them.
- Docs: `docs/permissions.md` ("A CI job's", "Who may merge a workspace"), `docs/changes.md`
  ("Applied"), `docs/remote-protocol.md` ("Signing in from CI"), release notes.
- Tests: `tests/changes-management-api.test.ts`, "applying a change asks what merging it
  asks": a person refused a page outside their start place, a type and a settings file on
  both routes; a CI job refused with no group and let through with one. Both fail before the
  fix. `tests/remote-ci.test.ts` (groups on a rule, the principal, the upgrade check) and
  `tests/remote-approvals-cli.test.ts` (`--group`, `groups`).
