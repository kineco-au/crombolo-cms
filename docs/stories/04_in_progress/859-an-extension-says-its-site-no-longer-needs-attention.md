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

- [ ] Raised on an extension's screen, the event has the badge read again, and one no longer needed goes without a reload.
- [ ] Raised many times at once it makes one read, and one more for a later change, never a read for each.
- [ ] It reads what the site last learned, as the other causes do: it never checks the live site, or reads the Inbox's count.
- [ ] Hidden, the tab reads nothing until it shows. A read that fails leaves the badge as it was.
- [ ] `crombolo:inbox-changed` goes on doing what it does.
- [ ] No command: it is a signal within the back office.
- [ ] The event is in the supported API and `docs/backoffice-hosting.md`, beside *Read again*, with tests and release notes.
