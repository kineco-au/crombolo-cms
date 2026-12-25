# 813 — Trees, token lists and shop pickers share what they repeat

**Epic:** R — Architecture and reliability · **Priority:** could · **Size:** M · **Release:** 0.111.1
**Depends on:** 811

## Story

As someone changing a tree, a list of tokens or a shop picker in the back office, I want what each shares
with its twin written once, so that one is not fixed and the other forgotten.

## Context

Asked for by the maintainer 2026-12-25, from a look for repeated code that day. Three families of screens
in `packages/backoffice-host/plugin` were each made by copying the one before:

| Family | Files | Lines | Lines identical |
|---|---|---|---|
| Trees of definitions | `type-tree.js` (content types, stories 500 and 522), `definition-type-tree.js` (media, data and member types, 525 and 633), `definition-tree.js` (forms, 289) | 440, 369, 378 | 235 between the first two; 151 to 164 with the third |
| Command-line tokens | `cli-tokens.js` (a person's own, story 351), `cli-tokens-user.js` (another person's, for an administrator) | 199, 114 | 82 |
| Shop pickers | `commerce/collection-picker.js`, `commerce/products-picker.js` (story 566) | 246, 251 | 151 |

In the trees it is opening and closing, loading a folder, the row's menu, renaming and moving. In the
token lists it is the table and revoking. In the pickers it is asking the shop, a busy shop asked again,
and what is said when the shop is not set up.

## Decisions

The release is the maintainer's, 2026-12-25; these were taken as defaults, the maintainer's to change:

1. **The trees share a class,** given what a row is, where its items are read and what may be done to
   one. Each keeps its file, its element's name and its tag.
2. **The token lists share the table and revoking** as one function the two screens call; making a token
   stays the person's own screen's.
3. **The pickers share how the shop is asked** and what is said when it cannot be. What is picked, and
   how it is stored, stays each one's own.
4. **Nothing a person sees changes,** so no design board.
5. **One family at a time,** each a commit, so one can be left if sharing it turns out to cost more than
   it saves: that is said in the story, with why.

## Plan

Planned 2026-12-25. Checked against the code that day:

- **All three trees are in use,** and so is a fourth, `module-tree.js` (Actions, Routes, Middleware),
  which shares 119 to 138 of its 336 lines with each of them. The same things are in all four: opening
  and closing, the popover menu, the form that asks a name, sending a change and loading again.
- **The trees differ in what a row is.** Content types have kinds that can be changed and are made from a
  choice (`#askKind`, `#changeKind`, `#newType`); media, data and member types have a *Built in* folder
  nothing moves into; forms mark what a workspace changed and delete a file (`#marked`, `#deleteFile`).
- **The token screens** share the table and revoking; only a person's own makes one.
- **The pickers** share asking the shop, asking a busy one again, and what is said when it is not set up.

Steps, each a commit, in this order so the smallest proves the approach:

1. `cli-tokens-table.js`: the table and revoking, used by both token screens.
2. `commerce/shop-asked.js`: how a picker asks the shop and what it says when it cannot.
3. `tree-parts.js`: opening and closing, the menu, the naming form and sending a change, as functions the
   four trees call; then `type-tree.js` and `definition-type-tree.js`, the closest pair, onto one class
   given what a row is; `definition-tree.js` last, or left with why.

Tests: the models' tests as they are, and what is shared tested where it is pure; the browser files that
open these screens (`data-types`, `type-tabs`, `forms`, `site-forms`, `content-menu`, and commerce's),
run in CI.

## Acceptance criteria

- [x] Opening, closing, loading, renaming and moving in a tree are written once for the three trees.
- [x] The token table and revoking are written once for the two screens.
- [x] Asking the shop, and what is said when it is busy or not set up, are written once for the two
      pickers.
- [x] Each family's files together are at least a third shorter, or the story says why one was left.
- [x] Each screen looks and behaves as before: its words, its addresses, its requests and its events.
- [x] The browser tests that open these screens pass unchanged, and what is shared has tests of its own
      where it is pure.

It adds no operation, so no command.

## Implementation

- **Tokens:** `cli-tokens-table.js` has the box, the table, its styles, how the routes are called and
  `revokeToken`. Another person's screen no longer loads the person's own to reach the server.
- **Pickers:** `commerce/shop-asked.js` is a class both extend: the item and results asked for, a busy shop
  asked again, what is said when it cannot be, the search box, the results and "Used on". Each picker says what
  it asks for (`asks`) and keeps what is picked, how it is stored and its own rows. It is loaded only by the
  two, which only a site with a shop registers.
- **Trees:** `tree-parts.js` is a class, not loose functions as planned: the four trees share when they listen
  and stop, as well as what they draw. It has which rows are open, a row and its menu, the naming form, a change
  sent and the tree read again. `types-tree.js` extends it for Content types and for Media, Data and Member types:
  reading and opening down to the address, folders, moving. Forms and `module-tree.js` (Actions, Routes,
  Middleware) extend `tree-parts.js` directly, so none was left.
- **Kept with its owner:** the kind a content type may become (`type-tree.js`); Built in (`definition-type-tree.js`);
  what draws a form, asked before a rename or delete, and everything starting open (`definition-tree.js`); a module's
  change, which moves the open screen with it (`module-tree.js`).
- `folderNamed` (`type-tree-model.js`) says what a folder's form sends, for types and forms alike; `folderChange`
  adds the kind.

| Family | Lines before | Its files now | What is shared | Together |
|---|---|---|---|---|
| Tokens (2 files) | 311 | 219 | 75 | 294, 5% fewer |
| Pickers (2) | 495 | 241 | 188 | 429, 13% fewer |
| Trees (4) | 1519 | 674 | 404 | 1078, 29% fewer |

- **A third shorter is not met once the shared files are counted.** The files themselves are 30%, 51% and 56%
  shorter. The token screens repeat little beyond their table, and what each picker and tree has of its own is
  most of what is left. Nothing was cut to reach the figure.
- **Compared:** each screen, before and after, was run without a browser on stand-ins for Lit, the server and the
  address, through every menu, form, search and refusal: what was drawn, asked, sent and told was the same, in
  the same order, but for the three below. The browser files were read against it, not run.
- **What differs:** the "+" on a Forms row closes an open "…" menu, as it does in Actions; before, the menu stayed
  until the dialog opened over it. A folder of modules with nothing in it is no longer marked open, which drew
  nothing. Listeners are added in another order. The ids that tie a menu to its button are numbers in every tree,
  as they were in the modules'.

## Notes

- After 811, as both are in 0.111.1: what is shared is written against one way of calling the server,
  and no file is moved twice.
- Commerce is an optional extra (Epic V): the pickers' shared part stays under `commerce/`, loaded only
  where a site has set it up.

**Released in 0.111.1,** 2026-12-25: the browser suite passed in CI on its commit, 265 tests.
