# 1221 — A change holds public files

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1098

## Story

As someone who moves a site's work between sites, I want its public files to travel in the change with the pages that use them, so that an image, a font or a download goes live with its page and comes back out with it.

## Context

**Decided by the maintainer, 2026-12-31,** with `1220`: a change holds everything a site's files hold. Public files are what is missing: a change keeps each file as text (`file_blob.text`), and `public/` is no area a workspace holds (`changeFileProblem`).

Read in the code 2026-12-31, nothing run: staged media is kept in the media store under the workspace's own key, and never overwrites, since new bytes get a new address. A public file's address is fixed, so the bytes it replaces must be kept for the undo. Servers are already told when `public/` changes (`public-files`).

**Decided by the maintainer:**

1. **Who may publish a public file. Decided 2026-12-31:** whoever may publish a stylesheet or a script (*Code*), and a workflow that covers code covers them.
2. **The largest file. Decided 2026-12-31:** the limit of what is transferred (`CROMBOLO_REMOTE_MAX_UPLOAD_GB`), for a file and for a whole change, and not the 32 MB of an ordinary request (`CROMBOLO_MAX_REQUEST_BODY_MB`), which would refuse deploys that work today. Its default goes from 50 to 8: 50 GB is far more than anyone needs. It is one setting, so a push, a media file and a change are held to 8 GB too unless a site sets more. The release's upgrade notes say so, with what to set.
3. **Whether the back office can add or replace one in a workspace. Decided 2026-12-31:** not in 0.118.0, where the command line, an import and a push bring them; the screen is `1241`, for 0.119.0. The back office shows one among a workspace's changes.

**From people who host Crombolo** (asked 2026-12-31; from reading their code, nothing run):

- Public files arriving in a change are wanted. Their servers share the folder, so the server that publishes writes and tells the others, as now.
- They carry each change's file between sites themselves: bytes fetched by sha, one at a time and only where the receiver lacks them, suit them better than bytes inside the file. A limit for a file and for a change, refused in words before anything is staged.
- They upgrade one site some minutes before the other, so the format number rises only for a change that holds public files, or every publish stops in that gap; and the refusal has a code of its own, so that it can be tried again after the upgrade.
- A route for the bytes is listed in the protocol and has a capability name in discovery: a remote passes on only the routes it lists.

**Also decided by the maintainer, 2026-12-31:**

- The bytes a publish replaces or removes are kept for good, as the texts of a published change are, so that any change can be undone.
- Public files have no limit of their own, though people who host Crombolo asked for one: the 8 GB of `CROMBOLO_REMOTE_MAX_UPLOAD_GB` holds them as it holds a push and a media file.

## Plan

An outline; the builder brings a plan before building.

1. **A `public/` area.** A workspace's entry is path, sha and size. The bytes are kept by sha in the media store, outside what is served, and removed when no workspace, change or undo names them. A migration, named for 0.118.0.
2. **Publish** writes the bytes after the commit (`1098`), keeps what they replaced, and tells the servers. **Undo** puts back what was there, or removes what was added.
3. **Conflicts and comparison** are by sha, the whole file: Main's or the workspace's, never merged. A comparison shows the size, and the picture where it is one.
4. **The change file** names each public file by path, sha and size, and the bytes are fetched by sha where the receiver lacks them (a route of the remote protocol, with a capability in discovery); a file on disk carries them beside it. The format number rises only for a change that holds a public file. A site on 0.117.x refuses such a file in words; a 0.117.x server beside this one on the same database can't publish such a change.
5. **A workspace's own address** (`379`) serves its public files over Main's.
6. **An import stages them** (`site import`, `site apply`, a remote's): none is left out.
7. **Commands:** `crombolo workspace` gets a way to add, replace and remove one, named in the builder's plan.

## Acceptance criteria

- [x] An import of a package with an added, a replaced and a removed public file stages all three, and names none as left out.
- [x] Publishing serves the new bytes from every server; undoing serves the old ones and removes the added file.
- [x] Nothing live changes until the publish: the replaced file is served as it was while the change waits.
- [x] Two workspaces that replace one file: the second is asked which to keep.
- [x] The file travels: `workspace push`, `workspace pull` and a change file bring the bytes, checked by their sha.
- [x] `crombolo` sends a 0.117.x site no change with a public file in it: it says the site needs upgrading, with a code of its own (`site-needs-upgrade`), before anything is sent. From this release on a site refuses a format it doesn't read with `change-format-newer`; 0.117.x itself answers `not-a-change`, saying the change is from a newer release, to whoever carries the file themselves. A change with no public file in it is taken by a 0.117.x site as before.
- [x] A file or a change over the limit is refused before anything is staged.
- [x] Bytes the receiving site has already are not sent again.
- [x] A crombolo command adds, replaces and removes a public file in a workspace.
- [x] Who may publish one, and the largest file, are as decided, each with a test.
- [x] `CROMBOLO_REMOTE_MAX_UPLOAD_GB` is 8 unless set, in the docs and the upgrade notes too, and what is over it is refused in words that name the setting.
- [x] Bytes no longer named by anything are removed, and a test shows those still named are kept.
- [x] The migration is undone in every test that rewinds.
- [x] The pairs and sequences of `938` publish and undo a change with a public file in it.
- [x] `docs/workspaces.md`, `docs/content-transfer.md`, `docs/changes.md` and the release notes say it.

## Implementation

`docs/workspaces.md`, "Public files", says how it works, and `docs/remote-protocol.md`, "A change's public files", how one moves.

- **What a workspace holds** is an ordinary file at `public/<path>` whose text is one line with the SHA-256 and size (`packages/core/src/public-file.ts`), so conflicts, publishing, records and undoing are those of any file.
- **The bytes** are in the media store under `.public/`, listed in `public_blob` (migration 188, `AddPublicBlobs`): `packages/data/src/repositories/public-blobs.ts` and `packages/server/src/public-bytes.ts`. What is let go is one rule, `bytesToLetGo`. What a publish replaced is kept for good, as the maintainer decided.
- **Publishing and undoing** get the bytes ready beside `public/` (`public-ready.ts`) before the transaction, and rename them into place with the other files of a publish (`prepared-files.ts`, `1098`).
- **In a workspace:** `workspace-public-files.ts`, the route `workspaces/{key}/public-files` and the commands `crombolo workspace public set` and `remove`.
- **Between sites:** `change-public-files.ts`, three routes in `remote-changes.ts`, the capability `change-public-files`, and format 4 only where a change holds a public file.
- **An import** stages them (`change-transfer.ts`), and can delete them by name (`import-deletes.ts`). A hidden file is left out by name: exported packages never have one, and the site never served one.

What is otherwise than the outline:

- A comparison shows a file's size and the start of its hash, and no picture. `1241` is the screen for them.
- `crombolo workspace pull` stops at a change that removes a file, a public one too, for somebody to accept it in the workspace it opens.
- An import written straight into Main (a new site's first content) still names public files as left out of its recorded change, as nothing kept what they replaced.
- `crombolo changes stage <folder>` sends no `public/` from a checkout, as before.

**Tests:** `tests/public-files-in-change.test.ts`, `public-files-published.test.ts`, `public-files-moved.test.ts`, `public-files-cli.test.ts`, `public-bytes.test.ts`, `public-blobs.test.ts`, `public-paths.test.ts` and `operation-pairs-public.test.ts`; the sequences have them in one seed of five, but for those requested first and mere changes.
