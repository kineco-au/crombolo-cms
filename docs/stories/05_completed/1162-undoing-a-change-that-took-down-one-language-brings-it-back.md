# 1162 — Undoing a change that took down one language brings it back

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1161

## Story

As an editor, I want undoing a change to bring back a language it took down, so that the page is live again in all the languages it was live in.

## Context

Found 2026-12-31 while building `1161`, confirmed on SQLite. The undo is the same in 0.117.0.

1. A page is live in English and Danish.
2. In a workspace, Danish is unpublished, and the workspace is published.
3. That change is undone. Only English is live.

## Plan

**What is so today,** read in the code: `leftAsTheyWere` (`packages/transfer/src/revert.ts`) takes a page whose fields are as they were before the change as one with nothing to put back. It doesn't ask which languages were live.

1. A page is left as it was only where the languages live now are those the undo would leave live. `leavingDown` (`1161`) says which those are, so a language that has come down since for another reason stays down.
2. The preview, the rights asked and `crombolo revert` go by the same answer.
3. A time to unpublish that passed is a change of the page's time and not of this one: it stays as `1161` leaves it.

**Tests,** failing first, on both databases: the three steps in Main and in a workspace; the last language of two and the only one; a Library item; `crombolo revert`. The pairs of `938` have no unpublish of one language: add it, or say why not.

## Acceptance criteria

- [x] Undoing a change that took down one language of several makes it live again, for a page and a Library item.
- [x] The preview says the language goes live again, and publishing is asked of whoever undoes it.
- [x] A language that came down since for another reason stays down.
- [x] No new command: `crombolo revert` does it, and a test tries it there.
- [x] Unpublishing one language is among the operations of `938`, or this doc says why not.
- [x] Release notes.

## Implementation

**Failing first, 2026-12-31.** `tests/undo-brings-back-a-language.test.ts`: the page and the Library item stayed live in English alone, in Main and in a workspace. The last language of two and both at once came back already, as nothing was live then. An undo of an edit and a move set a language live whose time had passed since, which `1161` had left.

- **`leftAsTheyWere`** (`packages/transfer/src/revert.ts`) no longer takes a page as left alone where the change took a language down that is down still. `leavingDown` says which (`again`), and the preview, the undo and what is in its way go by it.
- **One way only.** The plan compares what is live now with what the undo would leave. A language that came up since isn't asked about: a page left down by the publish and set live by its time since would have come down.
- **`places/<key>` has `down` in its `after`:** the languages the change took down. The place said only whether the page was live at all, so a change that moved a page and took down one language looked like one that only moved it. No migration: a change from before says it by the place alone, and where it moved the page too it can't, so its undo is as it was.
- **The preview** has `live` for an item, by the languages' names. `Goes back` said nothing of being live.
- **The right to publish** was asked already, of every page in a change, and a test holds it.

**Tests.** The file above and `undo-brings-back-a-language-cli.test.ts`, which tries `crombolo revert` in a site's folder and with `--profile`, on both databases. The pairs are of pages without languages; `unpublishDanish` is among the operations of the sequences' `mixed` site already, with its undo judged by the second site.
