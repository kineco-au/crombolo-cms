# 1259 — A change holds the files of a site’s code that aren’t text

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1220, 1221

## Story

As someone who deploys a site with an extension kept in its `bundles/` folder, I want that package to travel in the change with the code that asks for it, so that the deploy installs it and undoing it takes it away.

## Context

The maintainer decided on 2026-12-31 that a change holds all of a site's code (`1220`, decision 1), and that files that aren't text wait for `1221`. `1221` holds what is in `public/` alone, so these are still left out.

**What happens now,** tried on `1220`'s branch: `crombolo site deploy` of a site whose `package.json` names a new `file:bundles/x.tgz` publishes nothing. The packages are tried before the publish and the file isn't there. In 0.117.0 that deploy worked, and it is the way `crombolo site deploy --help` describes: install the extension, commit, deploy. Any other such file is named as left out by an import, and written beside its change by a deploy, so an undo doesn't take it back.

## Plan

An outline from reading `1221`'s code; nothing of it built.

1. **One way, not two.** Such a file is held as a public file is: a line that names its SHA-256 and size, its bytes in `public_blob` and the media store, kept for good once published, under the one limit of 8 GB (`CROMBOLO_REMOTE_MAX_UPLOAD_GB`). It is sent by the same routes: `changes/files/{sha256}` and `changes/files/lacking`.
2. **How it is told apart.** A public file is known by its folder. One under `site/` is held as bytes where it isn't text, so the text it is held by says which it is. A text file that happens to read as such a line is to be refused or held as bytes, never mistaken for one.
3. **The trial and the install** have the bytes in place before `bun install` is run.
4. **No migration, as far as reading shows:** what is still named is worked out from the kept texts.

## Acceptance criteria

- [ ] A deploy of a site whose `package.json` names a new `file:bundles/x.tgz` publishes, installs it and says a restart is needed; undoing it takes the file away and installs what was there before.
- [ ] An import stages an added, a replaced and a removed file of the site's code that isn't text, and names none as left out.
- [ ] A package replaced in `bundles/` under the same name is tried with its new bytes.
- [ ] A file that is text in one change and not in the next, and the other way about, is published and undone.
- [ ] A text file that reads as a line naming bytes is never taken for one.
- [ ] It travels: `workspace push`, `workspace pull` and a change file bring the bytes, checked by their hash, and those the other site has aren't sent again. The change is in the format of one with a public file, so a site on 0.117.x is told to upgrade.
- [ ] A server stopped halfway has the file put in place by the next. A server started on a folder with older files records nothing as taken away (`1245`).
- [ ] Two workspaces that replace one such file: the second is asked which to keep.
- [ ] Who may put one in a workspace and publish it is as for the site's other code, with a test.
- [ ] `crombolo` adds, replaces and removes one in a workspace.
- [ ] A deploy writes no file of the site's code beside its change.
- [ ] The pairs and sequences of `938` publish and undo a change with such a file, or the story says why not.
- [ ] `docs/workspaces.md`, `docs/content-transfer.md`, `docs/remote-protocol.md` and the release notes say it.
