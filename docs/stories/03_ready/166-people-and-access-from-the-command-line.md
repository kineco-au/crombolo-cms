# 166 — People and access from the command line, without gaps

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** —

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
| A user's own start pages, for content and media | Only a group's can be set |
| A group's permissions on one page | Set in the back office |
| A member group renamed | It is made again and its members moved |
| API clients listed, added and removed | `api-client rotate` alone, for one that exists |

## Acceptance criteria

- [ ] `crombolo users new <email> --name --group` makes a user who can sign in at once. The password is asked for, or read with
      `--password-stdin`; it is never an argument, and the site's password rules hold.
- [ ] `crombolo users invite` takes `--profile`.
- [ ] `crombolo users update` takes `--start-at` and `--media-start-at`, and a way to go back to the groups' own.
      `users show` says where each comes from.
- [ ] `crombolo users groups` sets, shows and clears a group's permissions on a page.
- [ ] `crombolo members groups rename <name> <new name>` keeps its members, and the pages whose access names it.
- [ ] `crombolo api-client list`, `new <id> --group` and `remove <id>`. `new` prints the secret once, and nothing else does.
- [ ] Each takes `--profile`, `--dry-run` where it changes something, and `-o json`, and writes an audit entry.
- [ ] Each needs the rights the back office asks for, and can't give anyone more than the person running it may give.
- [ ] The last administrator can't lose the rights by any of them, as now.
- [ ] Each is run by a test, on SQLite and Postgres. `docs/permissions.md` and the release notes say so.
