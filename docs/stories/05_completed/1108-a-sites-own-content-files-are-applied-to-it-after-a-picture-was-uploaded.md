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

- [x] A test shows each fault first. `tests/content-files-after-uploads.test.ts`, five tests, committed before the change: all five failed on it.
- [x] A site with media uploaded by `media import`, by the back office and by the Management API is exported with `content export --all` and applied to itself with `site apply`, which changes nothing and refuses nothing, on SQLite and Postgres. The first of them, with `media import`, the back office's upload, the API's and a file that isn't an image, applied twice.
- [x] The same files applied to a second site of the same types make the same media there, files included. The same test compares each item's values and its file's bytes.
- [x] A media file that really differs from the one the files name is still refused, naming it. The second test, with a file of the same size and one of another; nothing on the site is changed.
- [x] The trial of `954` applies a site's own export after its uploads and no longer passes on a refusal. Run on SQLite on 2026-12-30, from 0.116.0: the export made after the upgrade is taken and the site holds what it held. Files 0.116.0 wrote itself may still ask about a media folder made on the site, whose key that release leaves out (`983`), and about nothing else. Not yet run on Postgres, nor from the release before.
- [x] No new `crombolo` command: it mends ones there are. No operation added, so nothing joins the pairs and sequences of `938`.
- [x] Release notes.

## How it is done

A bundle built from content files gives each media file an address made from its item's key, and an upload has a folder of its own, so the two addresses never were the same. Before the check,
`mediaAsHere` (`packages/server/src/bundle-media-files.ts`) looks at each media item the site has already. Where its file is the size of the one in the files, both are read and compared by hash. The same file is then
named by the address it has here, and isn't placed again. Any other goes to the check as before, which refuses it by name. Only bundles made from content files are looked at: a transfer's address is the other site's own.

`docs/bundles.md`, "Media", says it for a reader.
