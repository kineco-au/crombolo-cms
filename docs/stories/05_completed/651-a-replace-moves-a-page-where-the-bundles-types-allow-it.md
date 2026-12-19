# 651 — A replace moves a page where the bundle's types allow it

**Epic:** K · **Priority:** must · **Size:** S
**Depends on:** 613

## Story

As someone importing a whole site over the one I have, I want a page the bundle puts back under
a parent to be allowed there when the bundle's own types allow it, so that a replace brings the
site back as the file has it, rather than refusing it against the types it is about to replace.

## Context

Since 0.104.0 a whole-site replace takes the bundle's side of every difference, its place in the
tree among them (story 613: "Restoring a site from the same whole-site file a second time puts
back every page changed since"). A page the site has since moved, the recycle bin included, is
moved back to where the bundle has it.

A move is checked against the site's types as they are now, not as they will be once the bundle's
types are in (`checkBundle`, `packages/transfer/src/check.ts`, the place check that calls
`placementRefusal` for a page that already exists). A page new to the site is checked against
`typesAfter`, the types after the bundle (the same file, the check for a new page). So where the
bundle also brings the change to a type's allowed children, the same bundle that imports cleanly
onto an empty site is refused on a site that has an older version of it:

    move-refused: the bundle moves "Search", but "Search Page" isn't allowed under "Home".

Found importing a site in two parts: the first part's types did not allow those pages under
Home, the second, whole, bundle's types did, and its pages had been recycled in between. On
0.103.0 the place was taken by the three-way merge and the page was not moved, so it did not arise.

## Acceptance criteria

- [x] A move in a bundle that brings types is checked against `typesAfter`, as a new page is; the
      site's own types are asked only where the bundle brings none.
- [x] A move the bundle's types refuse is still refused, with the same message and code.
- [x] Tests: a replace whose types newly allow a page under a parent moves a page there from the
      recycle bin and from another parent; one whose types don't is refused; media likewise.

## Where it is

Built 2026-12-19.

- **The cause:** `checkBundle` asked a move of the site's types as they stood
  (`placementRefusal`), and a new page of the types as the import leaves them. The check made
  before anything is applied, the one `crombolo site import --replace` shows and stops on, so refused a
  move the bundle's own types allow. The import itself runs after the bundle's types are in,
  and did not refuse.
- **The fix:** a move goes through `misplacedUnder`, the rule a new page's place already used
  (`packages/transfer/src/check.ts`). It reads the types after the bundle where the bundle
  brings types and both the item's type and its new parent's are among them, and the site's
  otherwise. The code and the words of `move-refused` are unchanged.
- **Media:** the rule takes a media item too, read from `mediaTypesAfter`, which `typesAfter`
  (`packages/server/src/bundle-sections.ts`) now fills from the bundle's media types beside its
  page types. A new media item's place is not checked by it, as before.
- **Tests:** `tests/site-replace.test.ts`, "story 651", on both databases: a page and a media
  item moved to another parent, and then recycled, are put back where the file has them though
  the site's types refuse it; a file whose own types refuse the move is refused beforehand and
  by the replace, with the same message, and nothing moves. Both fail without the fix.
- **No CLI command:** nothing here is a new operation; `crombolo site import` and
  `crombolo content import` are the ones it changes.
