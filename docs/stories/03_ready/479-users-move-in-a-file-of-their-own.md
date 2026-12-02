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
- **The seeded administrator** `crombolo start` makes on a new database is taken over by an
  imported user with the same key, login or e-mail, as a site import does today.

## Acceptance criteria

- [ ] `users export` writes a sealed file of user groups and users, with password hashes
      only under `--with-passwords`, and refuses without a passphrase.
- [ ] A users file carrying anything else is refused by `users import`; every other import
      refuses a users file.
- [ ] `users import` with no mode reports and changes nothing; applied, users, their groups
      and memberships arrive under the same keys, and a group this site lacks arrives with
      its permissions.
- [ ] `--group` and `--anonymise` behave as 477's; `users runs` and `users revert` as
      `members runs` and `members revert`.
- [ ] Refused where users or user groups are managed outside the site.
- [ ] Over `--profile`: export needs full-pull; import needs an administrator and remote
      access `all`; a CI or API-client token is refused.
- [ ] `content-transfer.md`, `remote-protocol.md`, the CLI reference and the release notes
      are updated.
- [ ] Tests on both dialects.
