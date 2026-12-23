# 759 — Every component's code editor fills its column, with a panel that opens and closes

**Epic:** U — The Components tab · **Priority:** should · **Size:** M · **Release:** 0.109.0
**Depends on:** none

## Story

As a developer working in the back office, I want every component's code editor to fill the space it
has, with what goes beside it in a panel I can close, so that I see more of the code and each kind of
component opens the same way.

## Context

Asked for by the maintainer, 2026-12-22, with story `747`'s design: a form's editor fills its column
edge to edge, and its panel opens and closes. The others would then look different. Today, read from
the code:

- **An action module** (`action-module.js`) has a bordered editor beside a fixed panel, *Actions*.
- **A type's Template tab** (`type-template-view.js`) has a *Properties* panel that opens already, and
  *Actions it uses* apart from it.
- **A type's Source tab** (`type-source-view.js`) has the editor alone.
- **Shared code** opens in Umbraco's own editor, in the fork.

The first three share one editor, `crombolo-type-file-editor` (`type-file-editor.js`).

## Decisions

Taken 2026-12-22:

1. **The layout is story `747`'s, as approved:** the editor edge to edge in its column, no border or
   space round it; one panel at the right that opens and closes and stays as each person left it;
   the file's name above, and Save below.
2. **One panel for each kind,** holding what stands beside its editor today, in the same words. A
   type's Template tab has *Properties* and *Actions it uses* in the one panel. A file with nothing to
   put in a panel has none.
3. **Open or closed is remembered for all of them together,** forms included.

To be checked in the code before building: what shared code's editor needs in the fork of the client,
and whether a File's body and a workflow's source, which use the same editors outside Components, are
better left as they are (proposed).

## Design

"A form opens in the editor" and "The editor with its panel closed", on the board "Forms rework:
screens for 0.109.0" (https://claude.ai/artifact/NGzHCP8QmsjTCd7SkZKF5Z), approved 2026-12-22 for
story `747`.

## Acceptance criteria

- [x] An action module, a type's Template and Source tabs, and shared code open with the editor edge
      to edge in the column, at any width of the window, with the panel open and closed.
- [x] One layout is used by them all, a form's editor included, whichever of the two stories is built
      first: `crombolo-code-layout`, which story `747` puts a form's in. Shared code looks the same from
      Umbraco's own element, having no panel.
- [x] Each panel holds what it does today, its links working, and follows the file as it is changed.
- [x] The panel opens and closes by its button and from the keyboard, focus staying on the button, and
      is as it was left on the next component and the next visit.
- [x] On a narrow window the panel opens over the editor and not beside it.
- [x] Read only, a refusal marked at its line, and an unsaved change asked about are as today.
- [x] No command: it is a layout.
- [x] A browser test of the panel closed on one kind and still closed on another.
- [x] The release notes, and any screenshot in the docs or the demo site that shows an editor.

## Implementation

- **The layout** is `crombolo-code-layout` (`code-layout.js`): the editor, a `panel` slot under its
  `heading`, and a `foot` slot for a screen with no footer of its own. What is remembered is in
  `code-panel.js`. `docs/backoffice-hosting.md`, "A component's code editor".
- **An action module** (`action-module.js`) has the panel *Actions* and its Save in `foot`. A new action has
  no panel, as before.
- **A type's Template** (`type-template-view.js`) has the panel *Properties*, with *Actions it uses* below them.
  A type with no properties whose template uses no action has none. **Source** has the layout with no
  panel, a media, member or data type's too.
- **Shared code needed nothing in the fork.** Its editors have filled their column since the fork's
  `23e14ce03`, with Insert and Query builder in a bar above. Nothing stands beside them, so there is no panel.
- **A File's body, a workflow's source and the old forms designer's tabs** are as they were: the first is
  a field in a page's editor, the second is outside Components, the third goes with story `752`. An
  editor outside the layout keeps the height it had.
- **Remembered in the browser,** as the back office's other choices of view are, not on the person's
  account. Until someone chooses, it is open, or closed where the column is narrower than 760px.
- **Narrow is the column's width, not the window's,** as the tree and the side panels take from it.
- ***Actions* follows the code as it is typed** (`actionsAsEdited`), where it waited for a save. An action
  just written shows its id alone: what uses it and what it has intercepted come from the server.
- **What a panel holds is slotted,** so a browser test finds it by `[slot="panel"]`, not inside the
  `complementary` region.
- No screenshot in the docs or the demo site shows a code editor.
