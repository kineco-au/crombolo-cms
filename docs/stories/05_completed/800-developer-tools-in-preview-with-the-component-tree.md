# 800 — Developer tools in preview, with the component tree

**Epic:** O — Building a site · **Priority:** should · **Size:** L · **Release:** 0.112.0
**Depends on:** 799

## Story

As a developer working in the back office, I want a switch in preview that shows what drew the page, and where, so that I can find the file behind any part of a page on a hosted site as on my own machine.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

Story `799` makes the report. This puts it beside the page: the switch, the panel and its first tool.
The preview's toolbar already holds the visitor switch (story 443, a `previewApp`), and live reload
already serves a script as a file.

## Decided

Maintainer, 2026-12-24: the switch is called "Developer tools", as drawn.

Maintainer, 2026-12-25: **a file's *Open* goes to the back office's editor everywhere,** in development too. Not chosen: the
person's own editor where a setting names it; a button for each.

Taken as defaults, not asked:

- **The panel** opens at the side, at the bottom or in a window of its own, as drawn. Its place and size are remembered in
  that browser.
- **No panel in the page itself** for a page opened outside the back office.
- **On a production site** the switch is there only where story `799`'s setting turns the tools on.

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

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 48 and 49.

## Acceptance criteria

- [ ] The switch is shown to those who may ask for a report and to nobody else, in Main's preview and a
      workspace's. Its choice is kept for that person, and honoured for them alone, signed in, in a
      back-office preview.
- [x] Off, the preview's markup and what it loads are what they were before this story.
- [x] The panel opens at the side, the bottom and in a window of its own, keeps its place and size,
      and its window closes with the preview.
- [ ] Pointing at an entry outlines its place and scrolls to it. The picker selects the component
      under a click, and the page's own links and buttons do nothing while it is on.
- [ ] With *Select on hover* on, moving over the page selects the component under the pointer in the
      tree and shows its details, the page's links and buttons still work, and the choice is kept in
      that browser. Turning the picker on turns it off, and the other way round.
- [ ] The selected component shows its file, props, what it drew and its time, and its file opens in
      the back office's editor.
- [x] The script is served as a file under `script-src 'self'`, answers no origin but the back
      office's, and sends nothing of the page's content.
- [ ] A preview on another origin than the back office works as one on the same.
- [ ] A template that throws shows the tree as far as it got.
- [x] The back office is as drawn, with its words.
- [ ] A browser test of the switch, the tree, the outline and the picker, `docs/rendering.md`,
      `docs/writing-components.md` (The development loop), release notes.

## Notes

- No command of its own: the report's is story `799`'s.

## Implementation

- **Server** (`packages/server/src/developer-page.ts`, `server.ts`): `GET`/`PUT <backoffice>/crombolo/api/preview/developer-tools`
  reads and keeps the choice, in a signed `HttpOnly` cookie naming the person and the origin the back office was at.
  `asDeveloper` makes a preview a developer render only with that cookie, an editor signed in and allowed the tools, the
  preview cookie, and a request for a frame. A page drawn from a visit's scratch store goes the same way.
- **The page** carries `/crombolo/developer-tools.js` (`DEVELOPER_SCRIPT`) as a deferred file, with its report's id and the
  back office's origin on the tag. It is added to the answer, not drawn, so an error page has it too.
- **The panel** (`packages/backoffice-host/plugin/developer-tools*.js`): `-app` the switch and what joins the parts, `-frame`
  the messages, `-state` what is selected, `-model` the tree and its words, `-panel` the panel in its three places,
  `-components` the first tool. It is plain elements in a root of its own, as the back office's are not defined in another
  window. It makes room by the preview element's own padding; the vendored client is unchanged.
- **The report** says a type's name beside its alias (`ReportSubject.typeName`), for the drawing's "Product card, a block on Home".
- **Differs from the drawing:** the preview's toolbar is at the top, as story 466 left it, not at the bottom.
- **Not on the drawing:** a page with no report, or one gone after its five minutes, says "There is no such report." with
  *Reload*, both already in the product.
- **The picker stays on** after a click, until it is pressed again.
- **A browser that opens no window,** as on a reload with no click, shows the panel at the side that time. What is kept stays.
- **A list's component** is one closed entry, named by each drawing's page, title, name, heading or label when opened. An
  island and what threw have no time.
- **Over plain `http`** a browser sends no `Sec-Fetch-Dest`, so there a preview's page opened in a tab of its own is a developer
  render too, for that same person alone. Its script does nothing outside a frame.
- **Seen in a browser,** 2026-12-25, on a real site: the switch, the panel in its three places, its window closing with the
  preview, the picker, a component's details, and the page at a tablet's size beside the panel. *Select on hover*, a preview on
  another origin and a template that throws have unit tests alone, and `tests/browser/developer-tools.browser.ts` runs in CI.

### For 801 to 807

- A tool is one object, `{ id, label, count?, render }`, in its own `developer-tools-<id>.js`, added to `TOOLS` in
  `developer-tools-panel.js` in the order drawn. Its tab, keyboard and place come with that.
- `render(state)` answers lit's `html`. `state.report` is the whole report and is always there when `render` is called;
  `state.selected` is the selected node of the tree or undefined, with its `component` and the `drawings` it stands for.
- `state.select(key)` selects a component, opens the tree to it and outlines it; `byDrawing(state.tree, id).at(-1)?.key`
  is the key for a drawing's number. `state.point(key)` outlines without selecting.
- `count(report)` is the number beside the tab, as Problems has; 0 shows none.
- Its styles go in `developer-tools-styles.js`; use native elements, not `uui-*`, which the panel's own window does not have.
- What a tool needs to know goes in the report (`DeveloperReport`), not in another request, so that `crombolo content inspect`
  has it too and the page's script stays as it is.
- Its logic goes in a file with no DOM, tested as `tests/developer-tools-panel.test.ts` does.
