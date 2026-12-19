# 663 — Every area and permission is named as it is shown

**Epic:** I — Hardening · **Priority:** must · **Size:** L
**Depends on:** 650

## Story

As someone setting up who may do what, I want each area and permission to have one name, the
same in the group editor, the command line, a group's file and the API, so that I never give a
group the wrong area because two names were swapped.

## Context

Areas and permissions each have three names: the label the group editor shows, the name the
command line and a group's file take, and the alias or verb a group stores. They have drifted
apart (`docs/permissions.md`, reviewed 2026-12-19):

| Shown as | Name today | Alias today | What is wrong |
| --- | --- | --- | --- |
| Site | `content` | `Umb.Section.Content` | the name is the next row's label |
| Content | `pages` | `Crombolo.Section.Pages` | the label is the row above's name, and it opens the site's pages |
| Components | `structure` | `Crombolo.Section.Structure` | the name is the label from before story 385 |
| Code | `components` | `Crombolo.Section.Components` | the name is the row above's label |
| Page approvals | `workflow` | `Crombolo.Section.Workflow` | it is approving, not workflows, which are set up under Components |
| *Structure and code* (Data Transfer heading) | `remote:apply-structure` | `Crombolo.Remote.ApplyStructure` | the old word again, for what changes types and code |
| Pages' permissions | `content:*` | `Umb.Document.*` | `content` is Site's name, not Pages' |
| Form entries, *Read* | `form-entries:view` | `Crombolo.FormEntry.Read` | the name says view, the label and verb say read |
| *Content* (Data Transfer heading) | `remote:pull`, `remote:push`, `remote:push-protected` | `Crombolo.Remote.*` | they copy a whole site, not its content alone |
| *Command line* (Data Transfer heading) | `tokens:create` | `Crombolo.CliTokens.Create` | the verb's namespace is not the name's |

The rest agree: the Data Transfer tab's *Members* heading, Media, Library, Translation, Insights, Members, Data, Settings and Users, and the
`library:`, `media:`, `form-entries:manage`, `form-entries:sensitive`, `data:sensitive`, `remote:import-members`,
`remote:install-code` and `remote:apply-changes` permissions.

Two pairs are swapped (Site and Content, Components and Code), so a name cannot simply be
moved to the row its label suggests. After a swap, a group file, script, API client or older
copy of the site still sending `components` would be given Components where it meant Code,
silently, and the same for `content`. **No old name is given a new meaning.** Each changed
name gets one that was never used, and the old one stays readable with its old meaning until
1.0.

`Umb.*` aliases and verbs are Umbraco's: the fork and Umbraco's own screens use them, so they
stay as they are. Only Crombolo's own names, aliases and verbs change.

## Decisions

Approved 2026-12-19: the mapping below, and the labels Pages, Types and forms, Approvals, Pull and
push, and Types and code.

1. **The mapping.** Each label, name and Crombolo alias says the same thing:

   | Shown as | Name | Alias or verb | Old name, read until 1.0 |
   | --- | --- | --- | --- |
   | Site | `site` | `Umb.Section.Content` (Umbraco's) | `content` |
   | **Pages** (was Content) | `pages` | `Crombolo.Section.Pages` | — |
   | **Types and forms** (was Components) | `types` | `Crombolo.Section.Types` | `structure`, `Crombolo.Section.Structure` |
   | Code | `code` | `Crombolo.Section.Code` | `components`, `Crombolo.Section.Components` |
   | **Approvals** (was Page approvals) | `approvals` | `Crombolo.Section.Approvals` | `workflow`, `Crombolo.Section.Workflow` |
   | *Types and code* (Data Transfer heading) | `remote:apply-types` | `Crombolo.Remote.ApplyTypes` | `remote:apply-structure`, `Crombolo.Remote.ApplyStructure` |
   | Pages' permissions | `pages:read` … `pages:recycle-bin-restore` | `Umb.Document.*` (Umbraco's) | `content:*` |
   | Form entries, *Read* | `form-entries:read` | `Crombolo.FormEntry.Read` | `form-entries:view` |
   | **Pull and push** (Data Transfer heading, was Content) | `remote:pull`, `remote:push`, `remote:push-protected` | `Crombolo.Remote.Pull`, `.Push`, `.PushProtected` | — |
   | *Command line* (Data Transfer heading) | `tokens:create` | `Crombolo.Tokens.Create` | `Crombolo.CliTokens.Create` |

2. **Two labels change** so that a label and its name agree without reusing a swapped name:
   Content becomes **Pages**, the thing it opens; Components becomes **Types and forms**, since
   the back office's Components tab is reached by both this area and Code, and the area is what
   lets someone change types, data types, forms and workflows. Page approvals becomes
   **Approvals**. On Data Transfer, *Content* becomes **Pull and push** and *Structure and code*
   becomes **Types and code**; *Members* and *Command line* stay.

3. **The old names are aliases, not refusals, until 1.0.** Read wherever a name or alias
   arrives (a group file, the command line, an API client defining groups, a change or bundle
   carrying a group file, an extension's manifest checking a section) and mapped to the new
   one with its old meaning. Story `619` refuses them at 1.0, naming the new one.

## Acceptance criteria

- [x] The decisions above are confirmed, and the labels approved, before anything is built.
- [x] One table in `packages/core` maps each old name and alias to its new one; every reader of
      a name or alias goes through it. No old name is given a new meaning.
- [x] A migration rewrites every stored group's areas and verbs to the new names and aliases,
      on SQLite and Postgres, and goes in every test rewind.
- [x] Group files (`schema/user-groups/`), the command line (`crombolo users groups sections`,
      `permissions`, `levels`), API clients defining groups, changes and bundles carrying a group
      file, and extension manifests all take the old names, read as the new.
- [x] `crombolo upgrade check` names each group file and extension using an old name;
      `--fix` rewrites the group files. An extension is named for its author to change.
- [x] Everything Crombolo writes uses the new names: the group editor, the command line's
      output and `--json`, `crombolo init`'s and the templates' group files, the seeded groups,
      `docs/permissions.md`, the CLI reference.
- [x] Every check in the code names the new area (`hasSection(principal, 'code')`), so a test
      fails if an old name is checked anywhere but the mapping.
- [x] Tests: a group file, an API client, a change and the command line each giving
      `components` get Code, and `structure` Types and forms, on both databases; the
      migration's before and after; `upgrade check --fix` on a site with old names.
- [x] Story `619` gains a criterion: the old names in this story's table are refused at 1.0,
      naming the new one.
- [x] The release notes list each rename, the migration, and the upgrade note: what reads the
      old names until 1.0, and what to change before it.
- [x] No command is added; the commands above take both names until 1.0.

## Implementation

Built on `story-663`; the fork's part is `fork/story-663`, commit `2ec64356`, pinned in
`packages/backoffice-dist/UMBRACO_CLIENT`.

**The table as built** (`packages/core/src/renamed-names.ts`), the same as the decision's:

| Before | Now |
| --- | --- |
| `content` | `site` |
| `structure`, `Crombolo.Section.Structure` | `types`, `Crombolo.Section.Types` |
| `components`, `Crombolo.Section.Components` | `code`, `Crombolo.Section.Code` |
| `workflow`, `Crombolo.Section.Workflow` | `approvals`, `Crombolo.Section.Approvals` |
| `content:*` | `pages:*` |
| `form-entries:view` | `form-entries:read` |
| `remote:apply-structure`, `Crombolo.Remote.ApplyStructure`, `--may apply-structure` | `remote:apply-types`, `Crombolo.Remote.ApplyTypes`, `--may apply-types` |
| `Crombolo.CliTokens.Create` | `Crombolo.Tokens.Create` |

`--may apply-structure` is not in the decision's table: it is the same permission as
`remote:apply-structure`, typed for a trust rule, and is read the same way.

- **One table, and every reader through it.** `currentArea`, `currentVerb` and
  `currentPermissionName` are the only code that knows an old name. `sectionKey`,
  `toSectionAliases`, `sectionAppAlias` and `sectionName` (`sections.ts`) read an area through
  it, so `hasSection` and `holdsSection` compare today's names whatever a principal carries;
  `permissionVerb`, `permissionName` and `areaName` (`permission-names.ts`) do the same for what
  is typed. A check's area is typed `AreaName`, which no old name fits, so one does not compile.
- **Where an old name arrives.** A group file (`packages/schema/src/user-groups.ts`); the
  command line (`support/names.ts`, `remote/trust.ts`); an API client and anything else saving a
  group or a trust rule (`UserGroupRepository.save`, `RemoteTrustRepository`, `remote-ci.ts`); a
  users file (`people-apply.ts`); an extension's `section` and a site bundle's
  (`bundles.ts`); and an extension's manifest, whose section aliases are rewritten as it is
  collected (`withSectionsAsNow`, `packages/backoffice-host/src/manifests.ts`).
- **Migration 140** (`packages/data/src/schema/area-names.ts`, `RenameAreasAndPermissions`,
  0.105.0): `user_group_section`, `user_group_permission`, `user_group_granular_permission` and
  `remote_trust_rule.permissions`. A group already holding the new name loses the old row. It
  writes the names out itself, since core's table goes at 1.0, and a test holds the two equal.
  It is an expand: it only rewrites rows. Undone in every rewind (`undoAreaNames` and
  `AREA_NAMES_REWIND`, `tests/support/db.ts`; `first-boot.integration.ts`).
- **A site's definitions keep their version.** A group is hashed by its names from before as
  well (`userGroupAsBefore`, `hashByNamesBefore` in `load.ts`), so a database the release before
  left is taken as holding the definitions, whether the group files still give old names or
  were rewritten.
- **`crombolo upgrade check`** (`packages/cli/src/support/upgrade-names.ts`) names each group
  file, extension and site bundle using an old name, in its output and as `renamed` in
  `-o json`; `--fix` rewrites the group files, after the sync.
- **What is written.** The seeded groups, the group editor (`group-editor-words.js`: Pages,
  Types and forms, Approvals; Pull and push, Types and code), the plugin's manifest and
  section checks, the command line's lists and gate, `sites/plain-signal`'s group files, the
  demo's docs, `docs/permissions.md` ("Names from before 0.105") and the CLI reference.
- **The fork** knew two of the aliases: the Components tab's sections, the Library section's
  condition and the member-type search now name `Crombolo.Section.Types` and `.Code`.
- **Tests.** `tests/area-names.test.ts`: the table; a group file, an API client, a change and a
  users file each giving the old names, and the command line; the migration's before and after;
  `upgrade check` and `--fix`; a production upgrade of a database the release before left; and a
  scan of everything shipped for an old name outside the table and the migrations.

**Left as they were**, being outside the decision: the message "… is a place under Content, so
the group needs Content too" (the area is shown as Site); the back office's own tabs
(Components, Inbox) and its addresses (`section/content/structure/…`); the remote protocol's
error codes (`forbidden-structure`); and the labels of single permissions on Data Transfer.

**To know at release:** `umbraco/crombolo` in the fork is fast-forwarded to `2ec64356` and
pushed before `main`. A server on an earlier release, beside the migrated database, leaves
anyone who is not an administrator without Site, Types and forms, Code and Approvals in its
back office; the release notes say so.
