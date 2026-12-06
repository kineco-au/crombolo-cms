# 523 — A new content type asks for its kind

**Epic:** U — The Components tab · **Priority:** must · **Size:** S
**Depends on:** 522

## Story

As someone making a type, I want to be asked what kind it is when I make it, so that I
choose between a page, a block and a composition knowing what each is for.

## Context

Each of the three headings has a "+" of its own today. With one list (`522`) there is
one place to make a type. The choice belongs to this step alone: it is not on a type's
Template tab or any other tab of its editor. Changing a type's kind later is `510`.

## What to build

- **"New content type"** on the Content types row and on a folder.
- **A step that asks for the kind first,** each with its icon and one line:

  | Kind | |
  |---|---|
  | Page | Has an address and a place in the tree |
  | Block | Used inside a page, or in the Library |
  | Composition | Fields shared by other types |

- **Then the type's editor,** new, of that kind, in the folder it was made from.

## Acceptance criteria

- [ ] New content type asks for the kind before anything else.
- [ ] Each kind makes a type of that kind, in the folder it was made from, and its file
      calls `pageType`, `blockType` or `composition`.
- [ ] Cancelling makes nothing.
- [ ] It is not offered where types cannot be changed.
