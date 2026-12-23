# 768 — Sites move their routes into components

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** 0.110.0
**Depends on:** 767 · **Ships with:** 767–773, in one release

## Story

As a developer upgrading a site that has route handlers, I want the upgrade to move them for me, so
that the site keeps answering at the same addresses without my rewriting them by hand.

## Context

From the proposal [`routes-in-components.md`](../../proposals/routes-in-components.md), accepted
2026-12-23. Story `767` reads a site's routes from `components/routes/`. Sites made since story `211`
list them in `crombolo.config.ts`, written there or imported from the site's own files. Story `646`
moved actions the same way, and story `751` forms.

## Decisions

Taken 2026-12-23.

1. **Moved, and then refused** (asked on its own; keeping both was offered and not chosen, as
   everything ships in one release). A site whose config still has `routes` does not start, and says
   to run `crombolo upgrade check --fix`.
2. **A route is moved whole or left,** as a form is (story `751`). One that cannot be moved exactly is
   left as it was, with the reason and what to write, and the site does not start until none is left.
3. **`fromRouteModule`** stays, and is written in the route's new module.
4. **The site's own code that only routes use moves with them** (asked, 2026-12-23), to
   `components/shared/`, with what it imports in turn: `src/records.ts` becomes
   `components/shared/records.ts`. That is where helpers belong already, and the back office lists them
   there. A route is left where a file it needs is used by anything else, such as a job. Leaving every
   such route, and moving shared files too, were offered and not chosen.
5. **The routes that can move do, beside those that are left,** which stay in the config and still stop
   the start. The new files are checked as a save is (story `767`), then all are written or none.
6. **An empty `routes: []` stops nothing,** and the fix takes it out.

## Acceptance criteria

- [x] `crombolo upgrade check` names each route in the config with the file it becomes, or why it is
      left and what to write, and changes nothing. It exits as blocked while any is left.
- [x] `crombolo upgrade check --fix` writes each into `components/routes/`, with the imports it uses
      rewritten for its new place, and takes `routes` out of the config. Every file is written or
      none.
- [x] A file outside `components/` that only routes use, and each it imports, moves to
      `components/shared/` with every import of it rewritten, and is listed in the report.
- [x] A route is left, with every file as it was, where it cannot be moved exactly: its handler reads
      something the config file itself declares, it needs a file of the site's from
      outside `components/` that something else uses too, the config builds its list in a way that cannot be read, a file is already
      at a path it or its code would take, or the list's order gives an address to another route than `767`'s
      decision 8 does. Each has its own reason and what to write.
- [x] A site whose config has `routes` is refused at start, naming the fix, on `crombolo start`'s
      page too. A site with none is untouched.
- [x] A bundle, a site's export or a change made before, whose config carries `routes`, is refused by
      name: upgrade the site it came from first.
- [x] A moved route answers as it did: its path, methods, options and what it returns, compared
      before and after on a site with several.
- [x] `docs/packaging-and-upgrades.md`, and the release notes' upgrade notes: what an operator runs,
      and that a site with routes does not start until it has.
- [ ] Tests on SQLite and Postgres. (SQLite here; Postgres is CI's.)

## Implementation

- **The plan** is `packages/cli/src/support/upgrade-routes/`, `plan.ts` first. The config and the files it imports are read
  as text, by a small lexer (`code-tokens.ts` in `@crombolo/core`), as TypeScript 7 has no stable parser to use; each route
  read is matched to the object the running config gives, so one that does not match is left, never guessed.
- **Tried as a save is:** the modules are loaded in a temporary snapshot beside the extensions' routes
  (`tryRoutesOffline`); what is refused is left, with the words of the refusal, and the rest planned again.
- **All or none:** `support/all-or-none.ts`, taken out of the forms' conversion, which uses it too.
- **The refusal** is `routes-before.ts` in `@crombolo/server` (`RoutesBeforeError`), at start and in `crombolo install`;
  `crombolo upgrade` refuses before its backup. `routesBeforeIn` in `@crombolo/core` finds one in a bundle or a change.
- **Gone:** the config's `routes` type, `configRoutes`, and what listed a route as from the config.

Taken as defaults:

- A file that makes routes and exports something besides goes to `components/shared/`, and a module in
  `components/routes/` passes its routes on, as every export there must be a route.
- A file of types alone that only moved files use goes with them.
- A route the config also exports is left, as what imports it cannot be told. So is every route of a file that holds one
  that is left.
- `upgrade check` names code in `components/routes/` that is no route, and moves none of it: which file it belongs in is
  the site's to say.
- No site, template or example here listed routes but `docs/examples/crombolo.config.ts`, which no longer does.

Tests: `tests/upgrade-routes.test.ts`: every kind of list moved and compared as answered before and after, each reason a
route is left, a write and a removal failing half way, the refusals; `tests/bundle-code.test.ts` for a bundle. Tests that
gave a server `routes` in its config serve them from a module now (`tests/support/component-routes.ts`).
