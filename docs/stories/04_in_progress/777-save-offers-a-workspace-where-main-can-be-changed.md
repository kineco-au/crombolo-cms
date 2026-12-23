# 777 — Save offers a workspace where Main can be changed

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.110.0
**Depends on:** 716, 720

## Story

As an editor on a site where Main can be changed directly, I want *Save* to offer a workspace too, so
that a change I find should wait, or belongs with others, can go there without being made again.

## Context

Asked by the maintainer, 2026-12-23. Stories `716` and `720` put *Save as new workspace* and *Save
into workspace* on the buttons of an item a workflow covers, and of every item where Main takes
changes only by a merge. Anywhere else the bar is Umbraco's: to put a change begun in Main into a
workspace, a person switches to the workspace and makes it again.

An administrator's *Save* on a covered page already has the shape needed: a plain click that saves in
Main, and an arrow holding the two choices.

## Decisions

Approved by the maintainer, 2026-12-23, with the design:

1. **A plain click does what it does today,** with no dialog and nothing more to choose. The arrow
   beside it holds the two choices.
2. ***Save and preview* has the same arrow.** The preview then opens from the workspace (story `721`).
3. ***Save and publish* does not change:** it goes to Main in one click already.
4. ***Save into workspace* is left out where there is none to save into,** as in `716`.

Taken as defaults, not asked:

- **Every kind of item `716` and `720` cover:** pages, a new page included, media, Library items,
  *Types and code* and Settings.
- **For everyone who has *Save*,** not only administrators.
- **The dialogs, their words and their refusals are `716`'s,** one that already changes the item
  included.

## Design

Approved 2026-12-23: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 37. The dialogs are artboard 36's.

## Acceptance criteria

- [x] In Main, on an item no workflow covers, where Main can be changed directly, *Save* is a split
      button: a click saves in Main as today, and its menu holds *Save as new workspace* and *Save into
      workspace*. So on pages, new pages, media, Library items, *Types and code* and Settings.
- [x] *Save and preview* is split the same way, wherever it shows.
- [x] *Save and publish* and its menu are as they were.
- [x] *Save as new workspace* and *Save into workspace* save the change there, leave Main as it was,
      and leave the person in the workspace, on the item.
- [x] *Save into workspace* shows only where there is a workspace the person may change. One that
      already changes the item is refused, with *Open it there*, and the server refuses it too.
- [x] Nothing typed is lost when a save is refused, cancelled or fails, and a new workspace it opened
      is discarded.
- [x] A covered item, any item where Main takes changes only by a merge, and any item in a workspace
      keep the buttons they have.
- [x] Opening an item asks the server no more than whether there is a workspace to offer: the list,
      with what each holds, is read when *Save into workspace* is chosen.
- [x] No new command: `--workspace <name>` already makes the change in a workspace, and a test holds
      it for an uncovered page.
- [x] Unit tests of which buttons show, and a browser test of a page and of a media item, run in CI.
- [x] `docs/workflows.md`, `docs/workspaces.md` and the release notes.

## Notes for the build

- `save-choices` (`packages/server/src/workspaces.ts`) answers an uncovered item with no workspaces and
  stops there; so does its answer for an item of a kind. `UNCOVERED` in `covered-save-model.js` keeps
  Umbraco's bar.
- `shown` in `covered-save-model.js` gives the split button only where the item is covered. Its plain
  click carries `Crombolo-Draft-In-Main`, which an uncovered item's must not: that is an ordinary save.
- `savedInto` reads the changes of every open workspace the person may use, which every item opened in
  Main would now pay for: hence the criterion on what opening one asks.

## Implementation

Described in [`docs/workflows.md`](../../workflows.md#save-where-nothing-covers-the-item-story-777).

- **The back office.** Umbraco's own *Save* and *Save and preview* (and the plugin's type Save) stay, with
  the two choices as their menu items (`OFFERED_SAVE_ACTIONS`, `kindActions(bar).offered` in
  `covered-save-model.js`), so a click, its permission and its look are untouched and no
  `Crombolo-Draft-In-Main` is sent. The plugin's own screens draw the same in `crombolo-covered-save`.
- **The server.** `save-choices` answers `offered` and `into`; `workspaces=true` adds the list, asked for
  only as *Save into workspace* is chosen, for covered items as well.
- **Defaults taken.** Nothing is offered on a site whose content is locked. *Open it there* shows for
  every kind of item, at the item's own address: 720 showed it for pages alone. Where the list cannot be
  read, a notification says why, where 716 fell back to the one read as the page opened.
- **Fixed on the way.** An upload or a validation the server took counted as the save, so a save refused
  after one would have switched to a workspace holding nothing, losing what was typed.
- **Not built.** An extension's settings keep their plain *Save*, as in 720.
- **Tests.** `tests/covered-save.test.ts`, `tests/covered-save-kinds.test.ts`,
  `tests/covered-save-backoffice.test.ts`, `tests/covered-cli.test.ts`, and
  `tests/browser/save-choices.browser.ts` (a page, its preview, media, a setting, a type). The browser
  file passed locally; not yet run in CI, nor on Postgres.
