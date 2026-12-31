# 1170 — A change the other site has undone isn't brought as new

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer working on a copy of a site, I want bringing its latest changes to leave out what it has undone, so that work somebody took back doesn't return.

## Context

Reported 2026-12-31 by people who host Crombolo, on 0.116.0, and read in the code of 0.117.0, which does the same.

A site had eight changes that came in by an import into a workspace, were published there and were later undone. A folder was made a copy of it with `crombolo pull`. Straight after, `crombolo workspace open <name> --from <site>` had one of the eight as missing, and stopped only because it carries templates: *You may not apply this change here*. With none carrying code, they would have been applied to the copy, and the undone work would be back. That was not seen, only read.

- `heldKeys` (`packages/data/src/repositories/changes.ts`): a change from elsewhere whose run is undone isn't held, and its own run is left out for the same reason. So the copy's file doesn't list it.
- `changesLacked` (`packages/cli/src/support/bring-changes.ts`) filters what the other site lists by kind alone, and not by how it stands.

## Plan

1. `changesLacked` leaves out what the other site has undone: `status` of `reverted`, which older sites answer already.
2. **Undone there and held here:** not brought, and named, as *undone on <site>, still here*, with the `crombolo revert` line for it. Nothing is undone by itself.
3. **Undone there and published again:** the later one is what stands. Try it: the copy holds it.
4. Whoever else takes changes by a list reads the same way: `workspace pull --from`, the back office's *Changes* of another site, and a deploy. Look for each and try it.
5. The list asked for has at most 500 changes. A site further behind than that is told so, and not that there is nothing to bring.

**Tests,** failing first, on both databases: a change imported into a workspace, published and undone, then a copy, with nothing to bring for `workspace open --from` and `workspace pull --from`; the same undone and published again; one that carries templates; one held here and undone there.

## Acceptance criteria

- [x] A change undone on the other site is not brought by any command or screen that brings its changes.
- [x] One undone there and still here is named, with how to undo it here.
- [x] One undone and published again there is brought once, or held by a copy.
- [x] It works against a site of an earlier release.
- [x] No new command: `workspace open --from` and `workspace pull --from` do it. An undo on the first site joins the sequences with the second site of `938`, or this doc says why not.
- [x] Release notes.

## Implementation

**What failed first** (`tests/change-undone-elsewhere.test.ts`, between two running sites): a change undone on the other site was in the list to bring, and was brought; one held here and undone there wasn't named; nothing was said past the newest 500.

- `changesLacked` (`packages/cli/src/support/bring-changes.ts`) answers the changes to bring, those undone there and still here, and whether there may be older ones. `sayLacked` says them. `workspace open --from` and `workspace pull --from` are the only two that bring changes by a list. There is no screen in the back office that does, and a push or a deploy sends what it is told to.
- **Undone there and still here:** this site is asked for each by its key, and it is named unless it is undone here too. The line has this site's `--profile` and `--env`, where the command was given them. One that came with a copy of a site, or with a bundle, is named with no line, as its run is the whole import.
- **Undone there in a workspace:** the change still stands, beside the one that undid it (`docs/changes.md`), so both are brought, in order. That is as it was. The second is stopped by a deletion nobody has accepted, and is left in a workspace here to settle.
- **An earlier release:** `status` and `total` are answered by every release that lists changes. Where `total` is missing, nothing is said of older ones.
- **Not in the sequences of `938`:** there the second site takes each change as soon as it is made, by its own requests, and never by this list, so an undo finds nothing left to bring.

**Tests.** `tests/change-undone-elsewhere.test.ts` on both databases, and `tests/site-copy-changes.test.ts` with real folders and commands: two changes taken from a copy, one with an action's code, published and undone at the source, then a new copy, which `workspace pull --from` and `workspace open --from` offer nothing; the same once one is put back.
