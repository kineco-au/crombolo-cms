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

- [x] A workspace's page keeps its name, description, who it is shared with and its facts at the
      top, with *Changes* and *Temporary records* as tabs below. The address holds the tab, so
      Back, a reload and a link return to it.
- [x] *Changes* holds what the page lists today, with *Undo change*.
- [x] *Temporary records* lists each record the signed-in person's own visit made in this
      workspace, with its name and kind. Nobody else's is listed, an administrator's view included.
- [x] A toggle for each kind the list holds shows or hides it, with its count. They use the style
      of the back office's existing filter buttons.
- [x] *Clear* asks with `ask()`, then destroys the visit's records. Ending a session started as
      one of them is a hook, `onScratchCleared`, for story `733`, which makes that session.
- [x] Each tab shows its count.
- [x] `crombolo workspace records <name>` lists them, `--kind` filters as the toggles do, and
      `--clear` clears them, for the signed-in person's own visit; `-o json`; in the CLI reference
      and run by a test, refusals included.
- [x] Unit tests of the list, of one person not seeing another's, and of Clear. A browser test of
      the two tabs.
- [x] `docs/workspaces.md`, `docs/rendering.md` and the release notes.
- [ ] Tests on Postgres: left to CI.

## Implementation

Built 2026-12-22.

- **Whose records:** the visit cookie is host-only, set on the workspace's site, so neither the
  back office nor the command line sees it. Each record now keeps who posted (`site.poster()`, from
  the signed workspace access cookie or the preview's principal, story `724`) in a new column,
  `scratch_record.person`: migration 156, `AddScratchRecordPeople`, release 0.108.0, undone in every
  test rewind. A person's list is theirs across their visits in the workspace. A share link's
  holder's records are listed on nobody's page. Taken by the build in place of stopping; reported to
  the maintainer.
- **Data:** `scratchRecordsOf` and `clearScratchOf` in `packages/data/src/scratch-records.ts`.
- **Routes:** `GET /workspaces/{key}/records?kind=` (`{ total, kinds, items }`, an unknown kind a
  400) and `DELETE /workspaces/{key}/records` (`{ cleared }`), in `workspaces.ts`; reading the
  workspace is enough, as each clears only their own. Records are listed by
  `packages/server/src/scratch-listed.ts`.
- **Back office:** `workspaces-page.js` keeps the details at the top, then a tab group, *Changes N*
  and *Temporary records N*, the tab held in the address as `tab=records` (`workspaces-state.js`).
  The kind toggles reuse the Changes panel's filter pills (story `667`), moved unchanged into a
  shared `plugin/filter-pills.js`. *Clear* asks "Clear temporary records?"; the list's model is
  `workspace-records-model.js`. Kinds are Members and Pages until story `738` adds Orders.
- **Command line:** `crombolo workspace records <name>`, `--kind member|page` (not with `--clear`),
  `--clear`, `-o json`.
- **Words:** "Changes", "Temporary records", "Members", "Pages", "Clear", "None yet.", rows such
  as "Member, ada@example.test" and "Page, changed"; "Temporary records cleared."; the command's
  `cleared N temporary records` and `no temporary records`.
- **Tests:** `scratch-records.test.ts`, `workspace-records.test.ts`, two more in
  `interceptable-scratch.test.ts` (each person sees only their own; a second administrator none;
  Clear only the caller's), `workspace-records-cli.test.ts`, and the browser test
  `workspace-records.browser.ts`. The full SQLite suite passed but for two expectations in
  `scratch-visits.test.ts`, fixed in the test and passing alone (8 of 8).
