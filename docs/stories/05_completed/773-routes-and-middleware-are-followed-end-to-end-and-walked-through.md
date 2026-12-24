# 773 — Routes and middleware are followed end to end, documented and walked through

**Epic:** O — Building a site · **Priority:** should · **Size:** M · **Release:** 0.110.0
**Depends on:** 767, 768, 769, 770, 771, 772 · **Ships with:** 767–773, in one release

## Story

As a developer new to Crombolo, I want to be walked through adding an endpoint and a middleware and
trying them before they are live, so that I know how a site's own server code is kept and changed.

## Context

From the proposal [`routes-in-components.md`](../../proposals/routes-in-components.md), accepted
2026-12-23. Stories `767`–`772` each test their own part. This one follows the journeys across them
on a running site, as story `753` does for forms, and writes what a reader is told.

## Decisions

Taken 2026-12-23.

1. **The site's copy is shown and approved before it is written,** in English and Spanish.
2. **Two walkthroughs, by the command line** (asked, 2026-12-23), after *Your first server action*:
   *An endpoint of your own*, and a short one for middleware, *Send an old address on*, which makes one,
   tries it in a workspace, brings it in and turns it off. One walkthrough for both, and none for
   middleware, were offered and not chosen.
3. **A new guide, *Server code*,** among those under Build (asked, 2026-12-23): what actions, routes,
   middleware and `after()` are each for, which to use when, and a short example of each. The site had
   no guide for developers to add a section to. Leaving it to the walkthroughs was offered and not
   chosen.
4. **The copy is drafted from the site as built,** so that what a reader is told they will see is what
   they do.

## Acceptance criteria

- [x] `tests/integration/routes.integration.ts` follows, on a site started as a reader starts one:
  - a route made with `crombolo components new routes/<name>`, called, changed, and answering as
    changed with no restart;
  - a route and the island that calls it changed in a workspace, tried on its site, sent for
    approval under a workflow covering *Types and code*, approved and live;
  - a route taken away in a workspace while a template still names its address: the merge stops,
    names the file, and goes on with `--accept-lossy route-removed`;
  - a middleware made in a workspace, redirecting there and not on the live site, merged, then turned
    off with `crombolo components middleware disable` and no longer run;
  - a middleware that throws on a workspace's site, the live site untouched;
  - `after()` in a route, run once the answer has gone;
  - a site as the release before left it, with routes in its config: refused at start, converted by
    `crombolo upgrade check --fix`, and answering at the same addresses.
- [x] The file is in `test:integration:postgres`, and anything that runs on one database only is
      listed in `docs/testing.md`.
- [x] A browser test of the Routes and Middleware rows: a route made and saved, the question at a
      protection turned off, a middleware moved up, one turned off; and the accessibility sweep
      knows the new screens.
- [x] Both walkthroughs, in both languages, followed by `cli-site.integration.ts` as the others are.
- [x] The *Server code* guide, in both languages, listed under Build, each example of it type-checked or
      run by a test, and linked to and from the walkthroughs.
- [x] `docs/rendering.md` describes routes, middleware and `after()` as they are, with nothing of the
      config's `routes`; `docs/workspaces.md`, `docs/actions.md`, `docs/permissions.md` and
      `docs/extension-threat-model.md` say what the Code permission now reaches.
- [x] The demo's pages for developers, and the features page, name routes and middleware in the back
      office, as approved.
- [x] The release notes open with what changed for a site that has routes, and what its operator
      does first.

## Implementation

Built 2026-12-24.

- **`tests/integration/routes.integration.ts`** has every journey named, and one of its own: middleware made in Main while
  the site runs, put in order, turned off and on. All eight tests pass on SQLite. It is in `test:integration:postgres`, and
  nothing in it runs on one database only. It starts its own commands, as everything in `tests/integration/` does.
- **The browser tests** were there already, from `767`, `769` and `770`: `routes`, `middleware` and `workspace-routes`, and four
  screens in `accessibility-screens.ts`. They hold all the criterion names, so none was added.
- **Docs:** `docs/permissions.md` has "What Code reaches", which the actions guide and the threat model point at.
  `docs/rendering.md` said the Routes row was read-only in a workspace, and no longer does. All were read again once `771` was
  on `main`.
- **Found by the journeys:** no fault in what a route, a merge or `after()` does. Turning a middleware off was said to
  hold at once on every server, where another server, or one running beside the command line, follows at its next look: 5
  seconds, 2 in development. The words are changed, not the behaviour.
- **The copy** was approved on 2026-12-24 and written as approved, in both languages: the walkthroughs, 22nd and 23rd on the
  Walkthroughs page, the guide under Build after *Forms*, a paragraph in *For developers* and a *Server code* feature page. That
  page has no picture, the one feature without. No Spanish speaker has read the Spanish.
- **What follows it:** `cli-site.integration.ts` runs both walkthroughs on a site that is up throughout, saving in the workspace
  as the back office does. `tests/docs-server-code.test.ts` type-checks, checks and lists the guide's examples.

**In CI, 2026-12-24** (run 51523930422, the commit tagged `v0.110.0`): the browser suite and the integration files on both
databases passed. The accessibility sweep is not in CI and was run locally: the Routes and Middleware screens pass in Light, Dark,
High contrast and by keyboard. High contrast fails elsewhere, on one green (`#1cae5e` on white, 2.89:1): a key's name on two
Analytics screens and the *Save* label on a covered page.
