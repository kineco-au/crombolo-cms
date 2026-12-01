# 155 — Members out and in

**Abandoned (2026-12-02):** superseded by 477, *Members move in a file of their own*, which
moves members between sites with their groups and, when asked, their sign-ins, and by 478,
which takes members and users out of the site file. Not carried over: the CSV for other
systems, and the two privacy commands (`members show --out` for a subject access request,
`members erase`). Each is a story of its own if still wanted.

**Epic:** P — The command line · **Priority:** could · **Size:** M
**Depends on:** —

## Story

As a site owner, I want to export and import members as a spreadsheet, and to
answer a person's request for their data or for its erasure, so that member data
can move between systems and privacy requests take minutes.

## Context

The Management API's `member` and `member-group` areas work one member at a
time. Bundles and `export --site --with-members` carry members, always
encrypted, but only between crombolo sites. A newsletter platform, a CRM or a
regulator wants a CSV. Member types are files (`schema/`), so a member's
properties are known in advance.

## Acceptance criteria

- [ ] `crombolo members export --out <file.csv> [--group <alias>]`, with one
      column per member-type property; the file holds personal data, so the
      command warns before it writes
- [ ] `crombolo members import <file.csv> --type <alias>` creates or updates
      members by e-mail. Passwords are never imported: new members get a reset
      link instead
- [ ] `crombolo members show <email> --out <file.json>` writes everything held
      about one person, for a subject access request
- [ ] `crombolo members erase <email>` removes the member, scrubs their name
      from the audit log, and asks for confirmation, or `--yes`
- [ ] A reset link is never sent to a member with no password: they sign in
      only through a provider (story 035)
- [ ] Imports are idempotent and support `--dry-run`
- [ ] Each command writes an audit entry, naming the member but not their data
- [ ] Tests on SQLite and Postgres
