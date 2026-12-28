# 1025 — Every change finished in Main is announced

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who hosts Crombolo, I want to hear of every change finished in Main, so that none stays in Main only and stops a later one from being passed on.

## Context

Reported by people who host Crombolo, 2026-12-29, who tried each on 0.116.0 and counted the events. Read in the code here, not yet reproduced.

`388` raises `Crombolo.ChangePublished` for a change made in Main, once it is finished. Two leave a finished change, of kind `edit`, and no event:

- **A dictionary file imported** (`POST /dictionary/import`). A later workspace that touches the dictionary is then refused where it is passed on: *content/dictionary.jsonl is not as the change found it*.
- **An empty Library folder moved to the bin.** One with items in it is announced. The empty one is passed over on purpose, *no news there* (`createElementEventSink` in `packages/server/src/content-events.ts`), but its change is still recorded and closed.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Every change made in Main that ends finished raises `Crombolo.ChangePublished` once, in its own transaction, with `By`, `Tool`, `Kind` and `Needs` as `388`, `395` and `411` have them. A binned folder is `Kind: delete` with its name, empty or not.
- [ ] A dictionary import is announced once however many words it brings, and not at all where it changes none.
- [ ] `tests/every-change-has-a-place.test.ts` holds every act Main alone takes to it: one that leaves a finished change leaves its event, so a new act can’t miss it.
- [ ] An act that is refused, or a change still open, raises none.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
