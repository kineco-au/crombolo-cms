# 702 — A site's own config asks a choice at a workspace's merge

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** next
**Depends on:** 696

## Story

As the developer composing a site with `crombolo()` / `defineConfig()`, I want to ask whoever
merges a workspace a question of my own (for example "Publish now" or "Wait for the next
release"), declared in `crombolo.config.ts`, and read the answer on the change, without packaging
an extension to ask it.

## Context

696 reads merge choices only from what an extension registers (`ServerBundle.mergeChoices`). A
`ServerBundle` placed in `config.bundles` without a package that declares its id is refused at
start-up ("Bundle "x" is wired in crombolo.config.ts, but no package the site depends on declares
the bundle id "x""), so the site does not start. Code composing the CMS can only ask a choice by
packaging an extension, which shows in Installed, travels with the site's package, and has a
server part that does nothing. The choice belongs to the code composing the site.

Asked for by another session. The maintainer chose, on 2026-12-21, declared choices in config,
over a private extension package of the site's own and over undeclared key-value pairs passed by
code (which no person merging could answer).

## Decisions

1. **Keys are prefixed `site.`**, fixed: a choice declared as `release` is `site.release`
   wherever it is answered or read. Nothing to configure, and it never collides with an
   extension's, whose keys carry the extension's id. An installed extension whose id is `site`
   is refused at start-up while the config declares choices.

## Proposed

- `mergeChoices` in `crombolo.config.ts` (and on `defineConfig`), each as in 696: `key`, `label`,
  two or more `options` (key and label each), and a `default` among them. Checked at start-up as
  696's are, and refused naming why.
- Asked and recorded exactly as 696's are, everywhere 696 asks them: merge, send, the Inbox,
  without approval, an import's staged workspace (`importStager` `choices`), the CLI's `--choice`
  (`--choice site.release=wait`) and `crombolo approvals choose`, `GET workspaces/choices`, the
  change's `choices`, `Crombolo.WorkspaceMerged`, and the audit log.
- Listed after the extensions' choices, in the order the config declares them.
- Nothing changes for an extension's choices.

## Acceptance criteria

- [x] A choice declared in config is listed by `GET workspaces/choices` as `site.<key>` and shown
      in the back office's merge and *Send for approval* at its default.
- [x] Its answer is recorded on the change (`choices`), on `Crombolo.WorkspaceMerged`, and taken
      by `importStager`'s `choices` and the CLI's `--choice`.
- [x] A bad declaration, or an installed extension whose id is `site` while choices are declared,
      refuses to start, naming why.
- [x] With none declared, nothing changes.
- [x] Tests, docs (`docs/configuration.md`, `docs/workspaces.md`, `docs/extensions.md` "Choices on
      a merge"), release notes.

## Implementation notes

- `mergeChoices?: readonly MergeChoice[]` on `CromboloConfig` (`config.ts`), so `defineConfig`
  takes it typed. `siteChoices` (`merge-choices.ts`) makes them `DeclaredChoice`s under the fixed
  prefix `site` (`SITE_CHOICES`) through 696's `declaredChoices`; `server.ts` has one
  `mergeChoices()`, the extensions' then the config's, handed to the workspace routes and the
  change transfer, which is the only place 696's choices were read. Everything downstream (the
  routes, *Send for approval*, the Inbox, without approval, `importStager`, the remote protocol,
  the CLI, the change, the event, the audit log) takes them from there unchanged.
- `siteChoiceProblems` checks the declaration with 696's `choiceProblems`, each prefixed
  "mergeChoices in crombolo.config.ts:", and refuses an extension whose id is `site` while any
  are declared. `core.ts` runs it at start-up, after the bundles' own checks, against every
  discovered extension package and wired bundle ("The site's merge choices cannot be asked:"),
  and again when an extension is mounted while the site runs.
- No migration: the `choices` columns are migration 150's. No new words on screen: the back
  office shows what `GET workspaces/choices` lists.
- Tests: `tests/site-merge-choices.test.ts` (prefix and order, a bad declaration and the `site`
  extension refused, listed after an extension's, a merge's answer on the change, its event and
  the audit log, none declared); `tests/import-merge.test.ts` (`importStager`'s `choices`);
  `tests/merge-choices-cli.test.ts` (`--choice site.when=…` on `workspace merge` and
  `approvals choose`, read back by `approvals show`).

### Decisions taken

- Checked in `core.ts` at start-up rather than in `loadConfig`: the check needs the installed
  extensions, and keeps `config.ts` free of the merge-choices module.
- An extension with the id `site` is refused also when it is installed while the site runs, not
  only at start-up, so the clash cannot arrive later.
- The `MergeChoice` type is not re-exported from `@crombolo/crombolo`: `defineConfig` types the
  declaration already, and it is exported from `@crombolo/server` and `@crombolo/extension`.
- No browser test: the back office's merge and *Send for approval* render whatever
  `GET workspaces/choices` lists, which 696's browser tests cover; a site choice changes nothing
  there.

