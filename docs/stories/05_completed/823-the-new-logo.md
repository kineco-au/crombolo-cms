# 823 — The new logo

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.112.0
**Depends on:** —

## Story

As someone who runs or edits a Crombolo site, I want the logo to look like the pastry Crombolo is named
after and read as a *C*, so that I know it at a glance, in the back office and in a browser tab.

## Context

Today's mark is a terracotta disc with three cream arcs. Nothing generates the files that draw it: the same
path is written out in nine of them (`docs/brand.md`), and `tests/branding.test.ts` holds most to one drawing.

## Design

Approved by the maintainer, 2026-12-25: <https://claude.ai/artifact/UyCib5Fj5b8fSN8etiR3BK>, P, "Square cut",
on the artboard "No brown and no crescent". It is seen in place on the sign-in board,
<https://claude.ai/artifact/WRDWdgrFxBtYEHpCdyYrLF>, artboards 71 to 75.

The mark is the same disc with three even layers, cream, gold and cream, cut straight on the right:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200"><title>crombolo</title><circle r="100" fill="#cb6f48"/><g fill="none"><path d="M53.51 48.18A72 72 0 1 1 53.51 -48.18" stroke="#fdebd4" stroke-width="16"/><path d="M37.90 34.13A51 51 0 1 1 37.90 -34.13" stroke="#f7b765" stroke-width="16"/><path d="M22.29 20.07A30 30 0 1 1 22.29 -20.07" stroke="#fdebd4" stroke-width="16"/></g></svg>
```

At a browser tab's size three layers blur together, so the tab icon has two, thicker:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200"><title>crombolo</title><circle r="100" fill="#cb6f48"/><g fill="none"><path d="M50.53 45.50A68 68 0 1 1 50.53 -45.50" stroke="#fdebd4" stroke-width="24"/><path d="M25.27 22.75A34 34 0 1 1 25.27 -22.75" stroke="#f7b765" stroke-width="22"/></g></svg>
```

The wordmark does not change, nor does the mark's place and size beside it.

## Decisions

Taken by the maintainer, 2026-12-25:

1. **Which logo.** P. Dark brown swirls, and shapes that can be read as a crescent, were ruled out.
2. **The tab icon is the two-layer drawing.** Everywhere else has the three-layer one.
3. **In one colour,** for the icon registry, the disc is solid and every layer is cut out of it.
4. **The starter site and the Crombolo demo get it too.** A site that already exists keeps its own images.

## Proposed

- **The back office:** `logo-header.svg`, `logo-surface.svg` and their `-dark` pairs, `icon-mark.js`,
  `backdrop.svg` (the watermark) and `favicon.svg`, all in `plugin/branding/`.
- **What reads those files** follows by itself: the getting-started page (`no-nodes.ts`), `README.md`, and
  `crombolo/branding`, whose exports keep their names.
- **Drawn apart:** the built-in holding page (`holding-page-built-in.ts`), the demo's `logo.tsx`, the starter
  site's and the demo's `crombolo-logo.png`, and `docs/brand/*.png`. The PNGs keep their sizes and grounds.
- **The gold** is the logo's own colour, not a role in the interface, so it is not a new theme token.
  `docs/brand.md` names it.

## Acceptance criteria

- [x] The new mark is in the back office's header in the light and dark themes, the browser tab, the
      getting-started page, the holding page, a new site from the starter, and the demo.
- [x] No file in the repository still draws the old arcs, and a test holds that.
- [x] A test holds every file with the full mark to one drawing, and `favicon.svg` to the two-layer one.
- [x] The icon in one colour takes the colour of the text around it.
- [x] Each SVG stands alone: no font, no address, no id that could clash when two are on one page.
- [x] `docs/brand.md` describes the mark, the tab icon and where each file is used. Release notes, which say
      that a site's own images do not change.

## Notes

- **No command:** nothing here is an operation.
- No unit tests for the look itself.

## Implementation

- Every drawing keeps its viewBox, disc and wordmark. The layers are the approved strokes, placed on the disc by
  `translate(200 388.5) scale(1.1675)`.
- `icon-mark.js` and `backdrop.svg` cut the three layers out of the disc with a mask. The backdrop's two ids are now
  namespaced, as the icon's was.
- The built-in holding page is written by hand, not generated. Its dark style coloured `.logo path:last-of-type`, which would
  have filled the inner layer too, so it is now `.logo>path`, the wordmark alone.
- The PNGs were rendered from the SVGs in headless Chrome at their old sizes. In the demo's, only the pixels inside the disc
  changed. `docs/brand/crombolo-mark.png` is the three-layer mark, not the tab icon.
- `tests/branding.test.ts` holds the full mark to one drawing in eight files, the tab icon to the two-layer one, and looks for the old arcs
  through `packages`, `sites`, `docs`, `scripts` and `tests`, leaving out `docs/stories` and built files.
- **Gap:** the demo's screenshots of the back office and of itself (`sites/crombolo-demo/content/media/*.jpg`) still show
  the old logo.
- **Seen in place,** 2026-12-25, on a real site: the back office's header, the tab icon and the sign-in page and dialog.
