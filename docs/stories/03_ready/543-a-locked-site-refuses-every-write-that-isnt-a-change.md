# 543 — A locked site refuses every write that isn't a change

**Epic:** E — Cross-cutting · **Priority:** must · **Size:** XL
**Depends on:** 388

## Story

As the owner of a site whose content is locked, because it takes content only from another
site by changes, I want every way of writing content, media, schema and settings refused
on it, so that nothing exists only there that the site it takes content from should have
made.

## Context

`content: locked` (`CROMBOLO_CONTENT`, story 388) refuses a write when its Management API
operation is in `WORKSPACE_OPERATIONS` (`document-writes.ts`), the operations a workspace
holds. It is a list of what to refuse, so anything not on it is let through. On 0.95.3, 154
of the contract's 215 write operations are not on it. Many of those rightly aren't content
(users, two-factor, telemetry, validation, cache rebuilds, health checks), and some are
refused by other checks (a type needs a workspace). The rest write content on a locked site:

- copying a page, rolling a page or a Library item back, publishing with descendants;
- restoring from the recycle bin;
- a page's domains and notifications;
- Library and blueprint folders;
- copying, moving and importing types and data types, and importing the dictionary.

Other ways of writing never pass through the Management API's scope:

- the site's own code writing pages (`site().content`);
- an extension's media capability, as a member or as a user;
- the remote routes for the media library, undo and schema edits;
- installing, upgrading and removing an extension, which writes pages, types and files.

## Decided (2026-12-08)

1. **Routes are declared tables.** The remote protocol's routes (`routed()` in `remote.ts`
   and the `remote-*.ts` modules) and the back office's own `/crombolo/api/…` routes
   (`server.ts`) become tables, each route `{ method, path, lock, handle }`, matched by a
   small dispatcher. The Management API is classified by operation id. `site().content`'s
   writes and each extension capability that writes are classified the same way. Rejected:
   a gate that refuses whatever isn't on an allow-list, and a classification list kept
   beside unchanged routing, which can't see a route nobody listed.
2. **Two classes: `content` and `allowed`.** `content` is refused on a locked site;
   `allowed` is let through, whether it is data the locked site owns (members, form entries,
   uploads, recorded redirects) or not content at all (users, sign-in, operational calls).
   The docs list of what a locked site takes itself is written by hand.
3. **An extension is installed, upgraded or removed on a locked site only at the version
   installed where content is edited.** The locked site reads that site's installed
   extensions over its remote protocol, `GET <api>/environments/{id}/installed`
   (`bundle-manage`, story 241: each one's `packageName` and `version`, at access level
   `read`), signing in by client credentials as 444 and 542 do: `members.client` where set,
   else a new `content.client`, at `contentEditedAt`. A remove is allowed once that site no
   longer lists it. A site without the capability needs a newer release; one not answering
   refuses the install, saying so (461). Rejected: Umbraco's manifest list
   (`GET /manifest/manifest`), which ties the check to the vendored contract's response shape
   and to each install writing its id and version into its manifest.
4. **Settings and hand-made redirects are `allowed` until 544,** each marked as 544's, which
   turns them to `content` once they travel in a change.
5. **One story,** the routing conversion included.

## Shape

- **Every write is classified.** Each Management API write operation, each remote and
  back-office route, `site().content`'s writes and each extension capability that writes
  carries `content` or `allowed`.
- **A test fails when a write is unclassified,** so a new operation or route can't open the
  lock by being forgotten: the tables require a class, and the Management API's write
  operations in `OpenApi.json` are each classified once.
- **The conversion changes no behaviour** on an unlocked site: the same routes answer the
  same, 404 and 405 included.
- **Allowed on a locked site:**
  - a member's sign-up, profile and password, and members through the Management API;
  - form entries and their files;
  - a member's or visitor's upload through an extension's media capability, as a member;
  - emptying the recycle bin;
  - the redirects the site records itself when a page moves;
  - users, user groups' members and sign-in;
  - until 544: SEO, e-mail, extension settings, media access settings and hand-made
    redirects;
  - installing, upgrading and removing an extension at the content site's version.
- **A change still applies,** by the exchange the site takes changes by, as now.
- **The refusal** says where content is edited (`contentEditedAt`), as the lock's does now.
- **Site code:** `site().content`'s writes are refused on a locked site with that refusal,
  and reads go on.

## Acceptance criteria

- [ ] The remote and back-office routes are declared tables, and every test passes as before
      on an unlocked site.
- [ ] Every write the site has is classified, and a test fails on one that isn't.
- [ ] Each content write in the lists above is refused on a locked site, naming where
      content is edited, and works on an unlocked one.
- [ ] The allowed writes still work on a locked site.
- [ ] An extension installs, upgrades or is removed on a locked site only at the version the
      content site's installed list names; another version is refused naming that site, and
      a site not answering is said.
- [ ] A change applies on a locked site as before.
- [ ] `site().content` writing on a locked site is refused, and its reads work.
- [ ] `docs/configuration.md` lists what a locked site takes and from where. Check and tests
      are clean.
