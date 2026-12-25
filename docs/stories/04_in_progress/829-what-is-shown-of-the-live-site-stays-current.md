# 829 — What is shown of the live site stays current

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.113.0
**Depends on:** 545

## Story

As someone working in the back office, I want what it shows of the live site to be current, so that I don't act on
something that changed since I loaded the page.

## Context

Asked for by people who host Crombolo. Read in the code at 0.112.0:

- **The label between the two sites** (`between`, such as "3 waiting"), **why the live site isn't answering** (`state`) and
  **what waits there for review** are read as the back office loads (`live-site.js`, `liveSiteAtStart`), then only as a
  live-side section opens or *Try again* is pressed. "3 waiting" stays after someone publishes.
- **Reading them again sends the live site nothing.** `GET live-site` asks the site's and the extensions' handlers, two
  seconds each, and answers what this site last learned. Only `POST live-site/check` calls the live site.
- **The switcher, the line under the header and the Inbox's count** all show the one answer (`liveSiteState`).

## Decided

Maintainer, 2026-12-25: **the back office asks again by itself.** Not chosen: a signal the host or an extension sends, heard
by every open back office. It was this story as first written, and is far more for two labels: a list of names, limits for
each sender, a way in for service accounts, a command. It can be a story of its own if a few minutes proves too slow.

Taken as defaults, not asked:

- **Asked again** as the tab is shown again, after the person publishes, unpublishes or sends something for approval, as
  the Inbox changes for anyone, as the person moves to another section, and every five minutes while the tab is showing.
- **Never while the tab is hidden,** and never more than once in 30 seconds: one asked for sooner waits, and is made once
  the time is up, so the last change is not missed.
- **Always the read, never the check:** a live site that sleeps is not woken by it.
- **A read that fails** leaves what is shown.

## Plan

Planned and queued for 0.113.0 2026-12-25, after reading the code. Back-office code only.

1. **When it asks** is in a file with no DOM, tested alone: what asks, the 30 seconds, the hidden tab.
2. **What asks** is wired in `live-site.js`: `visibilitychange`, the `crombolo:published` event (`publishing-contract.js`),
   the Inbox's server event (`inbox-count.js`), `navigationend`, and a timer.
3. **One answer for all:** it sets `liveSiteState`, which the switcher, the line under the header and the Inbox's count
   already follow.
4. **Docs:** `docs/extensions.md`, "The live site", says when a handler is asked.

The switcher is two links always in view, not a menu, so nothing asks "as it opens".

## Acceptance criteria

- [ ] The label between the two sites, the reason the live site isn't answering and the Inbox's count change, with no
      reload, at each of the times above.
- [ ] None of them sends the live site a request.
- [ ] A hidden tab asks nothing, and everything that shows the answer shares one request.
- [ ] A site with no live site named makes no more requests than before.
- [ ] What is shown changes in place, without moving focus.
- [ ] A read that fails or is late changes nothing on screen.
- [ ] No command: it adds no operation.
- [ ] Unit tests of when it asks; `docs/extensions.md`, "The live site", says when a handler is asked; release notes.
