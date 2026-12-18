# 275 — Crombolo's own back-office screens are accessible

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L · **Release:** 1.0
**Depends on:** 235

## Story

As an editor using a keyboard or a screen reader, I want Crombolo's own
screens to work as well as Umbraco's, so that the parts of the back office
that are Crombolo's do not lock me out.

## Context

On Umbraco's roadmap ("Backoffice Accessibility Enhancements"), checked
2026-11-05: most WCAG findings from an external audit are fixed in 17 and
17.1, and the rest (keyboard movement, text spacing) are due in 2026. Those
arrive when the fork takes in Umbraco's newer client (story `235`). Crombolo's
own screens are not covered: Bundles, Workflows and its designer, Forms,
Redirects, the Settings cards, side panels, page sharing and preview as a
member, the overview and the setup screens.

Today that is about 60 screens: 6 sections, 13 dashboards, 20 workspace and section views, 4 header
apps, about 10 dialogs and side panels, and the four pages outside the back office (sign-in, a
terminal's sign-in, an agent's sign-in and a push's approval).

## Decisions

Taken 2026-12-18, each asked on its own.

1. **One sweep:** a new browser test opens each of Crombolo's screens once, from a list, and runs axe
   there (`@axe-core/playwright`, npm). A screen the plugin registers that the list lacks fails the
   test, so a new screen cannot go unchecked. The existing tests are unchanged.
2. **Serious and critical findings fail it.** Moderate and minor ones are fixed where cheap; the rest
   are listed in `docs/backoffice-hosting.md`.
3. **Inside Umbraco's components:** a small fix (a missing name, a contrast token) is made in the fork
   and noted there to offer upstream; a large one is excluded from the sweep by its rule and listed as
   Umbraco's.
4. **Every theme:** Light, Dark and High contrast, each screen in all three.
5. **Dragging by keyboard, on the focused item:** in the workflow designer a stage moves with the
   arrow keys (Shift for larger steps), and Enter or Space starts and ends a connection; in the form
   designer a field or page moves with Alt and the up or down arrow, and the move is announced. No new
   controls on screen.
6. **What a screen reader hears is tested:** browser tests check focus and announcements at a save, an
   error, a keyboard move and a dialog opening. No manual pass.

**No CLI command:** nothing here is an operation; it changes how screens are used, not what can be
done.

## Acceptance criteria

- [ ] The sweep opens every one of Crombolo's screens in Light, Dark and High contrast, runs axe, and
      fails on a serious or critical finding; a registered screen missing from its list fails it.
- [ ] Every action on those screens can be reached and done by keyboard, with a visible focus,
      menus included.
- [ ] A workflow stage moves with the arrow keys and connects with Enter or Space; a form's field or
      page moves with Alt and the arrows, announced.
- [ ] Each control has an accessible name, and colour contrast meets WCAG 2.2 AA in all three themes.
- [ ] Browser tests check where focus lands and what is announced at a save, an error, a keyboard
      move and a dialog opening.
- [ ] Small fixes inside Umbraco's components are made in the fork and noted to offer upstream.
- [ ] Findings not fixed, moderate and minor ones and Umbraco's large ones, are listed in
      `docs/backoffice-hosting.md`; `docs/testing.md` describes the sweep; the release notes name it.
