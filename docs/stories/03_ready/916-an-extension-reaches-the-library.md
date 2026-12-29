# 916 — An extension reaches the Library

**Epic:** G — Trusting and extending bundles · **Priority:** could · **Size:** M · **Release:** 0.118.0
**Depends on:** 906

## Story

As someone writing an extension, I want it to read and change Library items where its site allows it, so that it can work with everything an editor does.

## Context

Found while building `906`, 2026-12-27. `API_PERMISSIONS` (`packages/server/src/bundle-api.ts`) lists no Library address, so an extension is refused there whatever it was granted, reading included, and one
that acts for the person signed in too. Pages, media and types can be reached.

**To decide when planned:** whether reading and changing are one permission or two; and that an extension installed already gains nothing until its site grants it.

## Acceptance criteria

- [ ] An extension that asks for it, and is granted it, reads Library items; changing them is granted apart, if so decided.
- [ ] One installed before is refused as today until the site grants it, at an upgrade too.
- [ ] Acting for a person, it reaches what that person may, by their start folders, sections and languages; in a workspace too.
- [ ] The Marketplace, the install and `crombolo extension check` name the permission in plain words. No new command.
- [ ] `docs/extension-threat-model.md` and the extension guide say so, with tests on SQLite and Postgres and release notes.
