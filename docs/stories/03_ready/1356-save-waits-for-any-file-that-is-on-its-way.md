# 1356 — Save waits for any file that is on its way

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1355

## Story

As an editor, I want *Save* to wait for a file I have just chosen wherever I chose it, so that I don't have to watch the upload or save twice.

## Context

`1355` has *Save* wait in a media item that varies by language, whose file field is Crombolo's. The other fields are Umbraco's own, and keep their upload to themselves: the plugin can't see it without patching them, which `tests/plugin-boundary.test.ts` refuses. Decided by the maintainer, 2027-01-01: the fork stays as it is for 0.118.0, and the rest is this story.

**Tried in the back office,** 2027-01-01, with the upload held back and *Save* pressed:

- **A file field on a page:** the page is saved without the file. Once the file has arrived it shows in the field, unsaved, and nothing is said. Saving again keeps it.
- **A new *File* and a new *Image*** that don't vary by language: refused with *Value cannot be empty*, though the file is on its way. Nothing is saved.

**Only read in the code:**

- **The image cropper** is the field of *Image* and can be put on any type. It has its value only once the file has arrived, as the upload field has, so on a page it should be saved without its picture.
- **A file field in a Library item, a member or a block** is the same field as a page's.
- **The picture of a profile** saves itself and has no part in that screen's *Save*, so nothing is lost.

## Plan

- **A small commit in the fork:** the dropzone (`umb-input-dropzone`) tells the workspace it is in that a file is on its way and when that has ended, whichever way it ended. The workspace's save waits for it, in the one place that every kind of content saves through (`_handleSave`), and so do *Save and preview* and anything that publishes what is on the screen.
- **In a block,** the block's own *Submit* waits, as that is what takes its value.
- **Another tab or language of the same item** is opened without stopping the upload, or *Save* waits for it there too. Today it stops the upload, and a *Save* that waits goes on without the file (read in `1355`, not tried).
- **`1355`'s own handling goes** where the fork's covers it: what the field tells in `media-language-file.js`, `_handleSave` in `media-language-workspace.js` and `uploads-under-way.js`. Its browser tests stay, and pass as they are.
- No new text on the screen.

## Acceptance criteria

- [ ] *Save* pressed while a file is on its way saves with the file, once: on a page, in a Library item, in a *File* and an *Image*, in the image cropper on a page, and in a block.
- [ ] Where the upload fails or is cancelled, *Save* goes on as with no file chosen.
- [ ] An item left while *Save* waits is not saved.
- [ ] Going to another tab or language of the same item while a file is on its way loses no file.
- [ ] The browser tests of `1355` pass with its own handling gone.
- [ ] The fork's branch is pushed before `main`, and the back office is built from it.
- [ ] No command and no operation is added, so nothing joins the pairs and sequences of `938`.
- [ ] The known fault of 0.118.0 is answered in the release notes.
