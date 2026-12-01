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

- **The bar** is black, and its "Preview Mode" title white.
- **The buttons** are green (the back office's own positive colour, darker on hover), with
  white text, square corners and a gap between each, inset from the bar's edges.
- **Set once, in the bar:** `preview.element.ts` sets the `--uui-button-*` properties on
  the bar, which every control inherits, the plugin's visitor switch included. The four
  apps and the two links lose their dividing border.
- **The menus** that open from the controls keep their colours.

## Acceptance criteria

- [ ] The preview's bar is black with white text.
- [ ] Each control is a green button with square corners, a gap between it and the next.
- [ ] The visitor switch looks like the others.
- [ ] The fork commit is on `umbraco/crombolo` and pinned in `UMBRACO_CLIENT`; the back
      office is vendored from it.
