# 605 — A change names its media without carrying it

**Epic:** I — Hardening · **Priority:** should · **Size:** M
**Depends on:** 381, 604

## Story

As someone moving a large change between two sites, I want its media files moved one at a time
or by my own storage, so that a change with a whole media library in it can be taken at all.

## Context

An exported change holds every media file it added, each read whole into memory on the sending
site (`mediaBytes`, `change-transfer.ts`) and again on the receiving one. That suits an editor's
change. An import's change (story 492) can add a site's whole library, several gigabytes.
A site file already has a way round this: `media: 'referenced'` (story 107). Read in the code,
not measured.

## Acceptance criteria

- [ ] A change can be exported with its media named and not carried, each with its size.
- [ ] Staging such a change takes media already in the receiving site's store as there, and
      names each file that is missing rather than merging a page with a broken image.
- [ ] Exporting and staging a change with its media included is unchanged.
