# 859 — An extension says its site no longer needs attention

**Epic:** G — Trusting and extending bundles · **Priority:** could · **Size:** S · **Release:** 0.115.0
**Depends on:** 830

## Story

As someone who has just dealt with what needed attention, I want the mark by the site's name to go, so that it doesn't contradict
the screen I am looking at.

## Context

Asked for on 2026-12-26 by people who host Crombolo. An extension's `liveSite.attention` puts a badge after the site's name (story
`830`), and its own screen is where a person sees to it. The badge is read again only as story `829` says
(`docs/backoffice-hosting.md`, *Read again*): after a publishing call, an Inbox change, moving to another section, or five
minutes, and at most once in 30 seconds. So it goes on saying "1 needs attention" beside a screen saying nothing does.

An extension can raise `crombolo:inbox-changed` to the same end, which reads the Inbox's count again for nothing and is not
documented as theirs to use.

## Decisions

Taken as defaults, not asked:


- A window event, `crombolo:live-site-changed`, with no detail, documented for extensions.
- It is answered sooner than the 30 seconds, but no more than once in 2 seconds, however often it is raised.

## Acceptance criteria

- [x] Raised on an extension's screen, the event has the badge read again, and one no longer needed goes without a reload.
- [x] Raised many times at once it makes one read, and one more for a later change, never a read for each.
- [x] It reads what the site last learned, as the other causes do: it never checks the live site, or reads the Inbox's count.
- [x] Hidden, the tab reads nothing until it shows. A read that fails leaves the badge as it was.
- [x] `crombolo:inbox-changed` goes on doing what it does.
- [x] No command: it is a signal within the back office.
- [x] The event is in the supported API and `docs/backoffice-hosting.md`, beside *Read again*, with tests and release notes.

## Implementation

- `live-site-asks-model.js`: `soon()`, beside `ask()`, reads 2 seconds after the last read of any cause, or at once if that is past.
  It goes by the timer always, so what is raised at one moment is one read, and takes the place of a read waiting for its 30
  seconds. One raised while the tab is hidden, or waiting as it was hidden, is read as the tab shows.
- `live-site.js`: `keepCurrent` hears `crombolo:live-site-changed`. The read is `readAgain`, as for the other causes.
- `LIVE_SITE_CHANGED` is exported from `@crombolo/crombolo/workspace`, the subpath for back-office code, and is in
  `docs/api/surface.json`. `docs/extensions.md`, "The live site"; `docs/backoffice-hosting.md`, beside "Read again".

**Choices.** The name is exported beside the workspace's rather than from a subpath of its own. Raising the event by its name, with
nothing imported, does the same.

**Gaps.** Seen by hand with the site's answer stood in for: thirty raised at once made one read, the badge went without a reload, a
failed read left it, and neither the Inbox nor the live site was asked. No browser test was added: the timing and the listening are
unit tested.
