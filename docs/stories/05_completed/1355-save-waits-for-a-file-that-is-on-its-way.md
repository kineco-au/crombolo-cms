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

- [x] *Save* pressed while a file is on its way makes no request until the file is there, and then saves the item with it, once. (`media-languages.browser.ts`, “Save pressed while a file is on its way waits for it, and saves once”; `tests/uploads-under-way.test.ts`)
- [x] Where the upload fails, *Save* then saves what else was changed, and nothing new is said. (“… goes on without it where it fails”)
- [x] What the other upload fields do, and leaving the screen during an upload, is written down. (Below, and in `1356`)
- [x] No command and no operation is added, so nothing joins the pairs and sequences of `938`.
- [x] A release note.

## Implementation

- **The field tells the workspace** (`media-language-file.js`) from the dropzone's count of uploads begun and ended, which counts one that failed or was cancelled as ended. The workspace holds the save (`_handleSave` in `media-language-workspace.js`), which is the one way that *Save*, its key and a submit go. `UploadsUnderWay` (`uploads-under-way.js`) says when it goes on.
- **Pressed again while it waits,** it is the same save. Once it has begun, another press is another save, as before.
- **There is no *Save and publish* for media:** a media item is saved in a workspace, which is published.

**Leaving while a file is on its way:**

- To another item or screen: the upload is stopped, as before. A *Save* that waits for it is dropped, so what was discarded isn't saved (“an item left while Save waits for its file is not saved”). Umbraco asks *Discard changes* only where something else on the item was changed: with only the file chosen it leaves at once, as before. That is read in the code and not tried.
- To another tab or language of the same item: the field goes, and its upload with it, as before. A *Save* that waits then goes on with what else was changed. Read, not tried.

**The other fields that send a file** are Umbraco's own, and keep the upload to themselves. What each does is in `1356`, which mends them in the fork.

**The first tests,** before the change: *Save* pressed twice while the file was held back made two requests, neither with the file.
