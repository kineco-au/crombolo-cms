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
- [x] The dialog has the new card and logo, with today's words and its one *Sign in* button, waiting
      and not completed included. Signing in from it leaves the page underneath as it was.
- [ ] A person with two-factor, and one who signs in with an identity provider, sign in as before.
- [x] At a phone's width, in a short window and at 200% zoom, every field and button can be reached and
      nothing covers them.
- [x] Text and controls meet WCAG AA on every band of the sky they stand on. High contrast
      has no circles.
- [x] The page is dark and readable before its script has loaded. No pastry is left in the code.
- [ ] Password managers fill the page as before.
- [ ] Nothing on either names Umbraco (`tests/branding.test.ts`, `sign-in-dialog.browser.ts`).
- [ ] Browser tests for the page and the dialog, `docs/brand.md`, release notes.

## Implementation

- **Shared, in `plugin/sign-in/sunrise.js`:** `circles()` with `circlesStyles`, `logo()`, `markContrast()` and
  `sunriseStyles` (fields, buttons, words). The tokens are `--crombolo-sunrise-*` in `theme.css`.
- **The circles** are one CSS disc and its shadows, placed by one rule at every size (`docs/brand.md`, "The
  sign-in"), which is within a few per cent of the drawings. They stay with the window when a long form scrolls.
- **The page** (`assets/login.js`): the form stands a little above the middle, as drawn, and scrolls when a window
  is too short for it. The labels lose their required asterisk, which the drawings do not have; the fields are
  still required.
- **Before its script, or without scripts,** the page is dark with light words and the light-lettered logo.
- **The dialog** (`sign-in-dialog.js`): the card and the logo. How it signs in is untouched.
- **High contrast and forced colours** have no circles. A light forced palette gets the dark-lettered logo.
- **The focus ring** is the text's cream: the terracotta drawn is 2.3:1 on the lightest band.
- **Gap:** an identity provider's button has no logo of the provider's, as drawn for Microsoft: a provider is
  given to the page as a name and an address only.
- **Seen on a real site,** 2026-12-25: a sign-in, a wrong password, a session that ended and the sign-in from its dialog, which
  left the page as it was. Two-factor, a provider and a password manager have not been tried by hand; the browser tests run in CI.

## Notes

- **No command:** this changes how two screens look. `crombolo login` is not touched.
- No unit tests for the look itself.
