# 1274 — A picker doesn't name what is outside a person's start folders

**Epic:** I — Hardening · **Priority:** should · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who limits an editor to part of the site, I want what is linked to outside it not to be named to them, so that a link in a page they edit doesn't tell them what they may not open.

## Context

The back office asks for the name of what a picker holds by its id. The lookups answered for any id, to anybody signed in: the name of a page, a media item or a Library item, with its type, whether it is published and in the recycle bin, and what it is under. Those of addresses gave a page's address, a media item's file and the address its small picture comes from.

**Since which release, by the code:** every one of these addresses answered so in 0.3.0, the first release there is a tag of: `item/document`, `item/media`, `item/element`, `item/element/folder`, the `ancestors` of the first three and of the three trees, `document/urls`, `media/urls` and `imaging/resize/urls`. A run on 0.117.1 answered so for pages and media, in Main and in a workspace.

**A file with *Who can see it* set to the back office only:** its address was given to somebody who starts elsewhere, and the file wasn't. Opening it there was *not found* for them and for a visitor, and it opened for an administrator.

**Decided 2026-12-31**

- *A page you may not open*, or *An item you may not open* for media and the Library, with a lock. The link is kept and can be removed.
- Somebody with start folders reads the same for what is closed and for what is gone. Somebody who may open everything still reads *Not found*.
- Only what is outside the start folders is withheld. A page inside them with *Read* refused is named on purpose: "Pickers and trees name what is in the start folders whatever a page's own permissions, as Umbraco's do" (`docs/permissions.md`).
- A site with a picker set to ignore start folders goes on naming items of the kind that picker picks, as the picker shows them already. Turning the setting off ends that.

## Implementation

- **Test first:** `tests/picked-outside-the-start.test.ts`, where all 14 cases that ask the lookups failed.
- **`namedOf`** (`packages/api-management/src/named-items.ts`) splits the ids asked for into those that may be named and those that may not, by the start folders and by where the workspace asked from has each. The ten lookups use it, and so do the trees' `ancestors?descendantId=`, which tell what one item is in by its id. What a tree lists is as it was.
- **`kindsNamed`** says which kinds the site's data types name to everybody. It is read from Main's data types, as a picker's own request is.
- **The tests' list of what is named on purpose** (`tests/ids-ask-what-opening-asks.test.ts`, `989`) says that it is so inside the start folders only.
- **The screens** ask these lookups for every name they show, so nothing changed in the back office: a picker, the question when a link is removed, a block's label, and the user and group screens.
- **A `crombolo` command:** none reads these lookups, so none is changed, and there is no new one.
- **The pairs and sequences of `938`** try what is done to items. Nothing here does anything to one.

## Acceptance criteria

- [x] For a page, a media item and a Library item outside a person's start folders, the lookup answers with the words and a lock, in Main and in a workspace, and the same for one that is gone. `tests/picked-outside-the-start.test.ts`, “is said to be one they may not open, with a lock, as one that is gone is”, for each kind, and a Library folder.
- [x] Its address, its picture's address and what it is under are answered as for one that is gone. “nor is its address told, or what it is under”.
- [x] It goes by where the workspace has the item. “is asked of where the workspace has it”.
- [x] Somebody who starts at the top is told what they were. The first of these asks somebody who starts at the top too.
- [x] A page inside the start folders with *Read* refused is named. “a page inside them with Read refused is named, as its tree names it”.
- [x] With a picker of its kind that ignores start folders, an item is named; with one of another kind it isn't. “is named where a picker of its kind ignores start folders, and of no other”.
- [x] The words are in the picker and in the question when the link is removed, and removing it works. `tests/browser/picked-outside-start.browser.ts`, for a page, in a workspace.
- [x] The same tests pass on Postgres.
- [x] The release notes have it under `### Security`.
