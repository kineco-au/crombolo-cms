# 706 — A headless site filters and sorts pages by their own properties

**Epic:** F — Headless · **Priority:** should · **Size:** M · **Release:** —
**Depends on:** —

## Story

As a developer building a front end on the Delivery API, I want to filter and sort a listing
by a page's own properties, such as an event's date or an article's category, so that I can
build the listings a site needs with the standard query instead of writing an endpoint of my
own for each one.

## Context

A comparison on 2026-12-21 of Umbraco's ways of running custom server code from a page with
ours found this to be the one gap worth a story.

- **What we have.** `GET content` takes `fetch`, `filter`, `sort`, `skip` and `take`
  ([`delivery-api.md`](../../delivery-api.md), "Queries"). The filters are `contentType:`,
  `name:` and the create and update dates. The sorts are `createDate`, `updateDate`, `level`,
  `name` and `sortOrder`. Any other option is Umbraco's 400, `Filter option not found` or
  `Sort option not found`.
- **What Umbraco has.** Its Delivery API takes custom selector, filter and sort handlers. Each
  names a query option and reads a field that a content index handler adds to the index from
  a page's property values.
- **The workaround today** is a route handler or a named query
  ([`rendering.md`](../../rendering.md), "Route handlers", "Named queries"). That rebuilds
  paging, access to protected pages, cultures and caching by hand, and the front end leaves
  the Delivery API client for that one listing.
- **What can be reused.** Site search already keeps tag values by property and filters on
  them (story 588, [`search.md`](../../search.md), "Filters"). The Delivery API's media
  listing pages in the database with only the joins a filter needs (story 197).

## To decide when planned

1. **How a site declares one:**
   - **Declared in the config,** for example a `category` filter that reads the `category`
     property of the page types it is on, compared whole or as a range. The CMS indexes the
     values and checks the declaration when the site starts. It is simpler and can be
     checked, but it cannot do something a declaration has no word for.
   - **Code handlers,** as Umbraco has: a module that adds values to the index and turns an
     option into a condition. It can do anything, but it is code that runs on every query and
     on every publish.
2. **Which property editors can be filtered and sorted on,** and how each is compared:
   text, a number, a date, a true/false, a dropdown or tags, a content picker.
3. **Where the values are kept:** a table beside `node` written on publish, as the site
   search tables are, or a read of the published cache.
4. **Selectors** (`fetch`): whether the site may add its own beside `ancestors`, `children`
   and `descendants`, or whether filters are enough.
5. **Cultures:** which language a culture-varied property is read in. The request's
   language is the obvious answer, as for everything else.

## Acceptance criteria

- [ ] A site can declare a filter and a sort over a page property, and `GET content` takes
      them beside the built-in ones, combined with them as they are combined now.
- [ ] A page's values are kept up to date when it is published, unpublished, moved or deleted,
      and when its type changes.
- [ ] Access to protected pages and `total` behave as they do for the built-in filters.
- [ ] A declaration naming a property or page type that does not exist is refused when the
      site starts, with the name.
- [ ] An unknown option is still Umbraco's 400.
- [ ] The typed client (`crombolo generate`) knows the site's own filters and sorts.
- [ ] A command lists the site's filters and sorts. Where the declaration is in the config,
      `crombolo status` checks it. A content listing from the command line can use them.
- [ ] Tests on both databases. A paging test on a large tree shows the filter is served by
      an index.
- [ ] `delivery-api.md` and the release notes are updated.
