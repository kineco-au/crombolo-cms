# 1108 — A site’s own content files are applied to it after a picture was uploaded

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As a developer who keeps a site’s content in files, I want what the site exported to go back into it, so that one uploaded picture doesn’t stop every later apply.

## Context

Found on 2026-12-30 by the trial of `954`, which upgrades a site that has been lived in. Not new in 0.117.0.

`crombolo media import`, then `crombolo content export --all`, then `crombolo site apply`: the apply is refused with “umbracoFile differs from the bundle's” for each item uploaded. Nothing is lost, and nothing is applied. The files are compiled in `packages/server/src/seed/compile.ts`, and the refusal is the check's (`packages/transfer/src/check.ts`).

The trial of `954` counts a refusal that gives its reason as a proper answer, which is how this passes there: it tries it for real once this is closed.

## Acceptance criteria

- [ ] A test shows each fault first.
- [ ] A site with media uploaded by `media import`, by the back office and by the Management API is exported with `content export --all` and applied to itself with `site apply`, which changes nothing and refuses nothing, on SQLite and Postgres.
- [ ] The same files applied to a second site of the same types make the same media there, files included.
- [ ] A media file that really differs from the one the files name is still refused, naming it.
- [ ] The trial of `954` applies a site's own export after its uploads and no longer passes on a refusal.
- [ ] No new `crombolo` command: it mends ones there are. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
