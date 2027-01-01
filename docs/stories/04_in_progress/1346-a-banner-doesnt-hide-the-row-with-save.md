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

**0.117.1** has the same lines in `maintenance.js` and `maintenance-banner.js`, and the client's `src/apps/app` and `src/apps/backoffice` are the same. It wasn't run there. Only administrators see the lines about memory, and everybody the one about paused editing.

## Acceptance criteria

- [ ] With each line about memory, and with two lines, the back office ends where the window does (`tests/browser/maintenance-banner.browser.ts`).
- [ ] The same while an administrator views it as somebody else (`tests/browser/view-as.browser.ts`).
- [ ] The release notes say it.

No operation is added or changed, so nothing joins the pairs and sequences of 938.

## Implementation

`maintenance.js` and `view-as.js` each give `umb-app` a fixed place with an `inset`. The client gives the same element `height: 100vh`, which wins over the bottom of the inset. Both rules say `height: auto` now.
