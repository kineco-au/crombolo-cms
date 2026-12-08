# 546 — The live site's pages and media, read-only, from its working copy

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L
**Depends on:** 545

## Story

As an editor on a working copy, I want to see the live site's pages and media as they
are published now, without signing in to it, so that I can tell what visitors see from
what I am still working on.

## Context

A working copy runs ahead of its live site: pages exist here that have not been applied
there, and pages there are older than their versions here. Today the only way to see
what is live is the live site's own back office, or the public page. The switcher (545)
gives the live site a side of its own.

## Shape

- **Content and Media are on both sides.** On this side they are as today. On the live
  side they show the live site's tree, pages and media items as published there, read
  as they are looked at over the remote protocol. Nothing is copied or cached.
- **Read-only throughout.** No save, publish, move, delete or upload is offered. A page
  shows its property values as text, when it went live and by which change, and its
  history there.
- **Where the two sides differ, the page says so.** A page that this site holds in a
  newer version says that, names the change or workspace that holds it where known, and
  links to the same page on this side. A page that exists only here is not in the live
  tree; a page deleted here and still live is, marked as removed on this side.
- **Open on this side** from any live page or media item, by its key.
- **Media made on the live site** (by a member or an extension) is listed there like any
  other, and marked as made there. Bringing one across is 548's.
- **Permissions:** this site's Content and Media rights decide who sees which, as start
  nodes do on this side. The client on the live site needs read for both.
- **The remote protocol** gains what reading a published tree, a page as published and a
  media item needs, offered by capability, so a live site on an older release says it
  needs a newer one.

## Decided in planning (2026-12-08)

1. **New read routes on the live site,** GET only, behind one capability, `published-items`:
   a published tree level (paged, each item with the change that last applied it and its
   ancestor keys), items by key, a page as published (values as text, its variants, the
   change that applied it, its history there), media lists (with `made=there`) and items,
   and a media item's file at a width. Built from what the live site has (page history and
   versions, the changes touching a page, the media library), under the person check the
   remote media routes use (Content or Media, never CI).
2. **Shown by plugin views,** not Umbraco's editors: Live Content and Live Media are sections
   on the live side (`cromboloSide: 'live'`, `allowedWith` Content and Media) with their own
   tree and an item view: values as text, "Live since … in change X", its history there, and
   Open on this side. Nothing that could save, publish, move or upload exists there.
3. **Newer here by change key:** the live change of each item is compared with this site's
   changes touching it, batched per tree level. The same key is the same; an older one is
   "Newer here", naming this side's newest change, or the workspace holding it where the
   person may see it, and linking to it; a key unknown here is "Changed on the live site"; a
   page missing or binned here but touched by a change here is "Removed on this side". Media
   made on the live site is "Made on the live site".
4. **Media files pass through this site,** after the same rights check as the item, streamed
   from the live site with its account; thumbnails at a width, and a plain Open on the live
   site link.
5. **Rights are checked here, by key:** the live site's account has Content and Media from the
   root; each answer carries ancestor keys, and this side keeps what the person may browse by
   their start nodes and permissions. Their start nodes are their roots; a start node only
   here shows nothing live below it. Each read names the person to the live site
   (`Crombolo-Acting-For`).
6. **A live site without the capability** leaves the live site answering: Live Content and
   Live Media say it needs a newer release in place of their tree, and the rest of the live
   side works.
7. **Paged and listed whole:** 50 a level (100 at most) with Load more; find through the live
   site's search and a media name filter; nothing cached. A page not published there is
   listed, marked "Not published there", and opens with no values.

What 547 to 549 take from it: `madeThere` and the media file route for 548; one frame, away
page and needs-a-newer-release page for every live section (547); one helper for a GET-only
read of the live site, paged `{ total, items }`, for 549.


- [x] The live side lists the live site's pages and media as published there, and opens
      each read-only.
- [x] A page newer on this side says so and links to it here; a page only here is absent
      from the live tree.
- [x] Nothing on the live side's Content or Media can change the live site.
- [x] A person sees only what this site's rights allow them.
- [x] A live site on a release without the capability says it needs a newer release.
- [x] Check and tests are clean, with a test against two real sites.

## Built

- **The live site** (`remote-published.ts`): GET-only routes behind `published-items`:
  `published/content` (paged, with `chain`), `items?keys=`, `published/content/{key}` (the live
  version's values as text, variants, the change that applied it, its history),
  `published/media`, `published/media/items`, `published/media/{key}` (`madeThere` where a
  member made it, `file.url`) and `published/media/{key}/file?width=`, resized as `/media/` is.
  The person check of the remote media routes, the account's own start nodes too, never CI.
- **This side** (`live-published.ts`): GET-only `<backoffice>/crombolo/api/live/…`, 405 for
  anything else. Content and Media grants; rights by `chain` (`canReadDocumentAt`, the media
  rules); the `here` mark from batched reads (`ChangeRepository.latestForPages`,
  `WorkspaceRepository.holdingPages`, nodes by key): `same`, `newer-here` (the change, or a
  workspace the person may see), `changed-there`, `removed-here`, `only-there`. Files streamed
  through, the time limit covering only the live site starting to answer. `liveReader` for 549.
- **The client:** a missing capability is `needs-newer-release` and leaves the live site
  answering (409 on this side), for every remote read, Members included.
- **The back office:** Live Content and Live Media (`live-content-section.js`, `live-tree.js`,
  `live-item-view.js`, `live-items.js`, `live-reads.js`), registered in code with a live site
  named; Media under Content as on this side (a fork change adds Live Media to `CROMBOLO_NO_TAB`),
  the row under the header showing both. `live-frame.js` is the frame, away page and
  needs-a-newer-release view for every live section. `sides.js`: a path both sides hold stays
  on this side; the switcher opens the live side at Content first.
- Known: a filtered level's `total` is approximate; `file.url` is the live site's request
  origin; media made in the live site's own back office is `only-there` without "Made on the
  live site".
- Tests: `live-published`, `live-published-sites` (two real sites, SQLite and Postgres),
  `live-pages`, and the live side's.
