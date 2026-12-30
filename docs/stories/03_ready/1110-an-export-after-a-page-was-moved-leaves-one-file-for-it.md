# 1110 — An export after a page was moved leaves one file for it

**Epic:** K — Moving content · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer who keeps a site’s content in files, I want an export to move a page’s file when the page moved, so that the next apply isn’t stopped by the same page in two files.

## Context

Found on 2026-12-30 by the trial of `954`, which upgrades a site that has been lived in. Not new in 0.117.0.

`crombolo content export --all` after a page was moved writes the page's file in its new folder and leaves the one in the old. The next `site apply` stops on the repeated key (`packages/server/src/seed/export.ts`). `1085` is the other half: a branch written as files stays in its place.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Acceptance criteria

- [ ] A test shows each fault first.
- [ ] `content export --all` after a page, a media item or a Library item was moved, renamed or deleted leaves one file for each that exists and none for one that doesn't, with those beneath it.
- [ ] A file in the folder that the export didn't write, and that names no item of the site, is left alone and named in what the command says.
- [ ] An export of part of the site removes no file outside that part.
- [ ] The site's own export applies to it with `site apply` after each of those, changing nothing.
- [ ] No new `crombolo` command: it mends ones there are. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
