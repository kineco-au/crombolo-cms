# 1154 — The recycle bin is a list of what was deleted

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1114, 1149, 1151, 1152

## Story

As an editor, I want the recycle bin to show what was deleted, by whom, when, and how long I still have, so that I find what I want back and restore it.

## Context

**Decided by the maintainer, 2026-12-30:** the recycle bin is a list, not a place. The rows stay as they are, under the bin’s root, with their ids, versions and comments. Nothing in the bin can be edited, moved, nested, sorted or published, in Main or from a workspace. *Restore* is a change with no workspace (`1148`), to where the item was or to another place. *Delete permanently* and *Empty* stay. What is in the bin goes by itself after a number of days. Every command, protocol capability, Management API route and webhook that names the bin keeps answering.

**Nothing is built until the maintainer has approved a design board for it.**

## Plan

**What is so today.** Each of Content, Media and the Library has a *Recycle Bin* in its tree, drawn by the pinned Umbraco client (`recycle-bin` in its `documents`, `media` and `elements` packages; the Library’s is the client’s too). It opens as a tree, and an item in it as an ordinary page of the editor with *Save* and *Publish* hidden. It says nothing of who, when or where from. `crombolo recycle-bin list` does (`binItems`, `packages/server/src/undo.ts`).

**To draw:**

- The list, and empty.
- A row: name, kind, where it was, who deleted it and when, how many went with it, when it goes. One whose place is gone, one a change already restores, and one whose type is gone.
- An item opened from the list, read only, with what went with it below.
- *Restore*: where it goes, another place, who will see it.
- *Delete* and *Empty*, each with a plain confirmation. Decided by the maintainer, 2026-12-30: no *Delete permanently* box (`1036` is the command line's).

**To build:**

1. **What it reads:** a route of the plugin’s own under `/umbraco/crombolo/api`, from `binItems`, with pages, a search by name, `goesAt`, the number below and the change that restores it. It gives a person what the bin gives them today, and no more.
2. **The list,** `recycle-bin-list.js` with a pure `-model.js`, in place of the client’s collection at the bin’s root in the three sections. The tree keeps one *Recycle bin* entry that no longer opens out.
3. **An item opened** is the client’s own editor, read only by the rule of `1114`, with *Restore* and *Delete* in its bar. *Delete* and *Empty* ask with a plain confirmation, with no box.
4. **The client’s actions** on an item in the bin are replaced by the plugin’s: they call the same routes. What only the fork can change is one commit there, pushed to its branch first.
5. **What leads there:** a deleted row in a change’s page and in a workspace’s summary, whose links exist (`workspace-client.js`), open the item in the list.

**Tests,** the first failing first: `recycle-bin-list-model.test.ts` for each row and right; the route on both databases, with ten thousand deleted items; `backoffice-dialogs.test.ts`; a browser test that deletes, finds, restores and publishes.

**What may break.** An address of an item in the bin that somebody kept still opens it. An extension that adds to the client’s bin tree has no tree to add to: the release notes say so.

**Order and size.** L: three sections and the fork. The board can be drawn now, beside `1149`’s. Built after `1149` and `1152`. If the release is short, `1150` to `1153` work with the client’s own screens, and this can follow.

**Design board approved by the maintainer, 2026-12-30** (version `1798644139-da0b`, https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW): artboards 36 to 42 and 44, the recycle bin, with their words. The board's files are its record: build from them.

## Acceptance criteria

- [ ] The maintainer has approved a design board with each screen and state listed above, and its link is here.
- [ ] The bin in Content, Media and the Library is a list, newest first, that says of each item what it is, where it was, who deleted it and when, how many went with it, and when it goes.
- [ ] An item opened from it is read only, with what went with it. Nothing in the list or in the item offers an edit, a move, a sort or a publish.
- [ ] *Restore* puts it back where it was or where the person chooses, and says before it is confirmed that it comes back unpublished.
- [ ] Someone who may not restore, delete or empty isn’t offered it. What a person may not open isn’t named, and how many such there are is said.
- [ ] Each control is reached by keyboard and named to a screen reader.
- [ ] No new `crombolo` command: `recycle-bin list`, `restore` and `empty` do all of it (`1151`, `1152`). No operation added: the screen calls theirs.
- [ ] A browser test. The guide’s page on deleting, English and Spanish. Release notes, and `bun run generate`.
