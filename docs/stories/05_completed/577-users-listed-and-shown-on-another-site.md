# 577 — Users listed and shown on another site

**Epic:** P — The command line · **Priority:** should · **Size:** M
**Depends on:** 352, 356

## Story

As an administrator, I want `users list` and a new `users show` to take `--profile`, as
`members list` and `members show` do, so that I can see a remote site's back-office users from
the command line without signing in to its back office.

## Context

Story 356 put users in the remote protocol (the `users` capability), but only to change them:

- `users update`, `users remove`, `users sessions` and `users groups update` take `--profile`.
- `users list` doesn't. It reads only the local database (`packages/cli/src/commands/users/list.ts`).
- There is no `users show`.
- The protocol answers one user, `GET <api>/environments/{id}/users?find=<who>` or
  `users/{who}`, but nothing but `support/users.ts` calls it, and only to resolve who a
  change is for. It has no route that lists users.

Members are complete. `members list` and `members show` take `--profile`, and the protocol lists
members with `GET …/members[?group=&type=&find=&skip=&take=]`. So someone looking after a site
remotely can list its members but not its users. The only way to read a user's details remotely
is an update that changes nothing, which still answers `{ user, changed }`.

## Who may read

The Users section, as in the back office, and nothing stricter. Remote reads use the same
rule as the back office's Users section and the existing `users/{who}`:

- **The Users section.** In a default install only administrators have it, and anyone it's given
  to already sees the full list in the Users section. An "administrators only" rule here would
  be a second permission model for the same data, one in the browser and another on the command
  line, and would protect nothing the back office doesn't already show.
- **A person, never CI.** 403 `ci-cannot-change-people`, as for the other `users` routes. The
  name is unchanged, so a client keeps handling one code.
- **Another person's sign-ins stay an administrator's,** as they are now. Neither a list nor
  `show` answers sign-ins.
- **The remote access level:** `read` is enough, since nothing is changed.

## Decisions

- **Who may read:** the Users section, as in the back office (chosen in planning, over
  administrators only).
- **Text search:** `search=`, with `find=` kept for one user.
- **Discovery:** the capability `users-list`.

## Plan

- **Protocol:**
  - `GET <api>/environments/{id}/users[?group=&search=&state=&skip=&take=]` answers
    `{ items, total }`, ordered by name, in the user shape `users/{who}` already answers.
  - It answers through `ports.users.filter(principal, …)`, the back office's own user search,
    which already filters by text, group keys and states and checks the Users section. `group`
    is a group's alias, made a key on the site, and an unknown one is 404 `not-found`. `state`
    is one of `Active`, `Disabled`, `LockedOut`, `Invited` and `Inactive`, and may be repeated.
    `skip` and `take` are read as the members list reads them.
  - The path is free: `GET …/users` with neither a key nor `find` answers 400 today
    ("Name the user with ?find="), so a list there changes nothing a client sends.
  - `find` keeps its meaning: one user, by key, e-mail address or username, as
    `support/users.ts` uses it now. A list's text search is `search=`, never `find=`. This
    differs from members, where `find` is the text search, but `users list --find` on the
    command line still matches `members list --find`, and maps to `search=`.
  - The list's Users section check is the port's own, as `findUser` gets it from
    `ports.users.get`: no check of its own.
  - The protocol's user shape (`UserSummary`: `key`, `lastSignIn`) and the local list's
    (`id`, `lastLoginDate`, `kind`, `failedLoginAttempts`) differ. The shape gains `kind`
    and `failedLoginAttempts`, and the command maps the rest, so `--fields` and `-o json`
    are the same locally and remotely. The protocol's names stay as they are.
- **Discovery:** a site that answers the list adds the capability `users-list` beside
  `users`. A newer CLI against an older site would otherwise get that 400, so it checks the
  capability first and says the site needs a newer crombolo, as `hostedUsers` already does
  for `users`. `users show` needs only `users`, since `?find=` already answers it.
- **CLI:**
  - `users list` takes `--profile`, `--group`, `--find` and `--state` (repeatable, its
    values offered), as `members list` does. Today it pages and nothing more: locally it
    moves from `people.users.list` to `people.users.filter`, so both ask the same question.
  - `UserSite` in `support/users.ts` gains `list(filter)`, locally through the port and
    remotely through `users?…`, each answering one row shape the command prints.
  - `users show <who>` gives one user, by key, e-mail address or username, locally or with
    `--profile`: the row's fields one to a line, and `-o json` the same row. It needs the
    Users section, as the list does.
  - Both go through `support/users.ts`, which already opens a local site or a hosted one.
- **Conformance:** `packages/remote-conformance` checks the list and `show` where the site
  advertises them, including the refusals below.
- **Docs:** `docs/remote-protocol.md` ("Users") and the CLI reference (`bun run cli:spec`,
  `bun run build:template`), and a release-notes bullet.
- **Tests:**
  - the routes, beside story 356's: the list, its filters and paging, `find=` unchanged, a
    person without the section, CI, an unknown group, and access level `read`
  - the command line against a local site and through `--profile`, as `members list`'s
    tests do, and an older site without `users-list`
  - both dialects, since the list reads the data layer through the filter

## Acceptance criteria

- [x] `users list --profile <name>` lists a remote site's users with the same fields as locally,
      paged, and filtered by group, text and state.
- [x] `users show <who>`, locally and with `--profile`, gives one user by key, e-mail address or
      username, and an unknown one is 404 `not-found`.
- [x] A person without the Users section is refused (403 `forbidden`) and CI is refused
      (403 `ci-cannot-change-people`). Neither answers sign-ins.
- [x] The list and `show` answer at remote access `read`.
- [x] An older site without `users-list` is told apart in discovery, and `users list
      --profile` says it needs upgrading rather than failing on the call. `users show` works
      against any site with `users`.
- [x] `GET …/users?find=<who>` still answers one user exactly as today, and a list's text
      search is `search=`.
- [x] `packages/remote-conformance` checks the routes and their refusals, and
      `docs/remote-protocol.md` and the CLI reference describe them. Green on SQLite and
      Postgres.

## Built

- **Server:** `listUsers(ports, principal, filter)` in `packages/server/src/user-admin.ts`,
  over the Users section's own search (`ports.users.filter`), ordered by name; `group` by
  alias or name, `states` from `USER_STATES`. `UserSummary` gains `kind` and
  `failedLoginAttempts`. `GET …/users` with neither a key nor `find` lists (`search`,
  `group`, `state`, `skip`, `take` up to 500); the capability `users-list` beside `users`.
- **CLI:** `users list` goes through `withUsers` (`--group`, `--find`, `--state`,
  `--profile`), here as the reading principal; `users show <who>`; both print one row
  shape (`userRow`). The hosted site's refusal now says "to look after its users", and a site
  with `users` but not `users-list` is told it needs a newer crombolo to list them.
- **Conformance:** a `users-list` check (paging, order, a state, an unknown state).
- **Changes from the plan:** a group is also found by its name; the list's order moves
  from username to name locally too.
- **Tests:** `tests/users-cli.test.ts`, here and with `--profile`, CI refused on the list,
  and older sites, on SQLite and Postgres.

