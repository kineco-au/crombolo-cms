# 779 — Servers sharing a components cache leave each other's copies alone

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** none

## Story

As someone running a site, I want a server that starts beside one still running to leave its files
alone, so that neither serves pages from a copy of the components with files missing.

## Context

Found while fixing a test for 0.109.0, December 2026. Each server copies the site's components into
`componentsCacheDir` (`.crombolo/components` in the site's folder) and renders from the copy
(`packages/render/src/snapshots.ts`). A server that starts empties that folder first (`prepare()`),
as if no other server used it. Two do whenever a release starts beside the one before it from the
same folder, or two servers share the site's folder.

Where the other is copying at that moment (`#materialise`), part of its copy goes, and it may carry
on with what is left: a page whose component is missing then fails until the components change or the
server starts again. A copy already in place can go the same way before all of it has been loaded.

Reproduced with the timing provoked: 78 of 600 starts served a copy with files missing, or none.
With looser timing, none of 200. Servers each with a folder of their own, as containers have, are
not affected. The tests that met it now use a folder each.

## Decisions

Open, to be taken when it is planned. How a server tells what it may clear:

1. **A folder for each server** (suggested): each copies into one of its own under
   `componentsCacheDir`, and clears only those whose server has gone. It must tell a server that has
   gone from one on another machine that shares the disk.
2. **Clear by age:** a start clears only what nothing has touched for some time. Simple, but a
   server that has run unchanged for longer than that still loses its copy.

## Acceptance criteria

- [ ] A test first shows it: one server starts while another copies, and a copy is left with files
      missing.
- [ ] A server that starts removes nothing that a running one is copying or serving from.
- [ ] What a stopped or crashed server left is still cleared, so the folder does not grow with each
      start.
- [ ] A copy found with files missing is never served: it is made again.
- [ ] The time a server takes to start, and what it does as components change under it, are as they
      were.
- [ ] `docs/rendering.md` and the release notes say so.

## Implementation

_Not started._
