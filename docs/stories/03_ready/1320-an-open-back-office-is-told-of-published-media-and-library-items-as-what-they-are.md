# 1320 — An open back office is told of published media and Library items as what they are

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1311

## Story

As an editor with the back office open, I want media and Library items that somebody else publishes to show their new names, so that I don't pick or link one by a name it no longer has.

## Context

Found by reading while building `1311`, 2027-01-01, and not tried for these kinds. `1311` tried it for a blueprint, which goes the same way.

**What is told today.** As a workspace is published, each open back office is told of each item in it, and every one but a blueprint is called a page: `Umbraco:CMS:Document` (`liveEventsFor`, `packages/content/src/events.ts`). So is what goes to the recycle bin or is deleted.

**What somebody sees.** The back office keeps the names it has looked up until it is told that the item changed, and for media and Library items it listens for `Umbraco:CMS:Media` and `Umbraco:CMS:Element`. In a back office somebody else has open, a picker or a list that had looked the item up keeps the old name until the page is reloaded.

**Media saved straight in Main** is told as media, by the request itself.

**Since 0.70.0,** by the code, the release in which a workspace first held media and Library items (`390`).

**Not affected:** webhooks and the site's own code. A publish has given them media's and Library items' own events since `1171`, and its test (`tests/media-announced-as-media.test.ts`) has the site's own handlers hear each item under its own kind only.

## Plan

1. The failing test first, as the second test of `tests/blueprint-announced.test.ts` does it: what open back offices are told as media and a Library item are made, renamed, binned and deleted by a publish.
2. `liveEventsFor` is given the item's kind since `1311`: name media and Library items there too.
3. A preview reloads when its own page changes. It is told of `Umbraco:CMS:Document` alone, so see that a page's still is.

## Acceptance criteria

- [ ] An open back office is told of media and Library items made, renamed, binned and deleted by a publish as what they are, and never as pages.
- [ ] A page published beside them is told as a page, and its open preview still reloads.
- [ ] No command or operation is added or changed, so nothing joins the pairs of `938`.
- [ ] Tested on SQLite and Postgres. Release notes.
