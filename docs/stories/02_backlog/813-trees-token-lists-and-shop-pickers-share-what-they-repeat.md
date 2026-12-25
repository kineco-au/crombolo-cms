# 813 — Trees, token lists and shop pickers share what they repeat

**Epic:** R — Architecture and reliability · **Priority:** could · **Size:** M · **Release:** 0.112.0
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

- [ ] Opening, closing, loading, renaming and moving in a tree are written once for the three trees.
- [ ] The token table and revoking are written once for the two screens.
- [ ] Asking the shop, and what is said when it is busy or not set up, are written once for the two
      pickers.
- [ ] Each family's files together are at least a third shorter, or the story says why one was left.
- [ ] Each screen looks and behaves as before: its words, its addresses, its requests and its events.
- [ ] The browser tests that open these screens pass unchanged, and what is shared has tests of its own
      where it is pure.

It adds no operation, so no command.

## Notes

- After 811, as both are in 0.112.0: what is shared is written against one way of calling the server,
  and no file is moved twice.
- Commerce is an optional extra (Epic V): the pickers' shared part stays under `commerce/`, loaded only
  where a site has set it up.
