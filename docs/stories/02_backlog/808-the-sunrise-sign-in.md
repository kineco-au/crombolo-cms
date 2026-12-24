# 808 — The sunrise sign-in

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** —

## Story

As someone who works in the back office, I want signing in to look like Crombolo, on the page and when
my session ends, so that the first screen I see each day is its own and not a plain card.

## Context

The sign-in page (`packages/backoffice-host/assets/login.js`) is a card on a plain ground. The dialog
shown when a session ends (`plugin/sign-in/sign-in-dialog.js`, story 291) is a white box laid out like
it. Four alternatives were drawn on 2026-12-24, and the maintainer chose the fourth.

## State

Taken out of 0.111.0 by the maintainer on 2026-12-24, until the design of the picture is settled. All but
the picture is built, on the local branch `story-808`: the page, the dialog, their tests and docs. Its
browser tests have not been run. The branch still has a stand-in pastry.

**Settled:** the page's layout, and the dialog (a dark card with the logo and no picture).

**Not settled:** the picture behind the page. The latest is artboard 69, drawn as the maintainer asked and not yet
approved as a whole:

- A flat drawing of a cromboloni with no glaze, chosen over glazed ones (artboards 67 and 68).
- It comes up from the bottom edge and is cut by it, on a phone (drawn at 390 by 844) as on a big screen.

Artboards 60, 61 and 63, and 64 for story `810`, still show an earlier picture: they are redrawn with this one
once it is approved.

Where the sections below differ about the picture, this one is right.

## Design

Approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 60,
"Sign in: sunrise". Artboards 57 to 59 are the ones not taken.

- **The page:** a dark sky in bands, with a cromboloni rising from the bottom edge like
  the sun. The logo, the fields and the button stand on the sky, with no card.
- **The dialog:** a dark card over the page the person was on, blurred and dimmed, with the
  logo at the card's top left. No pastry.
- **On a phone** the same, with the pastry lower and smaller.

The rest, approved 2026-12-24 with its words:

- **Artboard 61, the page's other states:** the forgotten password, choosing a password, the two-factor
  code, and identity providers' buttons. The pastry sits lower when a step needs more room. A refusal
  is above the button, as it is today. No words are new.
- **Artboard 62, the dialog's** (built in `809`, but for waiting and a sign-in that did not
  complete): waiting, a wrong password, a sign-in that did not complete, the
  two-factor code, a person who signs in with a provider, and *Not you?* with unsaved changes. New
  words: "Sign in as someone else?", "Your unsaved changes on this page will be lost.", "Cancel" and
  "Continue".
- **Artboard 63, small windows and high contrast:** in a short window the fields go on one line and
  the top of the pastry shows; with no room for it, it goes and the sky stays. High contrast has no
  picture.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **Which design.** Sunrise, artboards 60 to 63.
2. **The dialog takes the password itself,** as drawn. That is story `809`, as it changes how signing in
   works. This story gives the dialog its new look with the button it has today, so it can ship alone.
3. **Themes.** Sunrise is dark in the light, dark and system themes alike. High contrast keeps plain
   colours, with no picture.
4. **The buttons stay caramel.** The pastry has no glaze.
5. **The dialog has no pastry,** only the logo at its top left.
6. **The pastry is a flat drawing.** A fairly realistic one was tried and not kept.

The pages for approving a command-line sign-in, an agent or a push are story `810`.

## Proposed

- **The picture is one SVG of ours,** in `plugin/branding/` beside the others, with the pastry in its
  own file so that the page and the approval pages (`810`) draw the same one. Nothing is fetched from another site.
- **It is served as the marks are,** through `graphics.ts`. `backdrop.svg` stays for the other places
  that use it, or goes if none are left.
- **Its colours are tokens** in `theme.css`, and `docs/brand.md` lists them.
- **It is decoration:** hidden from screen readers, and the form works before it has loaded or if it
  never does.
- **Nothing about signing in changes on the page:** the same fields, names, `autocomplete`, order of
  focus, messages and requests.

## Acceptance criteria

- [ ] The sign-in page is as drawn, on a wide window and on a phone, in each of its states.
- [ ] The dialog has the new card and logo, with today's words and its one *Sign in* button, waiting
      and not completed included. Signing in from it leaves the page underneath as it was.
- [ ] A person with two-factor, and one who signs in with an identity provider, sign in as before.
- [ ] At a phone's width, in a short window and at 200% zoom, every field and button can be reached and
      the picture covers none of them.
- [ ] Text and controls meet WCAG AA on every band of the sky they stand on. High contrast
      has no picture.
- [ ] With the picture blocked, the page is still readable on a dark ground.
- [ ] Password managers fill the page as before.
- [ ] Nothing on either names Umbraco (`tests/branding.test.ts`, `sign-in-dialog.browser.ts`).
- [ ] Browser tests for the page and the dialog, `docs/brand.md`, release notes.

## Notes

- **No command:** this changes how two screens look. `crombolo login` is not touched.
- No unit tests for the look itself.
