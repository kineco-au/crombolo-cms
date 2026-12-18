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

- [x] Action modules live in `components/actions/` and its subfolders; an action module anywhere else
      under `components/` is refused, named. Each export is an action, its id the module's path and the
      export's name (`cart.add`, `shop/cart.add`); a folder or module name with a dot is refused.
- [x] The views snapshot loads them with the templates; `/crombolo/actions/{id}` answers from the
      current snapshot, so a change reaches the page and its action together, on every node; an id
      that no longer exists answers 404.
- [x] An export that is not a function, or two actions on one id, fails the snapshot, which is not
      swapped in; the site keeps the last good one and says why, as for a template that does not
      compile.
- [x] The snapshot check warns of a timer, a listener or a connection started at an action module's
      top level, naming the file and line; `dispose()`, where a module exports it, is called when its
      snapshot is retired, and an error in it is logged.
- [x] The config's `actions` list and the `#actions/*` import are gone; views import an action as any
      other component.
- [x] An island refuses to import an action module, and receives an action only as a prop, as today.
- [x] A bundle carries the actions with `components/`; a site using actions builds a bundle whose
      pages render wherever it is installed, held by a test.
- [x] `crombolo commerce add` writes `components/actions/cart.ts`; `crombolo init`'s templates, the
      demo and Harbourstone use the new place.
- [x] Tests: loading per snapshot, the endpoint following a change, subfolder ids, a moved module's
      404, the checks and the warning, `dispose()`, islands refused, the bundle.
- [x] `docs/rendering.md` ("Server actions": the folder, ids, keeping nothing between calls, the
      warning, `dispose()`, a post running the current code), `docs/writing-components.md`,
      `docs/bundles.md` and the release notes.


## Where it is

Built 2026-12-18 on branch `story-644`.

- **Loading:** `loadActions` (`packages/render/src/actions.ts`) reads `components/actions/` of a
  generation, subfolders included, and gives each export its id, the module's path and the
  export's name. A name with a dot, or anything but letters, digits, `-` and `_`, an export that
  is not a function, two modules on one id, one function as two actions and a module that does
  not load are problems, each naming its file. `dispose` is no action. An action with no problem
  is registered by function for rendering (`action-ids.ts`, apart from the loader so the JSX
  runtime an extension is built with never carries an import by path), so a page from any
  generation this process loaded renders its form by id.
- **With the views:** `ViewSnapshots` takes a `check`, run on a new generation in place before it
  is swapped in; a problem keeps it out, the views before it serving, and is reported in the log
  and `/health`'s `refused`. When the first generation's actions are refused the start fails, naming them; a first tree over the snapshot limits still starts as before. Core keeps each
  generation's actions (`actionGenerations`, `packages/server/src/actions.ts`) and calls the
  retired one's `dispose()`, and the serving one's at close. `actionRoutes` answers from the
  serving generation, so a post runs the current code; an id it lacks falls through to a 404.
  `crombolo install`'s build ahead and a workspace's own view tree run the same check.
- **The warning:** `startedAtTopLevel` reads a module's source for a timer, a listener or a
  connection at its top level, outside any function; each is warned of once, with file and line,
  by the start, each generation and `crombolo components check`.
- **Islands:** `importsAction` refuses a relative import that reaches `components/actions/` in the
  islands' build and in `crombolo components check`; `import type` stays allowed. `#actions/*` is
  gone from the server-only list.
- **`components check`** reports an action module's problems as a template's, refuses a folder
  named `actions` anywhere deeper in the tree, and lists the warnings as `actionWarnings`.
- **The config's `actions`** and the `#actions/*` import are gone: `CromboloConfig` has no
  `actions`; `crombolo init` writes `components/actions/.gitkeep` and no `imports`; templates no
  longer carry `files/actions/`. `crombolo commerce add` writes `components/actions/cart.ts` and
  leaves the config and `package.json` alone, its `config` output dropped. The kit's flavours
  reach the common `cart.ts` through `rootDirs` in the root `tsconfig.json`.
- **Sites:** Harbourstone's `cart.ts` and `bottlings.ts` and Plain Signal's placeholder moved to
  `components/actions/`; the READMEs' folder trees show it there.
- **Bundles:** the components section carries `.ts` files already, so actions travel in every
  bundle; installing one counts as installing code, as a template does.
- **Tests:** `tests/server-actions.test.ts` (loading, ids, subfolders, problems, the warning, the
  boot refused, a change reaching page and action together, a moved module's 404, a generation
  refused with the old one serving, `dispose()`, islands and `components check` refusing an
  import, the bundle built, refused without the code permission and installed with it, then
  rendering and answering); `commerce-cart`, `site-content`, `harbourstone-shop`,
  `harbourstone-no-shop`, `sites` and the browser suite's cart site moved to the new place.

**Decisions made in building:**

- "An action module anywhere else is refused, named": a function that is no loaded action fails
  the render naming `components/actions/` (the module cannot be named from a function), and
  `components check` refuses a folder called `actions` deeper in the tree.
- A generation returned to after an undo is not imported again, so what its `dispose()` stopped
  stays stopped; said in `rendering.md`.
- A workspace's own view tree loads its copy of the actions only to name them in its pages'
  forms; a post goes to Main's, by id (story `645` makes the copy read only).
- The warning is read from the source, so a plain case is caught and a clever one is not; it never
  refuses.
- A first view tree whose actions are refused stops the start; any other refusal of the first
  tree (its size) leaves the start as it was.
