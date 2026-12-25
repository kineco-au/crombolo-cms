# 829 — A host or an extension says that what it shows has changed

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 545

## Story

As someone working in the back office, I want what my host or an extension shows there to be current, so that I don't act on
something that changed since I loaded the page.

## Context

Asked for by people who host Crombolo. Read in the code at 0.112.0:

- **`liveSite.between` and `liveSite.state`** are asked for as the back office loads (`live-site.js`, `liveSiteAtStart`), then only as
  a live-side section opens or *Try again* is pressed.
- **The back office's live-update channel** (`server-events.ts`) sends to everyone connected. It keeps each socket's user, but has no
  way yet to send to some of them.
- **The host's line for each extension** (story `828`) will go out of date in the same way.

One signal for all of them saves each new place from needing its own.

## To decide, when planned

- **Which permission** a service account needs to send one.
- **Whether a signal from outside the site** has to be allowed in the site's config.

## Acceptance criteria

- [ ] A signal names what changed, from a known list, and carries no content. Each open back office asks again through the handler that
      already answers, as the person looking.
- [ ] It can be limited to named users; otherwise it reaches everyone who can see that place.
- [ ] Every open back office hears it, whichever server it is connected to.
- [ ] The site's own code can send it, an extension's server half can, for what that extension supplies alone, and a service account
      can over the Management API.
- [ ] Signals close together are combined, and there is a limit on how often one sender causes a new ask. The last one always takes effect.
- [ ] A missed signal does no harm: the next load is right.
- [ ] What is shown changes in place, without moving focus or losing anything typed, and a screen reader is told of a changed label
      politely.
- [ ] An unknown name is refused, saying which names there are.
- [ ] `liveSite.between` and `liveSite.state` use it, and `828`'s lines where that is built.
- [ ] A `crombolo` command sends one, in a site's own folder and with `--profile`, `-o json` included; it is in the CLI reference and
      run by a test.
- [ ] It is in the supported API, with `docs/bundles.md`, `docs/backoffice-hosting.md` and the release notes.
- [ ] Tests on SQLite and Postgres, with two servers on one database.

## Not in it

Counts on sections or tabs, and a page's status. They can join the list when something needs them.
