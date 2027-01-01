# 1281 — A media item renamed in a workspace is answered with its new path

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As someone who renames a media item from the command line in a workspace, I want the answer to give the path it now has there, so that my next command finds it.

## Context

Found on 2027-01-01 while 1119's tests were converted. Older than 1119: in which releases is to be read.

`crombolo media update /Gallery/hero --name Hero --workspace <name>` answers `"name": "Hero", "path": "/Gallery/hero"`. In Main the same answered `/Gallery/Hero`. Seen from `updateMedia` (`packages/server/src/media-library.ts`), which the command calls: the path comes from `pathOf(db, node.key, workspace?.id)` at the end of that function. The command's own line is built from that path, so it would read "Changed the name of /Gallery/hero." After the workspace is published the path is right.

Not yet seen from the command itself.

## Plan

1. A failing test from the command: the name changed in a workspace, and the answer's path and the printed line.
2. The path is read as the workspace has it after the change.
3. The other answers of `media-library.ts` that give a path after a change in a workspace (a move, a folder renamed, an item below a renamed folder) are tried the same way, and mended where they are wrong.

## Acceptance criteria

- [ ] `crombolo media update <path> --name <new> --workspace <name>` answers and prints the new path, and a command given that path in the same workspace finds the item.
- [ ] The same for an item below a folder renamed in the workspace.
- [ ] In Main after the publish, and for a rename with no workspace named where that is still allowed, the answer is as before.
- [ ] The pairs of `938`: a rename in a workspace followed by a command on the new path, or the doc says why not.
- [ ] The release notes say in which releases it was so.
