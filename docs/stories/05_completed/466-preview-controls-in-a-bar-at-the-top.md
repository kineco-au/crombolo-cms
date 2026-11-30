# 466 — Preview controls in a bar at the top

**Epic:** C — The backoffice, end to end · **Priority:** could · **Size:** S
**Depends on:** —

## Story

As an editor previewing a page, I want the preview's controls in a bar across the top,
so that they sit where the back office's own controls are, and the bottom of the page,
where a footer and its links are, isn't covered.

## Context

The preview page is Umbraco's own (`apps/preview/preview.element.ts` in the fork,
story 235), unchanged since release 18.2.0. Its bar of controls (the language, the
device, the environment, the segment, our visitor switch from 443, opening the website
and leaving preview) is fixed to the bottom of the window, 40px tall, and slides up into
place. Each control's menu opens upwards from it (`placement="top-end"`), as does the
visitor switch's (`bottom: 100%` in `preview-member-app.js`).

## Decided (2026-11-30)

- **The change is made in the fork,** in the files that own the layout, rather than by
  the plugin restyling Umbraco's markup from outside or through a new seam. It is carried
  across an Umbraco upgrade like the fork's other changes.

## Built

- **Fork commit `2ef7c5fe`** on `umbraco/crombolo`: `apps/preview/preview.element.ts` puts the bar at
  `top: 0`, keeps the page's 40px free at the top and slides it down; the culture, device,
  environments and segment apps open `bottom-end`. Pinned in `UMBRACO_CLIENT`.
- **The visitor switch** (`preview-member-app.js`) opens its menu at `top: 100%`.
- **Covered by** the visitor switch's browser test (`personalised-parts.browser.ts`): the
  bar at the top once it has slid in, the page below it, the menu below the bar.
- **The demo's `preview-mode.jpg`** retaken with the bar at the top.

## The design

- **The bar** is fixed to the top of the window, the page's 40px kept free at the top
  instead of the bottom, and it slides down into place.
- **Every menu opens downwards:** the four in the fork (`bottom-end`) and the visitor
  switch in the plugin.

## Acceptance criteria

- [x] The preview's bar is at the top of the window, and the previewed page starts
      below it, uncovered.
- [x] Each control's menu opens below the bar, inside the window.
- [x] The fork commit is on `umbraco/crombolo` and pinned in `UMBRACO_CLIENT`; the
      back office is vendored from it.
- [x] A browser test covers the bar's place and a menu opening below it.
