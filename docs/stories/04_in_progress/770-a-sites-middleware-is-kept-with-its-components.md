# 770 — A site's middleware is kept with its components

**Epic:** O — Building a site · **Priority:** should · **Size:** L · **Release:** 0.110.0
**Depends on:** 767 · **Ships with:** 767–773, in one release

## Story

As a developer, I want to place one entry in my site's config that runs the middleware kept as
files, so that middleware can be added and changed in the back office without a restart, within
what I let it reach.

## Context

From the proposal [`routes-in-components.md`](../../proposals/routes-in-components.md), accepted
2026-12-23, "One entry that runs the rest", the maintainer's idea. A site's middleware (story `210`)
is code its config imports and lists by stage, read as the site starts.

```ts
// crombolo.config.ts
import { componentMiddleware } from '@crombolo/crombolo/middleware'

export default defineConfig({
  middleware: {
    request: [securityHeaders(), componentMiddleware(), regionRedirect()],
  },
})
```

```ts
// components/middleware/oldShop.ts
import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const oldShop = defineRequestMiddleware(
  { name: 'Old shop', matcher: '/shop/:path*', order: 20 },
  (_request, _next, { url }) =>
    Response.redirect(new URL(url.pathname.replace('/shop', '/store'), url), 308),
)
```

`defineRequestMiddleware` and `definePageMiddleware` are `defineMiddleware` with the stage said by the
name. `defineMiddleware({ stage: 'route', … }, …)` is the only way to write one for the `route` stage.

`componentMiddleware()` stands for every middleware in `components/middleware/` of the stage it is
listed in. What is listed before it wraps it, and what is listed after it runs only for what the
files let through.

## Decisions

Taken 2026-12-23. Those asked on their own are marked.

1. **The config's list stays,** and is where `componentMiddleware()` goes. It sets the order, and it
   is where a package's middleware and the site's own listed there stay out of the back office's
   reach. A stage whose list has no `componentMiddleware()` runs no file of that stage.
2. **The order is a number in each file** (asked): `order`, lowest first, then by name. One without
   a number runs after those with one. A list in one file, and an order dragged in the back office
   and kept in the site's settings, were offered and not chosen.
3. **No rule of its own for who may change one** (asked): middleware follows the site's rule for
   other code. It is saved into Main where code may be, and goes by a merge where Main takes changes
   only by a merge. A save asks nothing that an action's does not.
4. **Turning one off is not a change to code.** It is kept with the site's settings, takes effect at
   once on every node, in Main and in every workspace that has not turned it on for itself (story
   `771`), and is allowed where Main takes changes only
   by a merge. `CROMBOLO_COMPONENT_MIDDLEWARE=off` turns all of them off, for whoever has the server.
5. **One that throws, or overruns, answers the error page,** as the config's does. It is never passed
   over: one that guards a page would let everybody in.
6. **The runner puts the files' middleware in the entry's place,** so each keeps its own matcher and
   its own name in the log, and all share the chain's one time limit.
7. **A change clears the pages the site has kept,** as a template's does. A CDN's are its operator's
   to clear, and a permanent redirect stays in a visitor's browser whatever is done: the docs say so.
8. **`defineRequestMiddleware` and `definePageMiddleware`,** asked for by the maintainer and approved
   as written here: each is
   `defineMiddleware` with its stage fixed, and takes no `stage`. The context is typed for the stage:
   a `request` middleware's has no `page` or `member`, and a `page` middleware's has both. The `route`
   stage has no function of its own, as `defineRouteMiddleware` would read as being about route
   handlers.
9. **Page routing stays fixed at the end of the chain.** Listing it as an entry was considered and
   declined; the list in the back office shows it in its place.
10. **One can be turned off and on while code is locked** (asked, 2026-12-23), with the Code permission:
    it changes no code, and a locked live site is where a quick way to stop one matters most. Refusing
    it was offered and not chosen.
11. **A new site's config lists `componentMiddleware()`** (asked, 2026-12-23), for the `request` and
    `page` stages, so that one made in the back office runs. A site that exists is untouched, and adds
    the line itself. Leaving it out was offered and not chosen.
12. **One turned off stays off when it is renamed,** so that a rename cannot turn it on.

## Design

On the board "Routes and middleware in Components" (story `767`), approved 2026-12-23: the
Middleware row, its list in the order it runs, and the order a request goes through.

## Acceptance criteria

- [x] `defineRequestMiddleware(options, handler)` and `definePageMiddleware(options, handler)` make
      what `defineMiddleware` does with `stage: 'request'` and `stage: 'page'`. Given a `stage` they
      are a type error, and refused at the save. In a `request` middleware reading `page` or `member`
      is a type error; in a `page` middleware both are typed.
- [x] Every named export of a module under `components/middleware/` that one of the three made runs
      where the config lists `componentMiddleware()` in its stage, for the requests its matcher
      selects, with the contract a listed middleware has (`docs/rendering.md`, "Middleware").
- [x] They run nested in the entry's place, in order: lowest `order` first, then by name. What the
      config lists before the entry wraps them, and what it lists after runs inside them.
- [x] They are read with each components snapshot: a save changes what runs on every node with no
      restart. A snapshot is not taken, and the save is refused naming the file, for a stage or a
      matcher that is not one, two of one name, an export none of the three made, or a default
      export.
- [x] A file of a stage with no `componentMiddleware()` in the config's list is not run, is listed as
      "Not run", and `crombolo components check` says why.
- [x] Each has its own name in the log and in a failure, and they share the chain's time limit. One
      that throws or overruns answers the error page with a reference.
- [x] Components has a Middleware row with its count. Its list shows, by stage and in the order they
      run, each one's name, matcher, whether it is on, and where it comes from: the site's own open in
      the editor, the config's are read only. Move up and Move down rewrite the numbers in the files.
- [x] The list shows the order a request goes through, Crombolo's own steps in their place and marked
      as fixed: `request` middleware, public files, routes, redirects, the page found, `route`
      middleware, public access, `page` middleware, the page.
- [x] One is made, opened, saved, renamed and deleted under an action's rules: the Code permission,
      never while code is locked, compiled first, audited, and refused in Main where Main takes
      changes only by a merge.
- [x] One is turned off and on from the list and with
      `crombolo components middleware disable <name>` and `enable <name>`, here and with `--profile`,
      audited, at once on every node, while code is locked too, and with the Code permission alone. One
      renamed while off is still off. `CROMBOLO_COMPONENT_MIDDLEWARE=off` turns all off, and the list
      says so.
- [x] `crombolo components new middleware/<name> --stage <stage>` writes one that passes the checks,
      with `defineRequestMiddleware` or `definePageMiddleware` for those stages.
      `crombolo components list --middleware` lists what the row does, and `-o json`. Each command is
      in the CLI reference and run by a test, its refusals included.
- [x] An island refuses to import a module under `components/middleware/`.
- [x] A change to a middleware, and turning one off or on, clears the pages the site has kept, and a
      browser that asks whether its copy is current is sent the page again.
- [x] A request runs one set from its first stage to its last, whatever is saved meanwhile.
- [x] `componentMiddleware()` listed twice in one stage is refused at start, by name.
- [x] `crombolo new` writes a config that lists it for `request` and `page`, in every template that
      serves its own pages, and one added there runs with no other change.
- [x] `docs/rendering.md` ("Middleware"), `docs/configuration.md`, `docs/writing-components.md` and the
      release notes, which say what a CDN's operator does and that a permanent redirect stays in a
      browser.
- [ ] Tests on SQLite and Postgres. *(They pass on SQLite. Postgres is run by CI, which these have not been through.)*

## Implementation

**Contract:** `packages/common/src/middleware.ts` (`defineMiddleware`, `defineRequestMiddleware`,
`definePageMiddleware`, `componentMiddleware`), bound to crombolo's types in `packages/crombolo/src/middleware.ts`.

**Running:** `loadMiddleware` (`packages/render/src/middleware.ts`) reads the modules of a snapshot.
`packages/server/src/site-middleware.ts` checks and retires them with it, puts them in the entry's place, and keeps
what is turned off. `middleware-order.ts` rewrites a number, `middleware-api.ts` answers the row and the switch, and
`middleware-offline.ts` is the same list for the command line. In `server.ts`, `componentMiddlewareFor(request)`
says which set a request runs, asked once before the chain's time starts and held for all its stages.
Story `771` answers a workspace's own set there.

**Back office:** `middleware-tree.js`, `middleware-overview.js`, `middleware-module.js`, `middleware-model.js`.

**Decided as defaults:**

- One with no `order` runs last, and a new one is written without one.
- What is off is one record in the settings the database keeps (`Crombolo.ComponentMiddleware.Off`), so there is no
  migration. It follows a rename by name, else by file and export, else to the only middleware left in its file.
- Moving one swaps two numbers, or numbers the stage again 10, 20, 30. It is refused where an `order` is not written as a
  number. It has no command: the number is in the file.
- With `CROMBOLO_COMPONENT_MIDDLEWARE=off`, a file that cannot run is logged and does not stop the start; saves
  and `components check` still refuse it. The list's header says "Turned off on the server", which the board does not show.
- With a workspace chosen the row is Main's and read-only, and nothing is turned off or on, until story `771`.
- `components new middleware/<name>` without `--stage` writes one for `request`.
- Files that could not be loaded at all answer the error page wherever the entry is listed.
- A page's ETag carries the middleware's snapshot and which of them ran. A public file's does not.
- The configs of the sites in this repository are as they were, as an existing site's is.

**Tests:** `tests/component-middleware.test.ts`, `tests/component-middleware.types.tsx`,
`tests/middleware-backoffice.test.ts`, `tests/browser/middleware.browser.ts` and two screens in
`accessibility-screens.ts`. The browser suite is CI's, and has not been run on these.
