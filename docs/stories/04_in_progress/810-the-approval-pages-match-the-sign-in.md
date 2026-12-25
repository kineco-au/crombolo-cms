# 810 — The approval pages match the sign-in

**Epic:** C — The backoffice, end to end · **Priority:** could · **Size:** S · **Release:** 0.112.0
**Depends on:** 808

## Story

As someone asked to approve a command-line sign-in, an agent or a push, I want that page to look like
the sign-in page I came through, so that I can tell it is the same site asking.

## Context

Three pages stand beside the back office: `device.js`, `agent.js` (story 643) and `remote-approval.js`
(story 107), in `packages/backoffice-host/assets/`. Each is a plain card like the sign-in page's today,
and a signed-out person reaches them through it. Once `808` ships they are the only ones left with the
old look.

## Design

Approved by the maintainer, 2026-12-25: <https://claude.ai/artifact/WRDWdgrFxBtYEHpCdyYrLF>, artboard 75. The words are today's.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **They change,** with the sign-in page's circles.
2. **The words stand on the dialog's dark card,** over the circles, with the logo once, on the card.

## Proposed

- The circles and the colours are `808`'s, from the same files.
- What each page says, asks and sends does not change.

## Acceptance criteria

- [ ] Each of the three pages is as drawn, in each of its states: asking, allowed, refused, expired.
- [ ] What is being approved, and the buttons, can be read and reached on a phone, in a short window and
      at 200% zoom.
- [ ] Text meets WCAG AA. High contrast has no circles.
- [ ] Their browser tests pass with nothing changed but the look. Release notes.

## Notes

- **No command:** this changes how three pages look.
