# 1102 — Undoing a change and undoing an import are set side by side

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1089

## Story

As a developer, I want the two undos read beside each other, so that making them one is sized from what they do and not from a guess.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code. Found from the sizes of the files and the stories of 0.117.0, not from the code read line by line, which is why a reading comes first.

`crombolo revert <change>` undoes a published change (`change-undo.ts`, 1,858 lines; `change_item`, `applied_change`). `crombolo site revert` undoes an import (`packages/transfer/src/revert.ts`, 2,122 lines; `content_transfer_run`, `content_transfer_change`). Seventeen of 0.117.0's stories are faults in an undo, `1018`, `1022` and `1064` among them, and a rule mended in one is not thereby mended in the other.

`1089` gives the first of them the shared rules of where an item is. This reads what is left apart.

## Acceptance criteria

- [ ] A table in `docs/changes.md` says, for each kind of thing a change or an import can hold (a page, media, a Library item, a type, a file, a setting, a member, a place, an order, a deletion), how each undo records it, how each puts it back, what each refuses, and what each does when the site has changed since.
- [ ] Every difference is marked meant, with why, or not meant. Each not meant where people can see it is a story or is fixed in `1103`.
- [ ] What an import records that a change doesn't, and the reverse, is listed: it is what `1103` has to carry.
- [ ] `1103` is given its size from the table, and its criteria are corrected to it.
- [ ] Nothing in `packages/` changes in this story.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it adds a doc.
