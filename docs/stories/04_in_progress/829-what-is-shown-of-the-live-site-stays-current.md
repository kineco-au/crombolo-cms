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
- [x] None of them sends the live site a request.
- [x] A hidden tab asks nothing, and everything that shows the answer shares one request.
- [ ] A site with no live site named makes no more requests than before.
- [ ] What is shown changes in place, without moving focus.
- [x] A read that fails or is late changes nothing on screen.
- [x] No command: it adds no operation.
- [x] Unit tests of when it asks; `docs/extensions.md`, "The live site", says when a handler is asked; release notes.

## Implementation

- **When it asks** is `live-site-asks-model.js`, no DOM, tested with a clock the test turns
  (`tests/live-site-asks.test.ts`, `tests/support/test-clock.ts`). The read at load counts as the first, so
  nothing asked in the first 30 seconds is made before then. A wait already pending takes every ask after it.
  Each read starts the five minutes again. Hiding the tab drops the pending ask and the timer; showing it
  asks, at once or once 30 seconds from the last read are up.
- **What asks** is `keepCurrent` in `live-site.js` (it answers `ask` for the server event, observed in
  `onInit`), started by `onInit` only after an answer names a live
  site, so a site with none starts no timer and adds no listener: `visibilitychange`, `crombolo:published`,
  `crombolo:inbox-changed` (raised by the Inbox's server event, by sending for approval and as the tab shows),
  and `navigationend` when the section changes (`section/<x>` or `live/section/<x>`); a move within a section
  does not ask.
- **The read** is `readAgain`: the same `GET <plugin>/api/live-site`, never the check. It shows its answer
  only if it answered, if no newer read began and if nothing else set `liveSiteState` while it was out (a check,
  the Inbox's list); an answer equal to what is shown tells no one. The switcher, its mark and the Inbox's count
  follow `liveSiteState` already; nothing else changed for them.
- **Docs:** `docs/extensions.md`, "The live site", "When they are asked"; `docs/backoffice-hosting.md`, "The two
  sides", "Read again"; release notes.
- **Anyone's publish:** the server tells every open back office `Crombolo:Published` `Changed` (no key
  but the zero one, nothing else) once a commit whose writes put a page live or took one down:
  `published` (scheduled ones included), `createdAndPublished`, `savedAndPublished`, `branchPublished`
  with a page that went live, and `unpublished` (`changesWhatIsLive` in `content-events.ts`, through a
  new `onPublished` hook in core.ts that server.ts sends on the event hub as the Inbox's event is). A save,
  a schedule set, a move, a sort, a rollback, trashing and deleting do not. The back office follows it as
  `inbox-count.js` follows `Crombolo:Inbox` and calls the same `ask`. It is anyone's publish, bounded by the
  30 seconds and the hidden tab. The node that wrote tells its back offices at once, and the other nodes
  by an `inbox` instruction saying `published` (`publishedChanged` in `cluster.ts`), as a release's change
  reaches them: a person's socket and their publish need not be on one node. Library elements, which have a
  sink of their own, do not raise it.
- **Gap:** the live Inbox count (`toReview`) and the state come from what this site last learned from the live
  site, which only a check or a live Inbox read changes; a read shows that, and an extension's `state` and
  `between` as they answer now.
- **Seen** on a site naming a live site that does not answer: one `GET` at load; a move to another section
  inside 30 seconds of load read at 30 seconds; `crombolo:published` read at once; a hidden tab asked nothing for
  a publish and a move, and read as it showed; no `POST …/check` at all. In an editor more than 30 seconds after the last
  read, *Save* made no read; *Save and publish* (`update-and-publish`) was followed by `Crombolo:Published` on the
  event hub and one `GET`, in the same second. Not seen: a label changing on screen
  (no handler answering `between` there), focus kept, and a site with no live site named (read in the code).

