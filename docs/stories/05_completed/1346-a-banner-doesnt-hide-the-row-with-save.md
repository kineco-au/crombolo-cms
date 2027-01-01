# 1346 — A banner doesn't hide the row with Save

**Epic:** C — The backoffice, end to end · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an administrator of a site that is short of memory, I want to go on working in the back office, so that a warning doesn't keep me from saving.

## Context

Found on 2027-01-01, on a running site, while the walkthroughs of `1125` were followed. A banner across the top (short of memory, or editing paused) moves the back office down by 40 px for each line. It kept its height, so its last 40 px were below the window, and nothing there scrolls.

Measured on a site made of 1119, 1125, 1325 and 1332, with the answer of `GET maintenance` faked, on a page's own screen:

| Window | One line: of the 33 px of *Edit in workspace* or *Save*, seen | Two lines |
|---|---|---|
| 1366 × 641 | 3 | 0 |
| 1440 × 780 | 3 | 0 |
| 1440 × 1000 | 3 | 0 |

So neither could be pressed with the mouse. With the keyboard, *Edit in workspace* could be. *Publish* on a workspace's own page scrolls, and could be pressed.

**0.117.1 does the same.** It was run from its tag with its own back office, at 1366 × 641. With editing paused, an editor saw the line, and 3 px of *Save*, *Save and preview* and *Save and publish*. So did an administrator with the line about memory (the answer faked), which only administrators get. With the focus on *Save*, Enter saved the page.

## Acceptance criteria

- [x] With each line about memory, and with two lines, the back office ends where the window does (`tests/browser/maintenance-banner.browser.ts`).
- [x] The same while an administrator views it as somebody else (`tests/browser/view-as.browser.ts`).
- [x] The release notes say it.

No operation is added or changed, so nothing joins the pairs and sequences of 938.

## Implementation

`maintenance.js` and `view-as.js` each give `umb-app` a fixed place with an `inset`. The client gives the same element `height: 100vh`, which wins over the bottom of the inset. Both rules say `height: auto` now.

The tests came first. Before the mend both ended 40 px below the window. Each banner has its own rule, so viewing as somebody else was mended and tried by itself.
