# 478 — A site file carries no members or users

**Epic:** K — Moving content · **Priority:** should · **Size:** L
**Depends on:** 104, 105, 477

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

With members and users moving in files of their own (story 477), the site file no longer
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
- **A file written before this change is still read.** If it carries people they are left
  out, and the check and the import say so by count. It needs its passphrase only where its
  content is sealed.
- **Who may see a page still travels** (story 460): a rule names its groups by name, and a
  group this site lacks is said, as now.
- **A site's own data** (`--with-site-data`) is unchanged, and still sealed.
- **For a host program:** `withMembers`, `withUsers` and `excludePeople` leave the options
  of the export and import functions.

## Open points for review

- **User groups.** They leave with users, though a group's permissions are closer to
  configuration than to a person. A site that wants them the same everywhere has a group's
  definition managed from outside the site; say if a file should still carry them.
- **Cloning a site with its people** becomes three files and three commands: the site file,
  then the members and users files (story 477), each with its own import.
- **How long an older file's people are tolerated** before such a file is refused outright.

## Acceptance criteria

- [ ] `site export` has no flag that writes people, and no file it writes holds any.
- [ ] No import, apply or replace, in any mode, adds, changes or removes a member, a user or
      a group of either, from a file written now or before.
- [ ] A file written before this change that carries people is applied without them, and
      the check and the result say how many were left out.
- [ ] `--replace-all` works from a file with no administrator and leaves this site's people
      as they were.
- [ ] The flags, findings and refusals listed above are gone from the commands, the host
      functions and the docs.
- [ ] A page's visibility rule still arrives, and a group this site lacks is still said.
- [ ] The release notes call it a breaking change and say how members and users move now (story 477).
- [ ] `content-transfer.md`, `bundles.md` and the CLI reference are updated.
- [ ] Tests on both dialects.
