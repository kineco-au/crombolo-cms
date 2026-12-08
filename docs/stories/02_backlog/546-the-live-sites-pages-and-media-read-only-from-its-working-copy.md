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

## Acceptance criteria

- [ ] The live side lists the live site's pages and media as published there, and opens
      each read-only.
- [ ] A page newer on this side says so and links to it here; a page only here is absent
      from the live tree.
- [ ] Nothing on the live side's Content or Media can change the live site.
- [ ] A person sees only what this site's rights allow them.
- [ ] A live site on a release without the capability says it needs a newer release.
- [ ] Check and tests are clean, with a test against two real sites.
