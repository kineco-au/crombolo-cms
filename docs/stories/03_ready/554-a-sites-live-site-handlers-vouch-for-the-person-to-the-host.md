# 554 — A site's live-site handlers vouch for the person to the host

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S
**Depends on:** 178, 372, 545

## Story

As a host whose site names a live site, I want the site's `liveSite` handlers to be able to
ask me, as the person looking, what to show between the two sides and why the live site
isn't answering, so that the switcher can say what I know about that person's site, such
as how much is waiting to go live, without the site's code holding a credential of its own.

## Context

Story 178 lets the back office vouch for its user to a host: the browser asks
`POST <backoffice>/crombolo/api/host-token` and gets a short-lived token, signed with the
site's host key, naming the person (and, from 372, their account at the host). A
back-office screen uses it to call the host as the person.

Story 545 asks the site's own `liveSite.state` and `liveSite.between` handlers on the
server, given `{ principal, signal }`. What they say often comes from the host: whether the
live site is asleep, how much is waiting to go live. A handler has no way to vouch for the
person: the host token is issued only to the browser, and the signing key is the CMS's.
A site could sign tokens itself with the key from its environment, but that copies the
token's format into site code and gives site code the key's use.

## Decided

- **The context gains `hostToken()`:** a promise of a host token for the principal, exactly
  as `POST <backoffice>/crombolo/api/host-token` would issue it to that person's browser
  (same claims, lifetime and audience), or `undefined` where the site has no host
  configured or the principal is not a person.
- **The same limits:** tokens issued here count against the person's host-token rate, and
  a refused issue resolves `undefined` rather than throwing, so a handler can answer
  without it.
- **Nothing else changes:** the handlers are asked when they are today, under the same
  time limit, and their answers are used as before.

## Decided in planning (2026-12-09)

- **The site's own handlers only.** `hostToken()` is on the context of the handlers in the
  site's `backoffice.liveSite` (crombolo.config.ts). An extension's `liveSite` handlers run in
  its own process and may be someone else's code, so they don't get it; an extension calls
  the host from the browser with 178's token, as today.
- **Reused while fresh.** The server keeps the last token it issued to a handler for each
  person, in memory, and hands it out again until a minute before it expires (4 of its 5
  minutes), so the handlers cost about one issue every 4 minutes per person against the
  rate, whatever they do. Issuing is `issueHostToken` as the route does it (`server.ts`
  `apiHostToken`), shared rather than copied.

## Acceptance criteria

- [ ] A `between` handler on a site with a host gets a token that the host's check
      (178's verification) accepts as the person, naming their account at the host where
      372 does.
- [ ] Without a host, or for a principal that is not a person, `hostToken()` resolves
      `undefined`.
- [ ] Past the person's rate, `hostToken()` resolves `undefined` and the handler's answer
      is still shown.
- [ ] Called again within 4 minutes, `hostToken()` answers the same token and counts
      nothing against the rate; after that, a new one.
- [ ] An extension's `liveSite` handler has no `hostToken()`.
- [ ] docs/extensions.md, "The live site", and docs/configuration.md's host section
      describe it; a test covers both handlers using it.
