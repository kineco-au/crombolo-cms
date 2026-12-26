# 855 — Data is Custom tables, and hides personal details everywhere

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.114.0
**Depends on:** —

## Story

As an administrator, I want a permission whose name says what it opens, and personal details in the site's own tables shown
only to people I chose, so that nobody reads customers' details without my knowing.

## Context

*Data* (story `549`) lists the rows the site's own code and its extensions keep, such as orders or bookings, to read only. Its
name says little beside *Data types*, *Data Transfer* and the *Sensitive data* group.

Its toggle, *See hidden columns*, is for the columns the site's `anonymise` rules name. Found on 2026-12-26 by reading, not
tried: **they are hidden only when a live site is looked at from another copy.** In a site's own back office every column is
shown to anyone with *Data*, the toggle off, and nothing is recorded: `data-api.ts` asks as `{ live: false, sensitive: true }`,
and `tableView` in `site-tables.ts` then hides nothing. On the live site itself that is its visitors' details.

**Decided** (2026-12-26):

- It is called **Custom tables**, the permission and the section, and the toggle **See personal details**.
- Personal details are hidden on every side from whoever may not see them.
- A table with no rule keeps showing its rows in the site's own back office. From another copy it shows its count, as now.

## Plan

1. The fix, first, with a test that fails without it: the person's own right in place of `sensitive: true`.
2. The names: labels, addresses, areas, verb and audit action, the old ones read through `renamed-names.ts`.
3. The migration that rewrites groups, with its undo in every test that rewinds.

## Acceptance criteria

- [x] In a site's own back office, a column the rules name says *Hidden* to someone without *See personal details*, and can't be
      sorted or filtered by. Its value is not in what the server sends.
- [x] Shown to someone who may see it, that is in the audit log, as it is on a live site looked at from another copy.
- [x] Administrators and the *Sensitive data* group see them, as now. A table with no rule is unchanged on both sides.
- [x] The permission and the section are *Custom tables*: "Rows kept by the site's own code and its extensions, such as orders or
      bookings. To read only." The toggle is *See personal details*. Story `853` marks the permission as for trusted people.
- [x] `data` is `tables`, `data:sensitive` is `tables:personal`, and `section/data` opens the new address. The old names are read
      until 1.0, with their old meaning, in a group file, a bundle, a command, an extension and an address.
- [x] `crombolo users groups sections` and the permissions list give the new names. No new command: it adds
      no operation.
- [ ] The migration gives and takes no permission. A server and a live site on the release before still work beside one on this.
- [x] The release notes say, under *Security*, who could see what, and that someone who relied on it needs the toggle.
- [x] `docs/data-model.md`, `configuration.md`, `permissions.md` and `backoffice-hosting.md` follow.
- [ ] Tested on SQLite and Postgres.

## Implementation

- **The fix:** `data-api.ts` asks as the person, and `tableView` (`packages/server/src/site-tables.ts`) hides what the rules name on
  either side. `recordShown` audits a read that shows it, on both. Where the hidden column is the key, ties fall by what is shown.
- **Also leaking, found while building:** a made-here table's rows travel in a change as a file, and its whole text was shown to
  anyone with *Site* in *Changes*, a workspace's differences and conflicts, and the same over the remote protocol.
  `packages/server/src/personal-details.ts` hides them in every JSON answer of the changes, workspaces, releases and publishing
  routes, or audits them as shown. Someone they are hidden from may not answer a conflict in them with a text.
- **The names** are in `packages/core/src/renamed-names.ts`. `hashBeforeTables` keeps a site's definitions at their version. The old
  address is moved by `movedPath` as the back office loads.
- **Kept as they were,** so a site on an earlier release works on either side: the routes `data/…` and `live/data/…`, the capability
  `site-tables` and the header `Crombolo-Sensitive`.
- **Migration 173** (`packages/data/src/schema/table-names.ts`) writes each new name beside the old, as 165 does.

Not ticked:

- **The release before beside this one:** the migration is tested to give and take nothing and to leave the old names there. Running
  0.113 beside it is for CI's `beside` jobs.
- **Postgres** is CI's.
