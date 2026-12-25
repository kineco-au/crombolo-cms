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

- [x] Each of the three pages is as drawn, in each of its states: asking, allowed, refused, expired.
- [x] What is being approved, and the buttons, can be read and reached on a phone, in a short window and
      at 200% zoom.
- [x] Text meets WCAG AA. High contrast has no circles.
- [ ] Their browser tests pass with nothing changed but the look. Release notes.

## Implementation

- **Shared by the three, in `plugin/sign-in/approval-page.js`:** `approvalPage()` draws `808`'s circles, the card and the logo
  round what a page says, and `approvalStyles` has the card. `sunrise.js`, the sign-in page and the dialog are untouched: the
  dialog's card is wider, with no edge and its logo at the left.
- **The shell** (`renderStandaloneShell`) has the sign-in page's dark ground before its script. Only these three use it.
- **Three colours more** in `theme.css`, in `docs/brand.md`: secondary text, a choice's edge and the card's edge.
- **Where the page's words differ from the drawing's, the page's stay.** A wrong code says *It may have expired or been used. Start
  the sign-in again from the command line.*
- **A refused code's field is marked,** as drawn, but not when the server could not be reached.
- **As drawn, and different from before:** *Continue* is caramel, a push's *Decline* is plain and not red, the code is not in a
  fixed-width face, a finished sign-in's words are not green, and the code's label has no asterisk (it is still required).
- **The focus ring of a choice** goes round the whole choice.
- **Seen on a real site,** 2026-12-25: the command line's and the agent's pages in every state, and the push's with its answers made up in the
  browser; seven window sizes, High contrast, both forced palettes, and axe with nothing found in light, dark and High contrast.
- **Gap:** a real push waiting for approval has not been tried by hand. The browser tests run in CI:
  `approval-pages.browser.ts` is new.

## Notes

- **No command:** this changes how three pages look.
