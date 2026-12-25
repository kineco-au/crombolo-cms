# 813 — Trees, token lists and shop pickers share what they repeat

**Epic:** R — Architecture and reliability · **Priority:** could · **Size:** M · **Release:** to be decided
**Depends on:** —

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

Taken as defaults, the maintainer's to change:

1. **The trees share a class,** given what a row is, where its items are read and what may be done to
   one. Each keeps its file, its element's name and its tag.
2. **The token lists share the table and revoking** as one function the two screens call; making a token
   stays the person's own screen's.
3. **The pickers share how the shop is asked** and what is said when it cannot be. What is picked, and
   how it is stored, stays each one's own.
4. **Nothing a person sees changes,** so no design board.
5. **One family at a time,** each a commit, so one can be left if sharing it turns out to cost more than
   it saves: that is said in the story, with why.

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

- Best built after 811; it does not depend on it.
- Commerce is an optional extra (Epic V): the pickers' shared part stays under `commerce/`, loaded only
  where a site has set it up.
