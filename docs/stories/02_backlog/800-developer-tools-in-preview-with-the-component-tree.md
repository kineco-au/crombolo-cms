# 800 — Developer tools in preview, with the component tree

**Epic:** O — Building a site · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 799

## Story

As a developer working in the back office, I want a switch in preview that shows what drew the page, and where, so that I can find the file behind any part of a page on a hosted site as on my own machine.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

Story `799` makes the report. This puts it beside the page: the switch, the panel and its first tool.
The preview's toolbar already holds the visitor switch (story 443, a `previewApp`), and live reload
already serves a script as a file.

## Decisions

Open, with what is recommended, to be put to the maintainer when this is planned:

1. **What the switch is called.** "Developer tools" says what it opens. "Development mode" suggests
   the site itself behaves differently, which it does not. No recommendation.
2. **Where the panel may be.** Recommended: at the side, at the bottom, or in a window of its own, with
   its place and size remembered in that browser.
3. **A file opened on disk** from the tree in development (`vscode://file/…`), beside the link to the
   back office's editor. No recommendation.
4. **A panel in the page itself** for `bun run dev`, for a page opened outside the back office.
   Recommended: left out here.

## Proposed

- **The switch** is in the preview's toolbar, beside the visitor switch, for whoever may ask for a
  report (story `799`). Nobody else is shown it. A preview link, a workspace's site and the live site
  never honour it.
- **On,** the preview reloads as a developer render and the panel opens. **Off,** preview is as today.
- **The tree** of what drew the page. Pointing at an entry outlines it on the page and scrolls to it;
  one that drew nothing says so.
- **The picker:** moving over the page outlines the component under the pointer, and a click selects
  it in the tree. The page's links and buttons do nothing while it is on.
- **Select on hover** (asked for by the maintainer, 2026-12-24): a switch beside the picker. On, the
  component under the pointer is selected in the tree as the pointer moves, with its details, and no
  click is needed. The page's links and buttons go on working. It is remembered in that browser.
- **The selected one:** its file, as a link to its editor, its props, what it drew and its time. In a
  workspace, a file the workspace changed is marked.
- **The page carries one small script,** served as a file, which finds the markers, draws the outline
  and answers only the back office. It sends a marker's number and its rectangle, and nothing else.

## Design

Drawn 2026-12-24, not yet approved: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 48 and 49.
It is approved by the maintainer before it is built.

## Acceptance criteria

- [ ] The switch is shown to those who may ask for a report and to nobody else, in Main's preview and a
      workspace's. Its choice is kept for that person, and honoured for them alone, signed in, in a
      back-office preview.
- [ ] Off, the preview's markup and what it loads are what they were before this story.
- [ ] The panel opens at the side, the bottom and in a window of its own, keeps its place and size,
      and its window closes with the preview.
- [ ] Pointing at an entry outlines its place and scrolls to it. The picker selects the component
      under a click, and the page's own links and buttons do nothing while it is on.
- [ ] With *Select on hover* on, moving over the page selects the component under the pointer in the
      tree and shows its details, the page's links and buttons still work, and the choice is kept in
      that browser. Turning the picker on turns it off, and the other way round.
- [ ] The selected component shows its file, props, what it drew and its time, and its file opens in
      the back office's editor.
- [ ] The script is served as a file under `script-src 'self'`, answers no origin but the back
      office's, and sends nothing of the page's content.
- [ ] A preview on another origin than the back office works as one on the same.
- [ ] A template that throws shows the tree as far as it got.
- [ ] The back office is as drawn, with its words.
- [ ] A browser test of the switch, the tree, the outline and the picker, `docs/rendering.md`,
      `docs/writing-components.md` (The development loop), release notes.

## Notes

- No command of its own: the report's is story `799`'s.
