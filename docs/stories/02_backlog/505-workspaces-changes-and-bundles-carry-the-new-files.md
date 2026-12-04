# 505 — Workspaces, changes and bundles carry the new files

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
**Depends on:** 496, 497, 498, 500, 502, 503, 504

## Story

As someone moving work between sites, I want workspaces, changes and bundles to carry
types, templates and content in their new form, so that everything that moved before
still moves.

## Context

Carriers name schema files by path and tell data from code by where a file sits: a change
or a bundle carrying a `.tsx` needs "Install code on this site" and one carrying schema
does not (stories 481 and 483, `changeFileProblem`, `codeFilesOf`). A type's file now
sits beside its template under `components/` (decided 2026-12-04), so "under
`components/`, so code" no longer tells them apart.

## What to build

- **Everything under `components/` is code** (decided 2026-12-04), a type's definition
  included. A change or a bundle carrying one needs "Install code on this site", as one
  carrying a template does. Today a change that only alters types does not.
- **A folder made, renamed or deleted and a type moved in a workspace** are the
  workspace's until merged (from 500, which leaves the tree read-only in a workspace).
- **Where the code is locked** (`CROMBOLO_CODE=locked`), a workspace's change to a type is
  refused as its change to a template is (377).
- **Every path that names a schema file moves:** a bundle's `carries`, a change's keys,
  the rules of 481 and 483, the site's list of files by hash (493), the schema store, a
  hosted site's checkout.
- **A page's template is no longer carried** by a bundle, a change or a site file. This is
  a bundle format change.
- **A merge whose result does not read is a conflict,** never a broken Shared. A
  line-by-line merge of two edits to one type can leave such a file.
- **A moved type** (500) travels as a move of both files.
- **Older bundles and changes are refused,** naming the last release that reads them. They
  are not converted.
- **The remote protocol and its conformance suite** follow.

## To decide when planning

- **Whether a site with only its code locked takes code by an applied change today.** Not
  checked; types follow whatever templates do.
- **Whether a change compares a page's template today.** Not checked.
- **Story 392** names `.toml` paths for languages, the dictionary, blueprints, forms and
  workflows; read it against 502 and 503.

## Acceptance criteria

- [ ] A type and its template made in a workspace merge, export as a change and apply on
      another site.
- [ ] A change carrying only a type's definition needs "Install code", and is refused
      without it, saying so.
- [ ] On a site with its code locked, a workspace cannot change a type.
- [ ] On a site with its content locked (388), an applied change still brings types and
      templates.
- [ ] Two workspaces editing one type merge where the edits do not touch, and conflict
      where the merged file would not read.
- [ ] A bundle made before this is refused, with the release that reads it.
- [ ] A bundle and a site file carry no page's template.
- [ ] A type moved to a folder arrives on the other site moved, with its template.
- [ ] The conformance suite passes against a site on the new format.
- [ ] `docs/changes.md`, `docs/bundles.md` and `docs/remote-protocol.md` say what changed.
