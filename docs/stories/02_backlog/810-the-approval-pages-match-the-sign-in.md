# 810 — The approval pages match the sign-in

**Epic:** C — The backoffice, end to end · **Priority:** could · **Size:** S · **Release:** to be decided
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

Not drawn. The sign-in page's is approved: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 60 to 63. These pages say what is being
allowed and by whom, which is more to read than a password. They are drawn and approved by the
maintainer before they are built.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **Whether they change at all.** Recommended: yes, the same sky and pastry.
2. **Where the words stand.** Recommended: on the dark card of the dialog, over the sky, so that what is
   being approved is plain to read.

## Proposed

- The sky, the pastry and the colours are `808`'s, from the same files.
- What each page says, asks and sends does not change.

## Acceptance criteria

- [ ] Each of the three pages is as drawn, in each of its states: asking, allowed, refused, expired.
- [ ] What is being approved, and the buttons, can be read and reached on a phone, in a short window and
      at 200% zoom.
- [ ] Text meets WCAG AA. High contrast has no picture.
- [ ] Their browser tests pass with nothing changed but the look. Release notes.

## Notes

- **No command:** this changes how three pages look.
