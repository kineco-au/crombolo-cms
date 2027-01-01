# 1355 — Save waits for a file that is on its way

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 581

## Story

As an editor, I want *Save* to wait for the file I have just chosen, so that the item is saved with it, and the file isn't lost with nothing said.

## Context

Found 2027-01-01 by the browser test of media by language (`581`), which pressed *Save* as soon as the file's name was shown. The name is shown while the file is still being sent. The field has its value only once the file has arrived, so the item was saved without it, read again, and the file was gone from the screen.

Decided by the maintainer, 2027-01-01: *Save* waits for the upload and then saves, with no new text on screen.

## Plan

- **In a media item that varies by language,** *Save* pressed while a file is being sent waits until that has ended, and then saves with the file. Pressed again meanwhile, it saves once.
- **An upload that fails or is cancelled** leaves *Save* as it is with no file chosen. What is said of it is what the upload says today.
- **The other fields that send a file** are tried the same way, and each that loses it is listed here.

## Acceptance criteria

- [ ] *Save* pressed while a file is on its way makes no request until the file is there, and then saves the item with it, once.
- [ ] Where the upload fails, *Save* then saves what else was changed, and nothing new is said.
- [ ] What the other upload fields do, and leaving the screen during an upload, is written down.
- [ ] No command and no operation is added, so nothing joins the pairs and sequences of `938`.
- [ ] A release note.
