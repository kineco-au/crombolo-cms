# 477 — Members move in a file of their own

**Epic:** P — The command line · **Priority:** should · **Size:** L
**Depends on:** 104, 388, 432, 444

## Story

As someone moving a site's members to another site, I want them in a file of their own,
written and applied by commands that do nothing else, so that moving people is always a
deliberate act, separate from moving the site.

## Context

Members travel today inside the site file (story 104): `site export --with-members` seals
member groups and members into `people/`, and any import of that file applies them. That
ties two things together that have different owners and different risks:

- **A site file is content and metadata.** It is applied often, by pipelines, and to sites
  that keep no members of their own (story 444) or take no people from a file at all. Each of
  those cases has needed a flag or a refusal (`--exclude-people`, `members-elsewhere`).
- **People are personal data and credentials.** A file that can create people is a way into
  a site for whoever gets one applied.

This story gives members their own route, and story 479 gives users theirs. Story 478 then
takes people out of the site file.
It replaces 155, which proposed a CSV without passwords or groups.

## The design

- **One sealed file, in the site file's format.** `crombolo members export --out <file>`
  writes a package as a site file is written (story 104): a readable manifest and a sealed
  `people/` section, marked as a members file. It holds member groups and members: key,
  e-mail, username, name, member type by alias, property values, approved and locked-out,
  the groups each is in, and the provider sign-in links story 432 carries. It is always
  sealed, and the export refuses without a passphrase. The manifest counts what it holds and
  names nobody. The sealing, the people import, its findings, `--resolve` and runs are the
  site file's own, reused.
- **Members and their groups only.** A members file that carries anything else (content,
  media, schema, code, site data, users or user groups) is invalid, and `members import`
  refuses it before anything is written. A site import refuses a members file.
- **Passwords only when asked.** Password hashes are written only with `--with-passwords`.
  Without it a new member arrives with no password and signs in through a provider or
  resets it; the result counts them. This differs from `site export --with-members`, which
  always carries them.
- **A file never takes a password away.** A member here keeps their password, in whatever
  form it is stored, when the file has none for them. Today `applyPeople` keeps only an
  argon2id hash and otherwise takes the file's, so a member still on a hash imported from
  elsewhere loses it to a file without one; that is fixed for every import of people.
- **Reset links when asked.** `--send-reset` e-mails each new member who arrived without a
  password a "Set your password" link, through the site's own reset (`member-reset.ts`). It
  needs the site's mail set up, is refused with `--dry-run`, and is audited by count.
- **Applied by one command.** `crombolo members import <file>` is the only thing that reads
  it. No site import, site apply, extension install or change ever does.
- **Creates, and updates only when asked.** By default an import only adds: a member whose
  key is here already is left exactly as it is and counted, and a new member may join a
  group that exists here. `--update` lets a member with the same key take the file's
  details and memberships, as a site import does today.
- **The rules people already follow** (`content-transfer.md`, "People") are kept otherwise:
  the same key is the same person; a different key whose e-mail or username is taken here
  is a `person-conflict`, answered with `skip`, or with `take-bundle` only under `--update`,
  since that changes the person here; a group is matched by key, then by name. Keys are
  kept, so a page's member picker still points at its member.
- **Applied, or checked with `--dry-run`,** as `site apply`, `media import` and `dictionary
  import` are: `--dry-run` says what it would add, change and leave, and writes nothing.
  Either way the check runs first, and anything blocking stops the import before a write.
- **A member type this site lacks refuses the whole file:** the check names each missing
  type and how many members use it, and nothing is written until the type exists here.
- **Narrowing.** `--group <name>` (repeatable) carries those groups, their members, and
  each member's memberships of those groups only. At the destination a member already
  there keeps the other groups they are in.
- **Anonymised.** `--anonymise` replaces each member's e-mail, username and name with
  made-up ones, stable per member; carries no provider sign-in links; clears the values of
  properties the member type marks `sensitive`; and is refused with `--with-passwords`.
  Keys, groups and memberships are kept, so member pickers and page access still work.
- **Where members are held elsewhere** (story 444) both commands refuse and name the site
  that holds them: the file is written and applied there.
- **On a site locked for content** (story 388) both commands work: members are not content.
- **Its own runs.** `crombolo members runs` lists members imports (id, when, file, how
  many people, who ran it, status), and `crombolo members revert <run>` undoes one. They are
  not listed by `site runs`, and `site revert` refuses one.
- **Undone as people are today:** the members and groups the import created are removed,
  members first. Those it changed keep the file's details, reported as `person-kept`: people
  have no history, and a snapshot would keep credentials in the run.
- **For a host program:** export and import are functions of the host entry, as the site
  commands are.
- **On a hosted site, over the remote protocol.** Each command takes `--profile <site>`:
  - **Export** needs the full-pull permission, which already guards people leaving a site.
  - **Import** needs a permission of its own, *Import members*, and remote access `all`. A
    protected site asks nothing more: no protected-push permission and no approval, which
    guard content pushes.
  - **Only a person signed in** may import over HTTP: a CI or API-client token is refused,
    so a pipeline's token cannot plant people.
  - The remote's discovery says which of these it offers; `pull --full` keeps working
    until story 478 removes people from the site file.
- **A documented format,** so a tool that migrates members from another system can write the
  file. Password hashes are accepted in the forms an import accepts today.

## Decided (review, 2026-12-02)

- **Revert** keeps today's rule: what the run created is removed, what it changed is kept
  and reported. No snapshot of people, so no credentials in the run history.
- **`--with-passwords`**, opt-in, rather than `--with-sign-ins`, which reads as the provider
  sign-in links the file always carries. The file is sealed with or without it.
- **The site file's format**, and a members file holding anything but members and their
  groups is invalid.
- **`members runs` and `members revert`**, apart from the site's runs.
- **`--group`** carries only the chosen groups' memberships.
- **`--anonymise`** replaces e-mail, username and name, drops sign-in links and passwords,
  and clears `sensitive` values.

## Decided (open points, 2026-12-02)

- **Users travel too,** in a users file of their own: story 479, split from this one.
- **Hosted sites over the remote protocol,** with plain permissions: export under
  full-pull, import under *Import members*, and no import by a CI or API-client token. No time-limited grant or second approval: an
  administrator can already create administrators, and the risk an import adds is a token
  used to plant people in bulk, which refusing tokens closes.

## Decided (planning, 2026-12-02)

- **Applied by default, `--dry-run` to check,** as the other imports are.
- **A protected site** needs only *Import members*, not protected-push or an approval.
- **`--send-reset`,** opt-in, e-mails a reset link to new members without a password;
  without it the result counts them. A file never clears a password a member has here.
- **A missing member type** refuses the whole file.
- **Create only by default,** `--update` to change members already here; without it a run
  changes nobody, so its revert removes exactly what it made.

## Plan (2026-12-02)

- **The file** is a package written by the site export's own writer with `bundleType:
  'members'` (`BundleType` in `packages/transfer/src/model.ts`), a manifest whose `people`
  block counts it, and `people/` sealed by `sealPeople`. An older CMS refuses the type when it
  reads the manifest (`isBundleType` in `load.ts`), so the format version does not move. A
  site import refuses it by type, as it refuses an extension, naming `members import`; the
  members import refuses any other type and any `carries` beyond people.
- **Export** is `exportPeople({ members: true, users: false })` with two new options: the
  groups to carry, which filters members and their `groupKeys`, and anonymising, which
  rewrites e-mail, username and name stably from the key, drops `externalLogins` and
  `passwordHash`, and clears values whose member-type property is `sensitive`. Without
  `--with-passwords`, `passwordHash` and `passwordConfig` are written as null.
- **Import** is `planPeople` then `applyPeople` (`people-apply.ts`) in one transaction, as a
  site import applies them, with `--resolve` for `person-conflict`.
- **Runs** reuse `content_transfer_run` with `change_kind` `members`, which `recent()` already
  leaves out of `site runs`, so no migration. `members revert` is `revertRun` over a members
  run; `site revert` refuses one, and `members revert` anything else.
- **Remote:** export is a job of kind `members-export`, served as a pull's file is;
  import uploads the file as a push does and runs as a job of kind `members-import`. Export
  needs `RemotePermissions.PullFull`; import a new `RemotePermissions.ImportMembers`
  (`packages/core/src/permissions.ts`, named in `permission-names.ts`) and refuses a
  principal of kind `ci`. Discovery adds `members-file`.
- **Host entry:** `membersExport`, `membersImport`, `membersRuns`, `membersRevert` beside the
  site functions in `packages/cli/src/operations/commands.ts`.
- **First, two things to confirm in the code:** that the site export's writer makes a package
  holding only `people/` under a new type without more than a parameter, and that
  `revertRun` handles a run made only of people (its people branch has only run beside
  content).
- **Tests:** a new `tests/members-file.test.ts` for export, import, the check, conflicts,
  narrowing, anonymising, runs and revert on both dialects, and the remote routes in the
  remote protocol's suite.

## Acceptance criteria

- [x] `members export` writes a sealed file of member groups and members, with password
      hashes only under `--with-passwords`, and refuses without a passphrase.
- [x] A members file carrying anything else is refused by `members import`, and a site
      import refuses a members file.
- [x] `--group` carries only those groups' memberships; `--anonymise` replaces e-mail,
      username and name, drops sign-in links, clears `sensitive` values, and is refused
      with `--with-passwords`.
- [x] `members import --dry-run` reports and changes nothing; applied, the members, their
      groups, their memberships and their provider sign-ins are on the site under the same
      keys, and a member with a carried sign-in can sign in.
- [x] A member type this site lacks refuses the file, naming the type and its count.
- [x] A member here keeps their password, of any form, when the file has none; new members
      without one are counted, and `--send-reset` e-mails them a link (refused with
      `--dry-run`).
- [x] Without `--update` a member already here is left as it is and counted, and
      `take-bundle` is refused; with it they take the file's details.
- [x] Applying the same file twice changes nothing the second time.
- [x] A conflict by e-mail or username is reported by key and answered as today.
- [x] A site whose members are held by another refuses both commands, naming that site.
- [x] A site locked for content accepts both.
- [x] `members runs` lists members imports and `site runs` does not; `members revert`
      removes what the import created and reports what it kept.
- [x] Each command writes an audit entry that counts people and names nobody.
- [x] Over `--profile`: export needs full-pull; import needs *Import members* and remote
      access `all`, on a protected site too; a CI or API-client token is refused.
- [x] The format is documented; `content-transfer.md`, `remote-protocol.md`, the CLI
      reference and the release notes are updated.
- [x] Tests on both dialects.

## Built

- **The file:** `BundleType` gains `members` (`packages/transfer/src/model.ts`, and the
  package check in `backoffice-host`'s `bundle-package.ts`, which holds it private like a
  site package). `exportMembers` (`packages/server/src/members-file.ts`) writes it with the
  site export's own `planStreamedBundle`, an empty set, sealed `people/` and a package
  identity in its hash. `readBundle` refuses a members file unless `expects: 'members'`, so
  every other import names `members import`; `notAMembersFile` refuses one carrying
  anything but member groups and members.
- **Shaping:** `membersFilePeople` (`packages/transfer/src/members-file.ts`, pure) narrows
  to `--group`, drops passwords unless asked, and anonymises from the member's key, clearing
  values of `isSensitive` properties.
- **Applying:** `importMembers` runs `planPeople` with a new `createOnly` (members and member
  groups here left as they are; `take-bundle` without `--update` is
  `person-update-needed`), then `applyPeople`, in one transaction, recording a run with
  `changeKind: 'members'`. `--send-reset` uses `createMemberResetLinks`, after the run,
  refused up front without `members.resetPasswordPage` or e-mail.
- **A file never takes a password away:** `applyPeople` keeps a member's or user's
  password when the file has none. For members the repository already did; for users
  `setUserPassword` cleared it, which is the fix.
- **Runs:** `TransferRun.changeKind`, set by `start`, read by `mapRun`; `ofKind()` lists
  them. `ChangeRepository.list`, `byId` and `addedToSince` leave `PEOPLE_RUN_KINDS` out. A
  members run's revert is a members run too (`revert.ts`). `site revert` and the remote's
  run revert refuse one (`members-run`).
- **Remote:** `remote-members-file.ts`, answered in the request rather than as a job:
  `members-file/export` under `PullFull`, `import`, `runs` and `runs/{id}/revert` under the
  new `RemotePermissions.ImportMembers` (implicit for administrators, left out of
  `TRUSTABLE_PERMISSIONS`), remote access `all`, refusing a CI principal; capability
  `members-file`.
- **CLI:** `members export`, `import`, `runs`, `revert`, each with `--profile`
  (`support/members-file.ts`); host functions `membersExport`, `membersImport`,
  `membersRuns`, `membersRevert` on `@crombolo/crombolo/host`.
- **Tests:** `tests/members-file.test.ts` (12, both dialects); the discovery list in
  `remote.test.ts`; the API snapshot and CLI spec regenerated.
- **Docs:** `content-transfer.md` ("A members file", and the password rule under
  "People"), `remote-protocol.md` ("Members files"), `api.md`, the CLI reference, release
  notes.
- Full suites: SQLite and Postgres green but for the discovery list, the snapshot and the
  spec, since updated and passing, and a Postgres hook timeout under load that passes alone.

## Open

- An export or import over the remote protocol is answered in the request: a site with a
  very large number of members may want it as a job, as a pull is.
