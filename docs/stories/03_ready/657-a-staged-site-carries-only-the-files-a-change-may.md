# 657 — A staged site carries only the files a change may

**Epic:** I — Hardening · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As the owner of a site that takes changes without code, I want a site staged as a change to be held to the same file rules as any change, so that Apply changes without Install code never brings a file the server runs.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-05.

A change read by `unpackChange` has every path checked (`changeFileProblem`, `remote-changes.ts:114`, story 481). A site staged as a change (`changes/from-site`) does not: `siteFileKey` (`change-transfer.ts:196`) takes any `schema/…` path, and `codeFilesOf` (`change-code.ts:61`) counts only `components/`, `site/` and module-loading stylesheets as code.

- `schema/migrations/x.ts` stages as a definition and needs no Install code. Merged by someone with Components and Code, or an administrator, it is written to `schemaDir/migrations/` (`workspace-schema.ts:1040`) and imported at the next start, at `crombolo upgrade` and at `types check` (`value-migrations.ts:80`). The parse step between (`definition-parse.ts:389`) was not traced end to end.
- `schema/member-types/*`, which a change never carries, is taken.
- `schema/User-Groups/x.ts` misses the lowercase `startsWith('schema/user-groups/')` guards (`change-transfer.ts:1084, 1103`) and `areaOfFile`; on a disk that ignores case it lands in `user-groups/` and is synced as a group at the merge.

## Acceptance criteria

- [ ] `changes/from-site` holds every file to `changeFileProblem`, as `PUT changes` does, and refuses the whole bundle naming the first bad path.
- [ ] A value migration, a member type and a group file under any casing are refused or counted as what they are: code needs Install code, a group file needs an administrator in person.
- [ ] The group guards and `areaOfFile` compare `schema/user-groups/` without regard to case.
- [ ] Tests that fail before the fix: a site bundle with `schema/migrations/x.ts` staged without Install code is refused; one with `schema/User-Groups/x.ts` staged by a non-administrator is refused.
- [ ] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [ ] `docs/release-notes.md` carries it under `### Security`.
