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

- [ ] An action module, a type's Template and Source tabs, and shared code open with the editor edge
      to edge in the column, at any width of the window, with the panel open and closed.
- [ ] One layout is used by them all, a form's editor included, whichever of the two stories is built
      first.
- [ ] Each panel holds what it does today, its links working, and follows the file as it is changed.
- [ ] The panel opens and closes by its button and from the keyboard, focus staying on the button, and
      is as it was left on the next component and the next visit.
- [ ] On a narrow window the panel opens over the editor and not beside it.
- [ ] Read only, a refusal marked at its line, and an unsaved change asked about are as today.
- [ ] No command: it is a layout.
- [ ] A browser test of the panel closed on one kind and still closed on another.
- [ ] The release notes, and any screenshot in the docs or the demo site that shows an editor.
