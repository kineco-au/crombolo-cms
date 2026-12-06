# 526 — A type's Structure settings are under Settings

**Epic:** U — The Components tab · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As someone setting up a type, I want everything about it that is not its fields or its
template on one tab, so that I do not look in two places for a handful of settings.

## Context

A page or block type's editor has a Structure tab (allow at root, allow in the Library,
allowed child types, collection) and a Settings tab (vary by language, is an element
type, vary by segment, history cleanup), both in the back-office fork. Structure holds
four settings in two boxes, and a block type can change one of them. Decided 2026-12-06
(`structure-one-tree.md`): the tab goes. The Settings tab was drawn the same day.

## Decided when planning (2026-12-06)

- **Built in the back-office fork.** Umbraco's Settings view takes the Structure and
  Presentation boxes, its Structure views are removed, and media types get a Settings
  view. The change is mostly moving Umbraco's own code and hiding what a kind cannot use,
  so read-only, saving and localisation stay as they are. The fork is pushed before main.
- **What each kind shows,** from what each kind's file can hold (`unsayable` in
  `definition-write.ts` refuses the rest):

  | Box | Page type | Block type | Composition | Media type |
  |---|---|---|---|---|
  | Structure | Allow at root, allowed child types | Allow in the Library | — | Allow at root, allowed child types |
  | Presentation | Collection | — | — | Collection |
  | Data variations | Language; segment where the site uses segments | Language | Language | — |
  | History cleanup | Yes | Only when allowed in the Library | — | — |

- **History cleanup in plainer words,** through the plugin's localizations: "Clean up old
  versions" (on means clean up, the opposite of the stored `preventCleanup`), "Keep all
  versions for … days", "Then keep one a day for … days". The box's description goes.

## What to build

- **A type's tabs are Content, Template and Settings;** a media type's Content and
  Settings. Member types are unchanged.
- **Settings holds the boxes above, in that order,** and a box with nothing a kind can use
  is not shown. What a kind cannot use is hidden, not shown switched off, and "This is not
  applicable for an Element type" goes.
- **"Is an element type" goes.** Changing it is refused on save today; the kind is chosen
  when a type is made, and changed by `510`.
- **An old address of the Structure tab** opens Settings.
- **The browser tests** that open the Structure tab open Settings, and the docs that name
  it say Settings.

## Acceptance criteria

- [ ] A page type's Settings shows the four boxes, and each setting saves as it did.
- [ ] A block type's Settings shows allow in the Library and language variation, and
      History cleanup only once it is allowed in the Library.
- [ ] A composition's Settings shows language variation alone.
- [ ] "Clean up old versions" on saves `preventCleanup` off, and off saves it on.
- [ ] A media type has no Structure tab, and its settings are on Settings.
- [ ] No type's editor offers "Is an element type".
- [ ] The browser tests that used the Structure tab use Settings.
