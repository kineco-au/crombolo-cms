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
- **A pull carries no people, and brings content as it is.** The file is always sealed under
  a passphrase, so by default a pull's content, dictionary and site data are what the site
  holds; `--anonymised` asks for them anonymised, as a plain pull is today. Either needs only
  the Pull permission. `--full` goes, as do the remote protocol's `full` (an older client that
  sends `full: false` still gets the anonymised copy it asked for) and the anonymised
  placeholders a pull wrote for members. A pulled site's member references (member pickers, a
  media item's creator, a protected page's usernames) point at nobody until its members are
  fetched with `members export --profile`, and the docs say so.
- **The full-pull permission is retired.** Nothing is left for it to guard: a members file is
  exported over the remote under Pull, and a users file by an administrator, as one is
  imported (this part done in 479). The verb leaves `RemotePermissions`, its words, the CI
  trust rules and discovery's `may.pullFull`; a group still naming it holds a verb that
  grants nothing.
- **Who may see a page still travels** (story 460): a rule names its groups by name, and a
  group this site lacks is said, as now.
- **A site's own data** (`--with-site-data`) is unchanged, and still sealed.
- **For a host program:** `withMembers`, `withUsers` and `excludePeople` leave the options
  of the export and import functions.

## Decided (planning, 2026-12-02)

- **User groups** leave the site file with users, and travel in story 479's users file.
- **Pull carries no people,** and `--full` goes. Fetching them is a separate, deliberate
  step with 477's and 479's commands; a pulled copy has dangling member references until then.
- **Pull brings content as it is by default,** sealed, with `--anonymised` for the anonymised
  copy; both under Pull.
- **The full-pull permission is retired;** members export over the remote needs Pull, users
  export an administrator.
- **An older file with people is refused outright** from this story on, not tolerated with
  a count, and there is no way to split its people out: they are exported again from their
  source site. The release notes say so plainly.
- **Cloning a site with its people** is three files and three commands: the site file, then
  the members and users files (stories 477 and 479), each with its own import.
- **Story 100's anonymised clone** is then a pull plus 477's `--anonymise` exports, since a
  pull no longer anonymises people itself.

## Plan (2026-12-02)

- **Writing:** `exportSite` and `site export` lose `withMembers`/`withUsers`; `planBundle`
  (`packages/transfer/src/write.ts`) refuses `people` unless the bundle type is `members` or
  `users`; `sanitise` loses its people half. `BUNDLE_FORMAT_VERSION` goes to 9.
- **Reading:** `readBundle` refuses a site or extension bundle whose manifest has a `people`
  block, whatever its version, saying to export the site again and move people with
  `members export` / `users export`. `checkBundle` loses people planning for site files and the
  `excludePeople`, `usersManaged`, `groupsManaged` and `membersElsewhere` options with their
  findings; `peopleExcluded` goes from the check's result.
- **Replace:** `--replace-all` loses `prunePeople` and `carriesAdministrator`, and the replace
  summary its people counts. `start --bundle` no longer adopts the seeded administrator
  (`adoptUsers` in `serve.ts`): a site starts with it, and its users come by `users import`.
- **Pull:** `pullWork` (`remote.ts`) exports with `anonymise: options.anonymised`, never
  people; `startPull` reads `anonymised`, or a legacy `full: false` as anonymised, under Pull
  alone; `crombolo pull` gains `--anonymised` and loses `--full`; the conformance suite
  (`packages/remote-conformance`) follows.
- **Permission:** `RemotePermissions.PullFull` and its words in `permission-names.ts`, the
  back-office plugin's group and CI wording, `trust.ts`'s `pull-full` and discovery's
  `pullFull` go.
- **Tests:** the files that pass `withMembers`, `withUsers`, `excludePeople` or `full` (about
  ten) move to 477's and 479's files or lose those cases; new cases for an older file with
  people refused, a default pull carrying real content and an `--anonymised` one not.
- **Docs:** `content-transfer.md` ("People" becomes a pointer to the members and users
  files), `bundles.md`, `remote-protocol.md` ("Pulling", the permission table), the CLI
  reference; release notes as a breaking change.

## Acceptance criteria

- [ ] `site export` has no flag that writes people, and no file it writes holds any.
- [ ] No import, apply or replace, in any mode, adds, changes or removes a member, a user or
      a group of either, from a file written now or before.
- [ ] A file written before this change that carries people is refused by every import,
      apply and replace, before anything is written, saying how to move people now; one
      that carries none is applied as before.
- [ ] `pull` has no `--full` and carries no people; by default it brings content as it is,
      sealed, and `--anonymised` anonymises it; both need only Pull; an older client's
      `full: false` still gets the anonymised copy.
- [ ] The full-pull permission is gone from the code, the back office's words, CI trust rules
      and discovery.
- [ ] `--replace-all` works from a file with no administrator and leaves this site's people
      as they were.
- [ ] The flags, findings and refusals listed above are gone from the commands, the host
      functions and the docs.
- [ ] A page's visibility rule still arrives, and a group this site lacks is still said.
- [ ] The release notes call it a breaking change and say how members and users move now (stories 477 and 479).
- [ ] `content-transfer.md`, `bundles.md`, `remote-protocol.md` and the CLI reference are
      updated.
- [ ] Tests on both dialects.
