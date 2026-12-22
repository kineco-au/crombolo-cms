# 761 — A component saved in Main is taken at once, on every server

**Epic:** U — The Components tab · **Priority:** should · **Size:** S
**Depends on:** none

## Story

As a developer changing an action or shared code in Main from the back office, I want it to be what
the site runs as soon as it says "Saved", so that what I try next is what I wrote.

## Context

Found building story `735`, 2026-12-22. An action, shared code or a client module saved in Main through
the back office's files (`PUT …/partial-view/…`) waits for the site's next look at its folder: a test
still got the old action seven seconds after the save. From the code, the other servers of the site
are not told either. A type's own template is taken at once, as its save calls `onViewsChange`.

## Decisions

Open, to be asked when this story is planned:

1. **The limit on generations of views:** every such save would count towards it, as a template's does
   (proposed); or several close together make one.

## Acceptance criteria

- [ ] The next request after a save runs what was saved, for an action, shared code and a client
      module; a test of each.
- [ ] The site's other servers take it as they take a template's.
- [ ] A save that does not load keeps what was running and says why, as a template's does.
- [ ] No command: files changed in the folder are noticed as today.
- [ ] Tests on SQLite and Postgres; `docs/rendering.md` and the release notes.
