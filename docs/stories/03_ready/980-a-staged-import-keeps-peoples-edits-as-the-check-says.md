# 980 — A staged import keeps people’s edits, as the check says

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 979

## Story

As an editor, I want a deploy to leave the words I changed, so that my work isn’t undone each time.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

Written straight to Main, an import remembers what the last one brought: a field only an editor changed is kept, and one both changed is asked about (`163`). Staged, it is measured from Main as it is now (`695`, taken as a default and not asked), so the file’s side of every difference is taken. The check still says that those fields are kept.
On a site whose Main is changed only from a workspace, `site apply --to-main` puts each edited field back at every deploy, with nobody asked.

**Decided by the maintainer, 2026-12-28:** a staged import keeps edits as one straight to Main does.

- It remembers what it brought once its workspace is published, and the next compares three ways.
- Where both sides changed a field, it stops and asks, unless `--resolve` or `--resolve-all` answers. `--resolve-all take-bundle` is how a pipeline has the file win.
- The first import after the upgrade has nothing to compare with: the file wins that once, and what it replaced is listed.
- `--keep-edits` (`877`) is as it is: it keeps what was changed in the import's own workspace.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] What the check says of each field is what happens, staged, published and with `--to-main`.
- [ ] What stops an import straight to Main stops a staged one, or is named in the workspace.
- [ ] A field only an editor changed in Main is kept, one only the file changed is taken, and one both changed stops the import, naming it, for values, names, places and orders.
- [ ] What an import brought is remembered when its workspace is published, not when it is staged, and forgotten when that is undone or discarded.
- [ ] The first import with nothing remembered takes the file's side and lists each value it replaced, in the check, the answer and the workspace.
- [ ] The release notes say that a pipeline may now stop, and what to add for the file to win.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
