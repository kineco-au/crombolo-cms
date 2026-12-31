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

- [x] The maintainer has approved a design board with each screen and state listed above, and its link is here. *The link and version are above.*
- [x] The bin in Content, Media and the Library is a list, newest first, that says of each item what it is, where it was, who deleted it and when, how many went with it, and when it goes. *`recycle-bin-list.test.ts`, with ten thousand deleted pages read a page at a time.*
- [x] An item opened from it is read only, with what went with it. Nothing in the list or in the item offers an edit, a move, a sort or a publish. *`recycle-bin.browser.ts`, and the client's own *Read-only*.*
- [x] *Restore* puts it back where it was or where the person chooses, and says before it is confirmed that it comes back unpublished. *`recycle-bin-list.test.ts` and the browser test, for a place that is there, in the bin and gone. Media has no draft and comes back live, which the dialog says instead.*
- [x] Someone who may not restore, delete or empty isn’t offered it. What a person may not open isn’t named, and how many such there are is said. *`recycle-bin-list.test.ts`, "who the recycle bin is for".*
- [x] Each control is reached by keyboard and named to a screen reader. *Links, buttons, a search box, radio buttons and named regions. The browser test finds each by its role and name.*
- [x] No new `crombolo` command: `recycle-bin list`, `restore` and `empty` do all of it (`1151`, `1152`). No operation added: the screen calls theirs. *The rows and dialogs ask the plugin's own reading route, and `crombolo recycle-bin` does the same.*
- [x] A browser test. The guide’s page on deleting, English and Spanish. Release notes, and `bun run generate`. *`tests/browser/recycle-bin.browser.ts`. The guide had no page on deleting: its part is in the walkthrough *Go back, and plan ahead*.*

## Implementation

**Failing first:** `recycle-bin-list-model.test.ts`, as there was no model. The route's test was committed before the route and not run without it. The restore to the top level was found by the browser test, and its case in `recycle-bin-list.test.ts` failed for pages and media.

**What runs.** `bin-list.ts` and `bin-routes.ts` (`packages/server/src`) read the bin for whoever asks, on `binItems`' own reading in `undo.ts`. `recycle-bin*.js` in the plugin is the entry, the list, the facts, the buttons and the dialogs. How it behaves is in `docs/workspaces.md`, "The recycle bin in the back office".

**In the fork:** `crombolo-screen-foot`, a place at the foot of an item's screen, for what was deleted with it (`docs/backoffice-hosting.md`).

**Chosen here**

- **The top level is named as such.** On the Management API a null `target` for a page or a media item is where it was, and scripts rely on it, so choosing *Top level* put the item back where it was, or was refused with that place in the bin. The screen sends `top` beside it (`docs/changes.md`, "Restoring is a change").
- **The tag *In the recycle bin* is in the facts,** not beside the heading, which the plugin can't reach. The client's *Read-only* is there.
- **Media says *Live*** where a page says *Unpublished*. A Library item says nothing of who will see it, as it is on no address.
- **Where the person may not restore to the place it was in,** only another place is offered.
- **One deleted with something else** says with what, and has neither button.
- **In a workspace, and where content is changed on another site,** nothing is offered.
- **A search doesn't count what it left out,** as that would say that a hidden item has that name.
- **The item's *Actions* menu** has *Restore* and *Delete* too.

**In the pairs and sequences of `938`:** nothing, as no operation is added. Restoring, deleting and emptying are in them already.

**Found after it closed.** `recycle-bin/items/{key}/restore?to=` told of the place named without asking whether it may be opened: that a page of that id is there, and the member groups that may see it. It told the groups of the place the item was in too, where that is closed. Neither was in a release. A place that may not be opened is now answered as one that isn't there, with nothing on who will see it, and *Restore* leaves that line out. Restoring to one was refused already. The three routes are in the walk of `ids-ask-what-opening-asks.test.ts`, and `recycle-bin-list.test.ts` has both answers.
