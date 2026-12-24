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

## Design

Chosen by the maintainer, 2026-12-24: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 60,
"Sign in: sunrise". Artboards 57 to 59 are the ones not taken.

- **The page:** a dark sky in bands, with a caramel-glazed cromboloni rising from the bottom edge like
  the sun. The logo, the fields and the button stand on the sky, with no card.
- **The dialog:** a dark card over the page the person was on, blurred and dimmed, with the pastry
  coming up from behind the card.
- **On a phone** the same, with the pastry lower and smaller.

The rest, drawn 2026-12-24 and not yet approved:

- **Artboard 61, the page's other states:** the forgotten password, choosing a password, the two-factor
  code, and identity providers' buttons. The pastry sits lower when a step needs more room. A refusal
  is above the button, as it is today. No words are new.
- **Artboard 62, the dialog's:** waiting, a wrong password, a sign-in that did not complete, the
  two-factor code, a person who signs in with a provider, and *Not you?* with unsaved changes. New
  words: "Sign in as someone else?", "Your unsaved changes on this page will be lost.", "Cancel" and
  "Continue".
- **Artboard 63, small windows and high contrast:** in a short window the fields go on one line and
  the top of the pastry shows; with no room for it, it goes and the sky stays. High contrast has no
  picture.

## Decisions

Taken:

1. **Which design.** Sunrise, artboard 60 (2026-12-24).

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **Whether the dialog takes the password itself.** It is drawn that way. Today it has one button,
   which opens the sign-in page in a pop-up. Recommended: as drawn, for a person with a password here,
   with a second step in the card for a two-factor code. A person who signs in with an identity
   provider gets that provider's button, which opens the pop-up as now. The alternative is the new look
   with today's button, which is a small change and could go first.
2. **The dialog's new words.** "Password for maya@example.com" and "Not you?". Recommended: both, and
   *Not you?* goes to the sign-in page, asking first if anything on screen is unsaved.
3. **Light, dark and high contrast.** Recommended: sunrise is dark in the light, dark and system
   themes alike. High contrast keeps plain colours, with no picture.
4. **The pages beside it:** approving a command-line sign-in, an agent, or a push (`device.js`,
   `agent.js`, `remote-approval.js`). Recommended: the same sky and pastry, as they are reached from
   the sign-in page and would look like another product beside it.

## Proposed

- **The picture is one SVG of ours,** in `plugin/branding/` beside the others, with the pastry in its
  own file so that the page and the dialog draw the same one. Nothing is fetched from another site.
- **It is served as the marks are,** through `graphics.ts`. `backdrop.svg` stays for the other places
  that use it, or goes if none are left.
- **Its colours are tokens** in `theme.css`, and `docs/brand.md` lists them.
- **It is decoration:** hidden from screen readers, and the form works before it has loaded or if it
  never does.
- **Nothing about signing in changes on the page:** the same fields, names, `autocomplete`, order of
  focus, messages and requests.

## Acceptance criteria

- [ ] The sign-in page is as drawn, on a wide window and on a phone, in each of its states.
- [ ] The dialog is as drawn, and signing in from it leaves the page underneath as it was, with
      unsaved changes kept.
- [ ] A person with two-factor, and one who signs in with an identity provider, can sign in from the
      page and from the dialog.
- [ ] A wrong password in the dialog is refused, counted and locked out exactly as on the page.
- [ ] At a phone's width, in a short window and at 200% zoom, every field and button can be reached and
      the picture covers none of them.
- [ ] Text and controls meet WCAG AA on every band of the sky they stand on. High contrast is as
      decided.
- [ ] With the picture blocked, the page is still readable on a dark ground.
- [ ] Password managers fill the page as before, and the dialog if it takes a password.
- [ ] Nothing on either names Umbraco (`tests/branding.test.ts`, `sign-in-dialog.browser.ts`).
- [ ] Browser tests for the page and the dialog, `docs/brand.md`, release notes.

## Notes

- **No command:** this changes how two screens look. `crombolo login` is not touched.
- **If the dialog takes the password** it needs a way to renew the client's session without the
  pop-up. Settle how before building, as it is most of the work in this story.
- No unit tests for the look itself.
