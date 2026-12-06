# 510 — A type's kind changed from the back office

**Epic:** T — Types and templates · **Priority:** could · **Size:** M
**Depends on:** 500, 520

## Story

As someone organising a site's types, I want to turn a page type into a block type or a
composition, and back, so that a type made as the wrong kind is not made again.

## Context

Since `520` a type's kind is the call in its file (`pageType`, `blockType`, `composition`)
in one folder tree, so changing it moves no file. In the database only `isElement` tells
them apart: page ↔ block flips it, page ↔ composition changes the file alone. A type is
code (`501`, `527`), so this needs Code.

Umbraco has the page ↔ block half as a document type's "Is an Element Type" switch,
guarded since 14 (`ElementSwitchValidator`): refused while content is made of the type,
or while a block editor's configuration names the element type. A composition is not a
kind there: any document type may be composed.

What a change can lose:

| Change | Refused while (content would be lost) | The type loses |
|---|---|---|
| Page → block | pages are made of it; a type allows it as a child | allowAtRoot, allowed children, collection, cleanup, site search, site settings, SEO |
| Page → composition | the same | the same, and its template |
| Block → page | a data type allows it; Library items are made of it | allowInLibrary |
| Block → composition | the same as block → page | allowInLibrary, and its template |
| Composition → page or block | another type composes it | nothing |

## Decided when planning (2026-12-06)

- **A type in use as what it is is refused, naming what uses it** (as Umbraco). Nothing
  else is changed with it. A composition another type composes is refused too, though
  any type may compose any type here and nothing would break: one rule, and the uses
  are cleared first.
- **The settings the new kind can't hold are listed before the change,** and dropped
  from the file when it is confirmed.
- **A template, on becoming a composition, is asked about:** kept as shared code, moved
  to `components/shared/<alias>.tsx`, or deleted. A page or block type keeps its template;
  a composition becoming either gets none, as a type made without one.

## What to build

- **An action on the type** naming the kinds it may become, offered only with Code,
  where the code may change, and not in a workspace.
- **The check:** what uses the type as what it is (pages, a type's allowed children, a
  data type's blocks, Library items, a composing type), listed when refused.
- **The confirmation:** the settings that go, and for a composition the template's
  choice.
- **The change:** the call rewritten and the dropped keys removed, in place, comments
  kept; `isElement` synced; the template kept, moved or deleted.

## Acceptance criteria

- [x] A page type with no pages becomes a block type: its call is `blockType`, its
      page-only settings are gone, its template stays beside it, and `types check` passes.
- [x] A page type becomes a composition, its template kept under `components/shared/` or
      deleted as chosen.
- [x] A block type no data type allows becomes a page type.
- [x] A type in use as what it is is refused, with what uses it, and nothing changes.
- [x] The settings that go are listed before the change.
- [x] Nothing is offered where code is locked, in a workspace, or without Code.

## Implementation

- **The file:** `kind-change.ts` in `@crombolo/schema`. `settingsLost` lists, in words,
  the settings a type has that the new kind cannot hold (`KIND_SETTINGS`); `asKind` drops
  them and sets the element flag; `changeKindText` renames the call at its span, parses
  the text again and patches it with `patchDefinition`, whose imports follow what the
  text calls, so the old helper's import goes and comments stay.
- **The server:** `type-kind-change.ts`, at `<backoffice>/crombolo/api/types/<key>/kind`:
  GET answers each other kind with what uses the type as it is and what it would lose;
  POST changes it. Uses are content made of it (`contentCount`: pages, or Library items)
  and the definitions naming it (`usesOf`: a type allowing it as a child, a data type's
  blocks, a type composed of it). The change is written and applied as a Source save is,
  and everything is put back when the site refuses it. A template becoming a
  composition's is moved to `components/shared/<alias>.tsx` with `moveFiles`, or
  deleted. Refused without Code, where the code is locked or the files are the site's,
  and in a workspace; the types list answers `kindChangeable` for the tree.
- **The tree:** "Make a page type", "Make a block type", "Make a composition" in a type's
  menu; the uses, or what it loses and the template's choice, said in the tree before
  anything changes.
- **Tests:** `tests/type-kind-change.test.ts`, on SQLite and Postgres. The tree's form
  has no browser test.
