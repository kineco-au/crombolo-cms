# 166 — People and access from the command line, without gaps

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** M · **Release:** 0.115.0
**Depends on:** 850

## Story

As someone who sets up and looks after sites from the command line, I want to do there what the back office does for users,
groups and API clients, so that an environment is ready without anybody signing in to finish it.

## Context

Rewritten 2026-12-26. It first covered all of people and access, and most of that has been built since: `crombolo users`
lists, invites, updates, disables and removes, `crombolo users groups` makes and changes groups, `crombolo members` does the
same for members, and `crombolo content access` protects a page.

**Decided** (2026-12-26): users, members and member groups stay in each environment's database, and no more of this goes in
files (story `162`, abandoned). What is left is what only the back office can do:

| Missing | Today |
|---|---|
| A user who can sign in at once | `users invite` prints a link they must open |
| An invitation on a live site | `users invite` has no `--profile` |
| A group's permissions on one page | Set in the back office |
| A member group renamed | In the back office, once story `850` makes it safe |
| API clients listed, added and removed | `api-client rotate` alone, for one that exists |

**Decided as it was planned** (2026-12-26):

- A user has no start pages of their own, only their groups' (story `339`), so there is nothing to set.
- A group's permissions on a page, not on single fields, which stay in the back office.
- Removing an API client's last id and secret disables its account, which stays for the audit log.
- Passwords are given as `members new` takes them.

## Acceptance criteria

- [ ] `crombolo users new <email> --name --group` makes a user who can sign in at once. `--password` makes a password and
      prints it once, `--stdin` reads one; it is never an argument, and the site's password rules hold.
- [ ] `crombolo users invite` takes `--profile`.
- [ ] `crombolo users groups access show|set|clear <group> <page>`: what the group may do on that page and those below, in
      place of what it may do elsewhere. `set` takes the whole list.
- [ ] `crombolo members groups rename <name> <new name>` keeps its members, and the pages whose access names it.
- [ ] `crombolo api-client list`, `new <id> --group` and `remove <id>`, and `rotate` with `--profile`. `new` and `rotate` print
      the secret once, and nothing else does. `remove` is refused while the site's settings use the client.
- [ ] Each takes `--profile`, `--dry-run` where it changes something, and `-o json`, and writes an audit entry.
- [ ] Each needs the rights the back office asks for, and can't give anyone more than the person running it may give.
- [ ] A CI job is refused on a live site, as for users now, and an older live site says it needs a newer crombolo.
- [ ] The last administrator can't lose the rights by any of them, as now.
- [ ] Each is run by a test, on SQLite and Postgres. `docs/permissions.md` and the release notes say so.

## Implementation

- **A user made or invited** goes through `createWithSignIn` on the user port (`adapters/users.ts`): the back office's own
  create or invite, then story `857`'s check on the person it made, in one transaction. Refused, nobody is left behind and
  the attempt is in the audit log. A dry run does the same and undoes it.
- **An invitation's link is printed**, so whoever invites could use it: `users invite` now needs everything the person would
  have, here and with `--profile`. The back office's e-mailed invitation still goes by who owns the group.
- **`users new` with no password** is refused unless the site has an identity provider for its back office.
- **A group on a page** (`group-page-access.ts`) is saved through the group screen's save, for administrators alone. It
  takes the permissions of a page, not those on single fields. Saving a group from the command line used to lose its
  exceptions on Library items; `groupInput` keeps them, for `users groups update` too.
- **API clients** (`api-clients.ts`) are the service accounts screen's, under its rules, with no way past a client the
  settings use. `CROMBOLO_API_CLIENT_ID`'s is one of those, as a start would make it again. An account kept after its client
  was removed keeps its login, so a start that makes the same client again gives the new account another.
- **A member group** is renamed by story `850`'s `renameGroup`. Where the site holding the members would leave its own pages
  behind, it asks first.
- **Secrets and passwords** are alone on stdout, their words on stderr; `api-client rotate` printed both on stdout before.
  Over the remote protocol what is shown once is answered `no-store`.
- **A sign-in exchanged from another service** (story `364`) may make none of what signs in, as in the Management API.
- **Gaps:** on a live site a wrong value ends with the exit code for refused (8), not usage (2), as every hosted command
  does. The tests ran on SQLite; Postgres is CI's.
