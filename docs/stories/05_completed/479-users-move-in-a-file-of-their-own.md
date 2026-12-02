# 479 — Users move in a file of their own

**Epic:** P — The command line · **Priority:** should · **Size:** M
**Depends on:** 393, 404, 405, 477

## Story

As someone moving a site's back-office users to another site, I want them in a file of
their own, written and applied by commands that do nothing else, so that a site file can
stop carrying them (story 478) and they can still travel when I mean them to.

## Context

Split from 477, which moves members. Users travel today inside the site file
(`site export --with-users`), which 478 takes away. A users file can create
administrators, so it is guarded more tightly than a members file.

## The design

- **The same file as 477's, for users.** `crombolo users export` and `users import` write
  and apply a sealed package marked as a users file (`bundleType: 'users'`), holding users
  and user groups alone. A users file with anything else, members included, is invalid;
  every other import refuses one.
- **What travels** is what `site export --with-users` carries today, applied by the rules in
  `content-transfer.md`, "People": a group matched by key, then alias; one that exists here
  keeps its permissions; one that does not arrives with its sections, languages and
  granular permissions (story 393).
- **The same options and behaviour as 477:** the check with no mode, `--with-passwords`,
  `--group` (by user group alias, carrying only those groups' memberships), `--anonymise`
  (e-mail, username and name replaced; passwords refused), `users runs` and `users revert`
  (what was created removed, what was changed kept and reported), audit entries that count
  people and name nobody, and host functions.
- **Where users or user groups are managed outside the site** (stories 404, 405) the users
  commands refuse, as a site import does today.
- **Over the remote protocol** (`--profile`), on 477's jobs: export needs the full-pull
  permission; import needs an administrator, since a users file can create
  administrators, and remote access `all`; a CI or API-client token is refused.
- **Nobody locks themselves or the site out.** The import never changes the user running it
  (over the remote protocol, the person signed in): they are left as they are and reported.
  An import that would leave no enabled administrator is refused before anything is written.
- **An existing user group keeps this site's rights,** under `--update` too: its sections,
  languages and permissions stay, and it only gains members. A group this site lacks
  arrives with the file's.
- **The seeded administrator is not adopted.** A user whose login or e-mail the administrator
  `crombolo start` seeded has is a `person-conflict` like any other, answered with
  `take-bundle` under `--update` or `skip`.
- **A changed user is signed out.** Where `--update` changes a user's password, e-mail or
  disabled flag, their security stamp is renewed, so every session and remembered sign-in
  they hold ends.

## Decided (planning, 2026-12-02)

- **Lock-out:** the user running it is never changed, and an import leaving no enabled
  administrator is refused.
- **Existing user groups** keep this site's rights, with or without `--update`.
- **The seeded administrator** is a clash to answer, never adopted.
- **Sessions** end for a user whose password, e-mail or disabled flag the import changed.

## Plan (2026-12-02)

On 477's code, made general rather than copied:

- **One people-file module.** `packages/server/src/members-file.ts` becomes the people
  file for both kinds: export, import, runs and revert take `kind: 'members' | 'users'`,
  and 477's functions stay as the members side of it. `membersFilePeople` gains a users
  counterpart in `packages/transfer/src/members-file.ts` (renamed `people-file.ts`):
  `--group` by user group alias, passwords only when asked, anonymised from the key.
  `notAMembersFile` becomes `notAPeopleFile(kind)`: a users file holds users and user
  groups alone.
- **The type:** `BundleType` gains `users`; `readBundle` refuses it unless
  `expects: 'users'`, as it does a members file.
- **Applying:** `planPeople`'s `createOnly` covers users too (a user here is `unchanged`).
  Before writing, `importUsers` refuses when the importer would be changed (planned as an
  update or taken over by a clash) and when no enabled administrator would be left (counted
  from the Administrators group as it is, with the plan's creations and disables). After
  `applyPeople`, each user updated whose password, e-mail or disabled flag changed has
  `security_stamp` renewed (a `UserRepository.renewSecurityStamp`). Refused outright where
  `usersManaged` or `groupsManaged` (stories 404, 405).
- **Runs:** kind `users`, added to `PEOPLE_RUN_KINDS`, so `site runs` and Changes leave them
  out; `site revert` and the remote's run revert refuse one (`users-run`).
- **Remote:** `users-file/export` under `PullFull`; `import`, `runs` and `runs/{id}/revert`
  for a principal with `isAdmin`, never a CI one, remote access `all`; capability
  `users-file`. Locally the importer is no user (the operator's shell), so only the
  administrator guard applies there.
- **CLI and host:** `users export`, `import`, `runs`, `revert` with `--profile`, beside the
  existing `users` commands; `usersExport`, `usersImport`, `usersRuns`, `usersRevert` on
  `@crombolo/crombolo/host`.
- **Tests:** `tests/users-file.test.ts` on both dialects: export, narrowing, anonymising,
  create-only and `--update`, existing groups kept, the clash with the seeded
  administrator, both lock-out guards, sessions ended, runs, revert and the remote routes;
  `tests/members-file.test.ts` still passing on the shared module.

## Acceptance criteria

- [x] `users export` writes a sealed file of user groups and users, with password hashes
      only under `--with-passwords`, and refuses without a passphrase.
- [x] A users file carrying anything else is refused by `users import`; every other import
      refuses a users file.
- [x] `users import` with no mode reports and changes nothing; applied, users, their groups
      and memberships arrive under the same keys, and a group this site lacks arrives with
      its permissions.
- [x] `--group` and `--anonymise` behave as 477's; `users runs` and `users revert` as
      `members runs` and `members revert`.
- [x] Refused where users or user groups are managed outside the site.
- [x] The user running it is never changed; an import leaving no enabled administrator is
      refused before anything is written.
- [x] An existing user group keeps its rights under `--update`.
- [x] A user whose login or e-mail the seeded administrator has is a clash, not adopted.
- [x] A user whose password, e-mail or disabled flag the import changed is signed out.
- [x] Over `--profile`: export needs full-pull; import needs an administrator and remote
      access `all`; a CI or API-client token is refused.
- [x] `content-transfer.md`, `remote-protocol.md`, the CLI reference and the release notes
      are updated.
- [x] Tests on both dialects.

## Built

- **One people-file module** (`packages/server/src/people-file.ts`): writing, reading,
  the run, the audit, runs and revert for either kind; 477's `members-file.ts` now sits on
  it. `packages/transfer/src/members-file.ts` became `people-file.ts`, with
  `usersFilePeople` (`--group` by alias, passwords only when asked, anonymised from the key)
  and `notAPeopleFile(kind)`.
- **The type:** `BundleType` gains `users`; `readBundle` refuses a members or users file
  unless asked for that kind.
- **Applying** (`packages/server/src/users-file.ts`): `planPeople`'s `createOnly` covers
  users. The importer, when given, is left as they are (`importer-kept`); an import leaving no
  enabled user in Administrators is `no-administrator`, before anything is written. A user
  whose password, e-mail or disabled flag changed has `UserRepository.renewSecurityStamp` and
  `AuthStore.endAllSessionsForUser`. Refused where `usersManaged` or `groupsManaged`.
- **Runs:** kind `users`, in `PEOPLE_RUN_KINDS`; `site revert` and the remote's run revert
  refuse one (`users-run`).
- **Remote:** `remote-members-file.ts` serves `members-file/` and `users-file/`. A users
  file is exported, imported, listed and reverted by an administrator, never a CI token; the
  importer is the person signed in. Planning 478 moved a members file's export from full-pull
  to Pull, here, as 478 retires full-pull.
- **CLI and host:** `users export`, `import`, `runs`, `revert` with `--profile`
  (`support/people-file.ts`, renamed from `members-file.ts`); `usersExport`, `usersImport`,
  `usersRuns`, `usersRevert` on `@crombolo/crombolo/host`.
- **Tests:** `tests/users-file.test.ts` (8, both dialects); `members-file.test.ts` passing on
  the shared module; the discovery list, API snapshot and CLI spec updated.
- **Docs:** `content-transfer.md` ("A users file"), `remote-protocol.md`, `api.md`, the CLI
  reference, release notes.
- Full suites: SQLite and Postgres green but for the snapshot and spec, since regenerated,
  and a Postgres hook timeout under load that passes alone.
