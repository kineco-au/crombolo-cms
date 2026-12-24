# 803 — What a page and its actions logged

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 799, 800

## Story

As a developer on a hosted site, I want to see what my page's code and its actions wrote to the log during a preview, so that I can follow my code without a terminal.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

Added on review, 2026-12-24 (the proposal's open decision 12). A developer on their own machine has a
terminal. One in the back office of a hosted site has the log viewer, which holds every request of
every person, and no way to tell which lines their page wrote.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **What counts.** Recommended: what the site's own code writes, by `console` and by the logger, in
   the render and in an action a post ran. The CMS's own lines are left to the log viewer.
2. **How much.** Recommended: the newest two hundred lines of a preview, each cut to a size.

## Proposed

- **Each line** with its level, its time, and the component or the post that wrote it. Selecting one
  selects that component in the tree.
- Lines are kept with the report and withheld as the log withholds them.
- They are written to the log as they are today as well.

## Design

Drawn 2026-12-24, not yet approved: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 52.
It is approved by the maintainer before it is built. A tab of story `800`'s panel.

## Acceptance criteria

- [ ] A line written by a component during a developer render is listed with its level and that
      component, and one written by an action with its post.
- [ ] A line written by another person's request, or by the CMS itself, is not listed.
- [ ] What the log hides is hidden here.
- [ ] Past the limit the oldest go, and the panel says how many.
- [ ] The log holds the same lines it did before this story.
- [ ] **The command line:** `crombolo content inspect <page> --logs`. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test, `docs/logging.md`, release notes.

## Notes

- A line written after the render has answered (in `after()`, or a job) has no component to go with: decide when planning whether it is listed.
