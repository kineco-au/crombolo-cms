# 1332 — The links on Home and on a workspace's approval can be read in Dark

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody using the back office in Dark, I want to read every link, so that I can find where it goes.

## Context

The accessibility sweep in Dark failed on 2027-01-01 on one link, *Crombolo on GitHub* on *Home*. It had no colour of its own, so the browser drew it in its own dark blue on dark brown: 1.67 to 1, where 4.5 is needed. It has been so for many releases.

Two more links in the plugin were missing the same class, on the page where a workspace is sent for approval: the name of a page or media item, and *Open* beside one that was refused. The sweep doesn't show them.

## Acceptance criteria

- [x] *Crombolo on GitHub* has the colour of the button beside it. — `overview-dashboard.js`.
- [x] So have the links of a workspace's approval. — `workspace-request.js`, both places.
- [x] The sweep passes in Dark. — Run on 2027-01-01 with the links mended: Dark passes. Light and High contrast had passed the same day, before it.

No operation is added or changed, so nothing joins the pairs and sequences of 938. There is no unit test: the sweep covers it.

## Implementation

`class="link"` on the three links: both screens have the class already, for their buttons.

Other links with no colour of their own are on screens without that class, and need a rule in the screen's styles. They are not part of this story.
