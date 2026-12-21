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

- [ ] A choice declared in config is listed by `GET workspaces/choices` as `site.<key>` and shown
      in the back office's merge and *Send for approval* at its default.
- [ ] Its answer is recorded on the change (`choices`), on `Crombolo.WorkspaceMerged`, and taken
      by `importStager`'s `choices` and the CLI's `--choice`.
- [ ] A bad declaration, or an installed extension whose id is `site` while choices are declared,
      refuses to start, naming why.
- [ ] With none declared, nothing changes.
- [ ] Tests, docs (`docs/configuration.md`, `docs/workspaces.md`, `docs/extensions.md` "Choices on
      a merge"), release notes.
