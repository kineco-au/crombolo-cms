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

1. **One sweep, on demand:** a browser test opens each of Crombolo's screens once, from a list, and
   runs axe there (`@axe-core/playwright`, npm). It is not part of the browser suite: it runs on its
   own (`bun run test:accessibility`), once per major release, for 1.0 now and next when 2.0 is
   prepared, not before each ordinary release. A unit test in the ordinary suite, with no browser,
   fails when a screen the plugin registers is missing from the sweep's list, so a new screen cannot
   go unchecked. The existing tests are unchanged.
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

- [x] The sweep, run on demand, opens every one of Crombolo's screens in Light, Dark and High
      contrast, runs axe, and fails on a serious or critical finding; a unit test in every test run
      fails when a registered screen is missing from its list.
- [x] Every action on those screens can be reached and done by keyboard, with a visible focus,
      menus included.
- [x] A workflow stage moves with the arrow keys and connects with Enter or Space; a form's field or
      page moves with Alt and the arrows, announced.
- [x] Each control has an accessible name, and colour contrast meets WCAG 2.2 AA in all three themes.
- [x] Browser tests check where focus lands and what is announced at a save, an error, a keyboard
      move and a dialog opening.
- [x] Small fixes inside Umbraco's components are made in the fork and noted to offer upstream.
- [x] Findings not fixed, moderate and minor ones and Umbraco's large ones, are listed in
      `docs/backoffice-hosting.md`; `docs/testing.md` describes the sweep; the release notes name it.

## Where it is

Built on `story-275`, uncommitted, 2026-12-18.

- **The sweep:**
  - `tests/browser/accessibility.sweep.ts` holds the sweep. Its screen list, with how each screen is
    reached, is `tests/browser/accessibility-screens.ts`: 53 screens, 4 of them outside the back
    office.
  - It has its own config, `accessibility.config.ts`, and its own scripts, `test:accessibility` and
    `docker:test:accessibility` (`--grep Dark` runs one theme). It is not in the browser suite or CI.
  - `tests/accessibility-screens.test.ts`, in the unit suite, fails when a registered screen or an
    outside page is missing from the list.
  - The last run passed in all three themes, with every screen opened.
- **Fixed in Crombolo's code:**
  - tree rows named with their count;
  - two radio-like button groups turned into real radio buttons (`choice-buttons.js`);
  - links in boxes and the marketplace given the theme's colours;
  - the workspace switch's text colour;
  - the four outside pages' text in Dark;
  - the terminal sign-in code's name;
  - the side panel toggle's `aria-controls` pointing into another shadow root;
  - error text moved to `--uui-color-danger-standalone` across the plugin;
  - Dark's status and read-only colours (`theme-dark.css`, pairs in `tests/theme.test.ts`).
- **Keyboard:**
  - Workflow stages take the focus, move with the arrow keys and connect with Enter or Space once
    Connect stages is pressed. Connect stages is named for what it says.
  - Arrows take the focus and are removed with Enter, Space or Delete.
  - Form fields and pages move with Alt and the arrows, and the focus follows.
  - Each move is announced.
  - A refused form save is an alert and takes the focus. A saved form gives the focus to its row.
  - All of this is tested in `tests/browser/keyboard.browser.ts`.
- **In the fork:**
  - Five fixes on `umbraco/crombolo`, each a `Crombolo:` commit noted in
    `docs/backoffice-hosting.md` to offer upstream. The branch is pushed and pinned at `2ff8a73d`,
    and the client rebuilt.
  - The fixes: an unpublished page's name takes a colour token in place of 60% opacity; a property's
    editor settings link and the member type filter are named with what they show; the focal point
    is a slider; and an entity's actions sit above a card's own open button.
  - The themes set the new colour, and `tests/theme.test.ts` checks it.
- **Keyboard pass:**
  - `tests/browser/keyboard.sweep.ts`, on demand beside the axe sweep, Tabs through every screen.
    The last run reached all 505 controls on the 53 screens, each with a visible focus.
  - What it found and what was fixed:
    - The template's Properties button was out of reach behind the code editor, which keeps Tab.
      It now comes before the editor in the page and is still drawn after it.
    - The audit log's date filters showed no focus. They now draw the theme's ring.
    - Every other control was already reached.
  - Each control with only a `tabindex` has its own keys. The only drags, in the form designer,
    the workflow graph and the side panel's edge, each have keys too.
  - Both sweeps open shadow roots, so the profile panel, which Umbraco builds in a closed one, is
    checked too.
- **Left:** two findings, neither ours nor the fork's, are listed in `KNOWN` and
  `docs/backoffice-hosting.md`: UUI's locked alias, from npm, and the code editor's own High
  contrast colours.
- **Also fixed:** a regression from story 642. The workspace diff still asked `against=shared`
  and was refused, which failed `workspaces.browser.ts`. It now asks `against=main`.

