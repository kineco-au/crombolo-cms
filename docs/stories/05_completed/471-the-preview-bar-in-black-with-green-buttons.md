# 471 — The preview bar in black, with green buttons

**Epic:** C — The backoffice, end to end · **Priority:** could · **Size:** S
**Depends on:** 466

## Story

As an editor previewing a page, I want the preview's bar to be black with white text and
its controls to be square green buttons with a gap between them, so that the bar stands
apart from the page beneath it and each control reads as a button of its own.

## Context

Since story 466 the preview's bar (`apps/preview/preview.element.ts` in the fork) sits at
the top of the window in the back office's header colour. Its controls (language, device,
environment, segment, the visitor switch from 443, opening the website and leaving
preview) are `look="primary"` buttons in the same colour, run together and divided by a
1px line, which each app draws as its own left border.

## The design

- **The bar** is black, with Crombolo's logo (cream lettering) before its white
  "Preview Mode" title.
- **The buttons** are green (the back office's own positive colour, darker on hover), with
  white text, square corners and a gap between each, inset from the bar's edges.
- **Set once, in the bar:** `preview.element.ts` sets the `--uui-button-*` properties on
  the bar, which every control inherits, the plugin's visitor switch included. The four
  apps and the two links lose their dividing border.
- **The menus** that open from the controls are black with white words, the visitor
  switch's included, and its Preview button green and square like the rest.
- **Even gaps:** an app with nothing to show takes no place in the row.

## Acceptance criteria

- [x] The preview's bar is black with white text, the logo at its left.
- [x] Each control is a green button with square corners, a gap between it and the next.
- [x] The visitor switch looks like the others; the menus are black, with white words.
- [x] The fork commit is on `umbraco/crombolo` and pinned in `UMBRACO_CLIENT`; the back
      office is vendored from it.

## Decided

- The menus the bar opens turn black with it, rather than keeping the header's navy.
- The visitor switch's Preview button is green and square, and dimmed while nothing is
  ticked.
- The logo goes at the bar's left, before the title.

## Built

- Fork (`umbraco/crombolo`, pinned at `a7008609`): `preview.element.ts` makes the bar
  black and sets, once on it, the green square `--uui-button-*` properties, a 6px gap
  between the apps, and black menus with white words (`--uui-color-header-surface`,
  `--uui-color-header-contrast`, `--uui-color-interactive`, `--uui-color-text`). The logo
  is `<umb-app-logo on-dark>`: `app-logo.element.ts` gains `on-dark`, which asks for the
  cream-lettered variant whatever the theme. The six preview apps lose their left border.
- `packages/backoffice-host/plugin/preview-member-app.js`: the visitor menu is black, its
  Preview button green when disabled too, dimmed.
- `packages/backoffice-host/plugin/markdown-preview-app.js`: hidden when it has nothing to
  show, so the gap after the language button is the same as the others.
- The demo's `preview-mode.jpg` retaken.
- No new unit tests: colour and spacing only.
