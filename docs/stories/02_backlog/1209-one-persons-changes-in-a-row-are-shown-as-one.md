# 1209 — One person’s changes in a row are shown as one

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1206

## Story

As somebody reading the list of changes, I want several small changes one person made one after another shown as one row I can open, so that the list reads as what was done and not as every act.

## Context

Since `1206` each thing done straight in Main is a change of its own, and nothing gathers for ten minutes. The maintainer asked for that with rollups, 2026-12-31: the grouping is in what is shown, and what is recorded stays one change for each act.

**Nothing is built until the maintainer has approved a design board for it:** the grouped row in *Changes*, opened and closed, and what *Undo* on it asks.

## Plan

An outline, settled with the board.

1. **What is grouped:** changes made straight in Main by one person, one after another with nobody else's between, each of a kind `1206` lists. A published workspace, a change with no workspace, an import and a restore are never grouped.
2. **Where:** in the list only, worked out as it is read. Nothing is stored, so a change is found, passed to another site and undone as itself.
3. **The row** says who, how many and from when to when, and opens to its changes.
4. **Undo** on the row undoes each, newest first, and stops at the first that is refused, saying which.
5. `crombolo changes list` has `--grouped`, or says why the command line shows each.

## Acceptance criteria

- [ ] Five moves by one person, one after another, are one row in *Changes* that opens to five.
- [ ] Somebody else's change between them makes two rows.
- [ ] Undo on the row undoes each, newest first, and says which was refused where one is.
- [ ] Each change is still passed to another site, and announced, by itself.
- [ ] Built to the approved board, with a browser test of the row.
- [ ] The command line lists them grouped where asked, or the doc says why not.
