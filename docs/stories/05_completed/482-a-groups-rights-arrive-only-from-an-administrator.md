# 482 — A group's rights arrive only from an administrator

**Epic:** I — Hardening · **Priority:** must · **Size:** M
**Depends on:** —

## Story

As an administrator, I want a group's rights to change only when someone allowed to grant them says so, so that a permission to apply changes or structure cannot be turned into every permission.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), finding S2026-12-02-02.

A change carrying `schema/user-groups/*.toml` is refused only when groups are managed by a directory (`change-transfer.ts:833`). Otherwise the merge's schema sync writes the file's sections and permissions into the existing group (`sync.ts:419`, `users.ts:1152`). A sender gives their own group `Crombolo.Remote.InstallCode`, then installs code. `POST schema/edits` and a structural bundle reach the same sync and are to be traced as part of this story.

Groups in files are deliberate (story 228): `schema/user-groups/*.toml` sets a group's name,
sections, permissions and languages at every boot and sync, and bundles carry them. A file
cannot be ignored once it has arrived, since the next boot syncs it, so the gate is on who
may send one. The back office's own schema import is an administrator's already
(`server.ts:4409`, story 342).

## Decisions (2026-12-02)

- **A new or altered group file arrives only from an administrator, in person.** A change, a
  schema edit or a bundle carrying a `schema/user-groups/` file that is new here, or differs
  from the one here, needs a signed-in administrator: their own sign-in or their
  command-line token. A CI trust rule, a service account and an exchanged sign-in are
  refused whatever they hold, as a users file refuses them (story 479).
- **An unchanged group file always passes,** so a bundle or change that carries the schema
  folder whole is not refused for groups it leaves as they are.
- **Removing a group file is not gated:** it leaves the group as it is (story 228).
- **A whole-site push is left as it is:** it needs install code, which already runs anything.
- **Not taken:** treating a group file as code (install code), which would have let a
  pipeline keep promoting groups; and refusing group files over the remote altogether.

## Plan

1. **One test, three callers** (`packages/server/src`): `groupFilesChanged(files)` compares
   each arriving `schema/user-groups/*.toml` with the site's own by content, and
   `mayChangeGroups(principal)` is an administrator who is not `ci`, `viaClient` or
   `viaExchange`. Used by the change routes (`remote-changes.ts`, both the remote's and the
   Management API's), `POST schema/edits` (`remote-schema.ts`) and the bundle apply
   (`remote.ts` `applyBundle`, on the bundle's schema section). Refused with a 403
   `groups-need-administrator`, naming the files.
2. **Dry runs and checks say so too,** so a pipeline learns before it applies.
3. **Trace the workspace route:** whether a person who is not an administrator can write a
   `schema/user-groups/` file inside a workspace in the back office and merge it. If so, the
   same rule holds there, and the story says where.
4. **The directory rule stays** (`change-transfer.ts:833`, story 405): with groups managed,
   a change carrying one is refused for everyone.
5. **Tests:** each of the three paths refused for a non-administrator, a CI rule and a
   service account with a new and with an altered file, and taken from an administrator;
   an unchanged file passing for all; a removed file passing.
6. **Docs:** `remote-protocol.md` (the permissions table and the three routes),
   `schema-as-code.md` ("User groups": how a group's file reaches another site), release
   notes under Security with an upgrade note for pipelines, the scan report.

No migration and no data-layer change: the SQLite suite.

## Acceptance criteria

- [x] A new or altered group file arriving by change, schema edit or bundle is refused unless the sender is a signed-in administrator, naming the files.
- [x] A CI trust rule, a service account and an exchanged sign-in are refused whatever they hold.
- [x] An unchanged group file, and a removed one, pass for anyone who could send the rest.
- [x] A dry run or check reports the refusal before anything is applied.
- [x] The workspace route is traced, and held to the same rule if it is open.
- [x] `remote-protocol.md` and `schema-as-code.md` say who may carry a group's definition, and the upgrade notes tell a pipeline that promoted groups what to do.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## What was built (2026-12-02)

- **The rule:** `mayChangeGroups` and `isGroupFile` in `packages/server/src/group-files.ts`.
- **Changes:** in `stage` (`change-transfer.ts`), beside the directory rule, so a check, a
  stage, an apply and a staged site are all held to it: refused before anything is staged,
  the files named in `conflicts`. It answers as a refused change does (409), not a 403.
- **Schema edits:** `remote-schema.ts`, 403 `groups-need-administrator`, against the
  site's files as `schema` reads them.
- **Bundles:** `groupChanges` (`bundle-sections.ts`) in `applyBundle` (`remote.ts`), a dry
  run included, 403 `groups-need-administrator`.
- **The workspace route, traced by reading:** a workspace's own writer saves types and data
  types only (`createWorkspaceSchemaFileWriter`), and the back office's schema import is an
  administrator's (story 342). A group file reaches a workspace only in a staged change,
  which the rule covers. Nothing further was needed.
- **Tests:** `tests/change-files.test.ts` (who may, what a group file is, which of a
  bundle's group files change one); `tests/changes-management-api.test.ts` (a person with
  Apply changes refused on a check and an apply, the group unchanged; an administrator
  taken; the site's own file passing); `tests/remote-schema.test.ts` (a schema edit refused
  however the path is written, the rest of the schema still theirs, an administrator's
  taken, the same file and a removal passing).
- **Not covered by a test:** the bundle route's own 403; its rule (`groupChanges`,
  `mayChangeGroups`) is.
- **Docs:** `remote-protocol.md`, `schema-as-code.md`, release notes with an upgrade note
  for pipelines, the scan report.
