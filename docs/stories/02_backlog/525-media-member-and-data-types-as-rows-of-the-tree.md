# 525 — Media, member and data types as rows of the tree

**Epic:** U — The Components tab · **Priority:** should · **Size:** M
**Depends on:** 522, 527

## Story

As someone building a site, I want media types, member types and data types to look and
work like the rest of the tree, so that the tab is one tree and not two.

## Context

Below the plugin's own tree, Structure shows Umbraco's folder nodes for media types,
member types and data types, open, in another style. `522` leaves them as they are.
They are a workspace's own, as content types are (story `376`), so they stay in this
tab and do not move to Settings. After `527` they are kept in `components/`.

## What to build

- **Three rows of the same tree:** Media types, Member types, Data types, closed until
  opened, each with a count, with their folders.
- **No headings and no divider** between them and the rows above.
- **Making, renaming, deleting and moving** as each offers today.
- **Umbraco's three trees are taken out** of the tab.

## Acceptance criteria

- [ ] The tab's sidebar is one tree, closed at rest, of seven rows.
- [ ] A media type, a member type and a data type are opened, made and deleted from it.
- [ ] A data type's folders are shown, and a data type moved between them.
- [ ] In a workspace the rows list the workspace's own.
