# 836 — A replace takes down what its file has unpublished

**Epic:** H — Importing a site · **Priority:** must · **Size:** S · **Release:** to be decided
**Depends on:** —

## Story

As whoever keeps one site the same as another, I want a replace to unpublish what its file has unpublished, so that
visitors don't go on seeing a page that was taken down.

## Context

A bug, reported by people who host Crombolo, 2026-12-25, seen on 0.110.0 between two sites with the same schema:

1. A page is published on site A, and site B is replaced with A's file. It is live on both.
2. It is unpublished on A, and B is replaced again.
3. A has it as a draft. On B it is still live.

Read in the code the same day, not run: after writing the pages, an import publishes what the file says was live
(`packages/transfer/src/import.ts`), and nothing takes down what the file says was not. `docs/content-transfer.md` says
that a replace takes the file's side of every difference and publishes what was live, and is silent on this.

**Until then:** unpublish those pages on the second site after the import.

An overlay (`site apply`) is not part of this: there, a page that arrives as a draft lands as a draft, and a person
publishes. Nor is an import into a workspace, whose rules stories `695` and `793` set.

## Acceptance criteria

- [ ] A test shows the fault first.
- [ ] After `--replace` or `--replace-all`, a page that the file has unpublished is not live here, and one language of a
      page that the file has unpublished is not live in that language, the others left as the file has them.
- [ ] Library items follow the same rule.
- [ ] It is in the replace's own transaction: it fails or succeeds with the rest.
- [ ] What visitors get follows at once: pages beneath it, menus, search, the sitemap and the Delivery API.
- [ ] The check beforehand counts and names what would be taken down, as it does what is recycled, with `-o json` too.
- [ ] `crombolo site revert` puts each one live again, as it was, language by language.
- [ ] The same into a site whose content is locked.
- [ ] A page waiting to be published at a set time keeps the file's times.
- [ ] A file of drafts from a release that doesn't say what was live takes nothing down without saying so first.
- [ ] `crombolo site import --replace` does it here and on a hosted site, wherever it can replace one, run by a test. No
      new command: it is part of one that exists.
- [ ] `docs/content-transfer.md` says so, with tests on SQLite and Postgres and release notes.
