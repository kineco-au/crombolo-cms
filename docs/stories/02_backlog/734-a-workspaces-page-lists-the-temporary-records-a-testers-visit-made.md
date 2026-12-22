# 734 — A workspace's page lists the temporary records a tester's visit made

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 726

## Story

As someone trying a workspace's site, I want to see and clear the temporary members, orders and
pages my visit made, so that I know what my testing left and can start again.

## Context

From story `726`, decided 2026-12-22: what a wrapped action writes off the live site goes to a
scratch store, each tester's own, gone an hour after their last visit. Until now the only record of
it is the "Intercepted, not performed" card after each post.

A preview in Main has no workspace's page, so its temporary records are seen on the card alone.

## Decisions

Taken 2026-12-22:

1. **Named "Temporary records".**
2. **The workspace's page has two tabs** under its details, which stay at the top: *Changes*
   first, as today's list, and *Temporary records* second.
3. **A toggle for each kind** (Members, Orders, Pages, and any other the store holds) shows or
   hides it. They are styled as the back office's filter buttons are elsewhere, not as drawn.
4. **Read-only, with Clear.** A tester sees their own, and nobody else's.

## Design

Approved 2026-12-22: "A workspace's page: details, then the Changes tab" and "A workspace's page:
the Temporary records tab", on the board "Story 645: server actions in the back office"
(https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q). The filter buttons take the back office's own
style, per decision 3.

## Acceptance criteria

- [ ] A workspace's page keeps its name, description, who it is shared with and its facts at the
      top, with *Changes* and *Temporary records* as tabs below. The address holds the tab, so
      Back, a reload and a link return to it.
- [ ] *Changes* holds what the page lists today, with *Undo change*.
- [ ] *Temporary records* lists each record the signed-in person's own visit made in this
      workspace, with its name and kind. Nobody else's is listed, an administrator's view included.
- [ ] A toggle for each kind the list holds shows or hides it, with its count. They use the style
      of the back office's existing filter buttons.
- [ ] *Clear* asks with `ask()`, then destroys the visit's records and ends a session started as
      one of them.
- [ ] Each tab shows its count.
- [ ] `crombolo workspace records <name>` lists them, `--kind` filters as the toggles do, and
      `--clear` clears them, for the signed-in person's own visit; `-o json`; in the CLI reference
      and run by a test, refusals included.
- [ ] Unit tests of the list, of one person not seeing another's, and of Clear. A browser test of
      the two tabs.
- [ ] `docs/workspaces.md`, `docs/rendering.md` and the release notes.
