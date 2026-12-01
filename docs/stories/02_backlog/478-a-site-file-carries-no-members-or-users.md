# 478 — A site file carries no members or users

**Epic:** K — Moving content · **Priority:** should · **Size:** L
**Depends on:** 104, 105, 477, 479

## Story

As someone applying a site file, I want it to hold content and metadata and never people,
so that applying one can never add, change or remove who may sign in.

## Context

**A breaking change to the package format and to the commands around it.**

A site file can carry members, users and their groups, sealed (story 104,
`--with-members`, `--with-users`), and an import applies them. `--replace-all` goes
further: it deletes the people the file lacks, and so insists the file carries an
administrator. That makes every site file a possible way to plant an administrator or a
member with a known password, held off only by the passphrase and by whoever checks the
file first.

It has also needed a growing set of exceptions for sites whose people come from somewhere
else: `--exclude-people`, and the refusals `users-managed`, `groups-managed` and
`members-elsewhere`. Each is a site saying "not from a file".

With members and users moving in files of their own (stories 477 and 479), the site file no longer
needs to carry anyone.

## The design

- **Nothing about people is written.** `site export` loses `--with-members` and
  `--with-users`. The package has no `people/` and its manifest no people block. The
  format's version moves on.
- **Nothing about people is read.** An import, an apply and a replace leave this site's
  members, users and their groups exactly as they are, in every mode.
- **`--replace-all` no longer touches people,** and no longer asks that the file carries an
  administrator. It differs from `--replace` only in deleting, rather than recycling, the
  content and media the file lacks.
- **`--exclude-people` goes,** with `peopleExcluded`, the `person-conflict` finding in a site
  import, and the refusals `users-managed`, `groups-managed` and `members-elsewhere`.
  Nothing is left for them to refuse.
- **A file written before this change that carries people is refused,** by every import,
  apply and replace, before anything is written: it says the file carries people, which a
  site file no longer may, and to export the site again and move its people with stories 477 and 479's
  files. A file written before that carries no people is read as before. There is no tool
  that splits an old file's people out.
- **A pull carries no people.** `crombolo pull` loses `--full`, and the remote protocol's
  pull loses `full` and the anonymised placeholders a pull wrote for members; discovery no
  longer offers `pullFull`. The full-pull permission stays: it guards `members export` and
  `users export` over the remote protocol (stories 477 and 479). A pulled site's member references
  (member pickers, a media item's creator, a protected page's usernames) point at nobody
  until its members are fetched with `members export --profile`, and the docs say so.
- **Who may see a page still travels** (story 460): a rule names its groups by name, and a
  group this site lacks is said, as now.
- **A site's own data** (`--with-site-data`) is unchanged, and still sealed.
- **For a host program:** `withMembers`, `withUsers` and `excludePeople` leave the options
  of the export and import functions.

## Decided (planning, 2026-12-02)

- **User groups** leave the site file with users, and travel in story 479's users file.
- **Pull carries no people,** and `--full` goes. Fetching them is a separate, deliberate
  step with 477's and 479's commands; a pulled copy has dangling member references until then.
- **An older file with people is refused outright** from this story on, not tolerated with
  a count, and there is no way to split its people out: they are exported again from their
  source site. The release notes say so plainly.
- **Cloning a site with its people** is three files and three commands: the site file, then
  the members and users files (stories 477 and 479), each with its own import.
- **Story 100's anonymised clone** is then a pull plus 477's `--anonymise` exports, since a
  pull no longer anonymises people itself.

## Acceptance criteria

- [ ] `site export` has no flag that writes people, and no file it writes holds any.
- [ ] No import, apply or replace, in any mode, adds, changes or removes a member, a user or
      a group of either, from a file written now or before.
- [ ] A file written before this change that carries people is refused by every import,
      apply and replace, before anything is written, saying how to move people now; one
      that carries none is applied as before.
- [ ] `pull` has no `--full`, carries no people from a hosted or a local site, and the
      remote protocol's pull has no `full`; the full-pull permission still guards 477's and 479's
      exports.
- [ ] `--replace-all` works from a file with no administrator and leaves this site's people
      as they were.
- [ ] The flags, findings and refusals listed above are gone from the commands, the host
      functions and the docs.
- [ ] A page's visibility rule still arrives, and a group this site lacks is still said.
- [ ] The release notes call it a breaking change and say how members and users move now (stories 477 and 479).
- [ ] `content-transfer.md`, `bundles.md`, `remote-protocol.md` and the CLI reference are
      updated.
- [ ] Tests on both dialects.
