# 980 — A staged import keeps people’s edits, as the check says

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 979

## Story

As an editor, I want a deploy to leave the words I changed, so that my work isn’t undone each time.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

Written straight to Main, an import remembers what the last one brought: a field only an editor changed is kept, and one both changed is asked about (`163`). Staged, it is measured from Main as it is now (`695`, taken as a default and not asked), so the file’s side of every difference is taken. The check still says that those fields are kept.
On a site whose Main is changed only from a workspace, `site apply --to-main` puts each edited field back at every deploy, with nobody asked.

**Waits for the maintainer:** whether a staged import keeps edits as one straight to Main does, or takes the file’s side and says so.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] What the check says of each field is what happens, staged, published and with `--to-main`.
- [ ] What stops an import straight to Main stops a staged one, or is named in the workspace.
- [ ] As decided by the maintainer.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
