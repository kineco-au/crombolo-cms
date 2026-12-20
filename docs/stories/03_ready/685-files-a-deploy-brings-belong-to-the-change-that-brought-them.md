# 685 — Files a deploy brings belong to the change that brought them

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** none

## Story

As a host keeping a served copy of a site in step with its editing copy, I want the site files an
import deploys to be part of the change that brought them, so that reporting that change served
covers its types and templates, and pages of those types are not held back for ever.

## Context

Reported 2026-12-20 by an integration of 0.105.0; not a 0.105 regression.

A site set up as an editing copy and a served copy (story `395`): a host applies the editing copy's
changes to the served copy and reports each with `PUT <plugin>/api/changes/served`. The served view
counts a type as served only when the change that last touched it was reported, or came before the
oldest one reported.

An import into the editing copy deploys new site code (types, templates, components), then installs
its content bundle. When the server restarts on the new code, the boot sync
(`reconcileSiteFilesLocked` in `server.ts`, and `reconcileSiteFiles` without a run in
`bundle-install.ts`, story `493`) records the changed files as an `outside` change, "Changed outside
the back office"; the bundle is then recorded as its own change. The host carries the import to the
served copy and reports the bundle's change served, but never the `outside` change, which it did
not apply. From then on `needsOf` / `neededBy` (`content-events.ts`, `served-schema.ts`) name that
outside change as unserved in every published page of the affected types, so a host holding pages
until what they need is served holds them for ever. Seen with 97 files, a page type's definition
among them.

## Decision to make before starting

1. **Record the deployed files in the run that brought them** (`how.run`): the boot sync, finding
   an import or install run pending, puts the files it finds in that run's change rather than an
   `outside` one, so reporting the bundle's change served covers them. Keeps the served view's rule
   as it is. Recommended.
2. **Let a host report "served up to this change"**, covering every change before it, outside ones
   included. Simpler, but it also marks served an edit made outside the back office that the served
   copy may not have.

## Acceptance criteria

- [ ] After an import that deploys code and then installs a bundle, the affected page types are not
      named as needing an unserved change once the bundle's change is reported served.
- [ ] An edit made outside the back office, with no change carrying it, is still recorded as
      `outside` and still held back as now.
- [ ] Tests on both databases reproducing the report: two copies, an import whose code changes a
      page type, a restart on the new code, the bundle's change reported served, a page of that
      type published, and its `Change.Needs` not naming "Changed outside the back office".
- [ ] `docs/changes.md` (or wherever the served view is described); release notes.
