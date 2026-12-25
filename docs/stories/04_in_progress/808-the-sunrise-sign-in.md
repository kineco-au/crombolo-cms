# 808 — The sunrise sign-in

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** 0.112.0
**Depends on:** —

## Story

As someone who works in the back office, I want signing in to look like Crombolo, on the page and when
my session ends, so that the first screen I see each day is its own and not a plain card.

## Context

The sign-in page (`packages/backoffice-host/assets/login.js`) is a card on a plain ground. The dialog
shown when a session ends (`plugin/sign-in/sign-in-dialog.js`, story 291) is a white box laid out like
it. Four alternatives were drawn on 2026-12-24, and the maintainer chose the fourth.

## State

Taken out of 0.111.0 on 2026-12-24 until the picture was settled, which it was on 2026-12-25. The page, the
dialog, their tests and docs are on the local branch `story-808`, with a pastry that now goes. Its browser
tests have not been run.

## Design

Approved by the maintainer, 2026-12-25, with its words: <https://claude.ai/artifact/WRDWdgrFxBtYEHpCdyYrLF>, artboards 71 to 74. They replace every
earlier artboard on that board, pastries included.

- **The page:** a dark sky in bands, concentric circles rising from the bottom edge. The logo, the fields and
  the button stand on it, in the middle of the window, with no card. There is no other picture.
- **The dialog:** a dark card over the page the person was on, blurred and dimmed, with the logo at the
  card's top left and no circles.
- **On a phone** the same.
- **Artboard 72, the page's other states:** the forgotten password, choosing a password, the two-factor
  code, and identity providers' buttons. A refusal is above the button, as it is today. No words are new.
- **Artboard 73, the dialog's** (built in `809`, but for waiting and a sign-in that did not complete).
- **Artboard 74, small windows and high contrast:** in a short window the fields go on one line. High
  contrast has no circles.

The logo drawn is the new one, story `823`. The page and the dialog show the served logo files, so either
story can land first.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **Which design.** Sunrise: the sky and the dark card.
2. **The dialog takes the password itself,** as drawn. That is story `809`, as it changes how signing in
   works. This story gives the dialog its new look with the button it has today, so it can ship alone.
3. **Themes.** Sunrise is dark in the light, dark and system themes alike. High contrast keeps plain
   colours, with no circles.
4. **The buttons are caramel.**

And on 2026-12-25:

5. **No pastry and no large logo,** on the page or the dialog: the circles alone.

The pages for approving a command-line sign-in, an agent or a push are story `810`.

## Proposed

- **The circles are CSS,** as on the branch, shared so that the approval pages (`810`) draw the same ones.
  The branch's `cromboloni.svg`, its `login-pastry` address and the room kept for it go.
- `backdrop.svg` stays for the client's own screens that use it.
- **Its colours are tokens** in `theme.css`, and `docs/brand.md` lists them.
- **They are decoration:** hidden from screen readers.
- **Nothing about signing in changes on the page:** the same fields, names, `autocomplete`, order of
  focus, messages and requests.

## Acceptance criteria

- [ ] The sign-in page is as drawn, on a wide window and on a phone, in each of its states.
- [ ] The dialog has the new card and logo, with today's words and its one *Sign in* button, waiting
      and not completed included. Signing in from it leaves the page underneath as it was.
- [ ] A person with two-factor, and one who signs in with an identity provider, sign in as before.
- [ ] At a phone's width, in a short window and at 200% zoom, every field and button can be reached and
      nothing covers them.
- [ ] Text and controls meet WCAG AA on every band of the sky they stand on. High contrast
      has no circles.
- [ ] The page is dark and readable before its script has loaded. No pastry is left in the code.
- [ ] Password managers fill the page as before.
- [ ] Nothing on either names Umbraco (`tests/branding.test.ts`, `sign-in-dialog.browser.ts`).
- [ ] Browser tests for the page and the dialog, `docs/brand.md`, release notes.

## Notes

- **No command:** this changes how two screens look. `crombolo login` is not touched.
- No unit tests for the look itself.
