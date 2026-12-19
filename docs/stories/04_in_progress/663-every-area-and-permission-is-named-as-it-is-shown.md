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
- [ ] One table in `packages/core` maps each old name and alias to its new one; every reader of
      a name or alias goes through it. No old name is given a new meaning.
- [ ] A migration rewrites every stored group's areas and verbs to the new names and aliases,
      on SQLite and Postgres, and goes in every test rewind.
- [ ] Group files (`schema/user-groups/`), the command line (`crombolo users groups sections`,
      `permissions`, `levels`), API clients defining groups, changes and bundles carrying a group
      file, and extension manifests all take the old names, read as the new.
- [ ] `crombolo upgrade check` names each group file and extension using an old name;
      `--fix` rewrites the group files. An extension is named for its author to change.
- [ ] Everything Crombolo writes uses the new names: the group editor, the command line's
      output and `--json`, `crombolo init`'s and the templates' group files, the seeded groups,
      `docs/permissions.md`, the CLI reference.
- [ ] Every check in the code names the new area (`hasSection(principal, 'code')`), so a test
      fails if an old name is checked anywhere but the mapping.
- [ ] Tests: a group file, an API client, a change and the command line each giving
      `components` get Code, and `structure` Types and forms, on both databases; the
      migration's before and after; `upgrade check --fix` on a site with old names.
- [ ] Story `619` gains a criterion: the old names in this story's table are refused at 1.0,
      naming the new one.
- [ ] The release notes list each rename, the migration, and the upgrade note: what reads the
      old names until 1.0, and what to change before it.
- [ ] No command is added; the commands above take both names until 1.0.
