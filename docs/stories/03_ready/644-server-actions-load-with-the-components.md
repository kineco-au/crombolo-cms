# 644 — Server actions load with the components

**Epic:** O — Building a site · **Priority:** should · **Size:** L · **Release:** 1.0
**Depends on:** —

## Story

As a site's developer, I want my server actions kept in `components/` and loaded with the templates
that use them, so that a page and the action it posts to always change together, on every node, and
travel in every bundle.

## Context

From the proposal [`actions-in-components.md`](../../proposals/actions-in-components.md), accepted
2026-12-18. Story `219` put actions in `actions/`, listed in `crombolo.config.ts` and imported as
`#actions/…`, loaded once at boot. A bundle carries `actions/` only when the site's code globs list it,
so a site using actions can build a bundle whose pages fail (story `227`, superseded by this one). The
proposal answers `219`'s three reasons for keeping actions apart: one module, not two; the endpoint and
the page from the same snapshot; server code kept out of islands.

Every generation imports every module again and keeps the old one until the process exits
([`rendering.md`](../../rendering.md)), so code at the top of an action module runs again with each
snapshot. [`actions-in-workers.md`](../../proposals/actions-in-workers.md) proposes the worker that
would unload it, after 1.0; a site written to this story's rule runs unchanged there.

## Decisions

Taken 2026-12-18, each asked on its own.

1. **A folder of their own, `components/actions/`:** actions sit in the components tree in their own
   folder, as `forms/` does, and nowhere else under `components/`.
2. **Subfolders, the path in the id:** `components/actions/cart.ts` answers as `cart.add`, as today;
   `components/actions/shop/cart.ts` as `shop/cart.add`, at `/crombolo/actions/shop/cart.add`. A
   folder or module name with a dot is refused, as a module key with one is today. Moving a file
   moves its endpoint, so a page already open posts to an address that is gone: it is answered 404,
   as any action that no longer exists.
3. **No shared place for long-lived code:** an action uses what `@crombolo/crombolo` offers
   (`site()`, `cart()`, settings) and keeps nothing between calls. There is no `lib/` or
   `#lib/*` for it; a site needing a client or pool of its own has none in 1.0.
4. **Warned, with `dispose()`:** the snapshot check warns, not refuses, when an action module starts
   something at its top level (a timer, a listener, a connection), naming the file and line. A module
   may export `dispose()`, called when its snapshot is retired, to stop what it started; an error in
   it is logged and changes nothing else.
5. **A post runs the current snapshot's action:** a visitor whose page came before a change posts to
   the new code, on whichever node answers. Actions should refuse input they do not expect, and the
   docs say so.

**No new CLI command:** actions are files; `crombolo components check` reports a bad action module as
it does a template, and story `646` moves them.

## Acceptance criteria

- [ ] Action modules live in `components/actions/` and its subfolders; an action module anywhere else
      under `components/` is refused, named. Each export is an action, its id the module's path and the
      export's name (`cart.add`, `shop/cart.add`); a folder or module name with a dot is refused.
- [ ] The views snapshot loads them with the templates; `/crombolo/actions/{id}` answers from the
      current snapshot, so a change reaches the page and its action together, on every node; an id
      that no longer exists answers 404.
- [ ] An export that is not a function, or two actions on one id, fails the snapshot, which is not
      swapped in; the site keeps the last good one and says why, as for a template that does not
      compile.
- [ ] The snapshot check warns of a timer, a listener or a connection started at an action module's
      top level, naming the file and line; `dispose()`, where a module exports it, is called when its
      snapshot is retired, and an error in it is logged.
- [ ] The config's `actions` list and the `#actions/*` import are gone; views import an action as any
      other component.
- [ ] An island refuses to import an action module, and receives an action only as a prop, as today.
- [ ] A bundle carries the actions with `components/`; a site using actions builds a bundle whose
      pages render wherever it is installed, held by a test.
- [ ] `crombolo commerce add` writes `components/actions/cart.ts`; `crombolo init`'s templates, the
      demo and Harbourstone use the new place.
- [ ] Tests: loading per snapshot, the endpoint following a change, subfolder ids, a moved module's
      404, the checks and the warning, `dispose()`, islands refused, the bundle.
- [ ] `docs/rendering.md` ("Server actions": the folder, ids, keeping nothing between calls, the
      warning, `dispose()`, a post running the current code), `docs/writing-components.md`,
      `docs/bundles.md` and the release notes.
