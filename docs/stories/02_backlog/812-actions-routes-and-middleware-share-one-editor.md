# 812 — Actions, routes and middleware share one editor

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.112.0
**Depends on:** 811

## Story

As someone changing how server code is edited in Components, I want the editor written once, so that a fix
to one of Actions, Routes and Middleware is a fix to all three.

## Context

Asked for by the maintainer 2026-12-25, from a look for repeated code that day.

Actions (story 645), Routes (767) and Middleware (770) each open a module of server code in the same
screen: its name, its code, what a save would be refused for, saving, renaming and following the address.
Their calls already share `module-client.js`. The screens do not:

| File | Lines | Lines identical to another |
|---|---|---|
| `action-module.js` | 353 | 170 with either |
| `middleware-module.js` | 293 | 250 with `route-module.js` |
| `route-module.js` | 316 | 250 with `middleware-module.js` |

What differs is small: the element's name, which list it reads, which event says its files changed, and
what each adds (an action's interception, a route's addresses, where middleware runs).

Their overviews repeat less, the header, the count, *New*, the empty state and the choice between the
list, a module and a new one:

| File | Lines | Lines identical to another |
|---|---|---|
| `actions-overview.js` | 198 | 106 with `middleware-overview.js` |
| `middleware-overview.js` | 328 | 62 to 106 |
| `routes-overview.js` | 179 | 62 to 70 |

## Decisions

The release is the maintainer's, 2026-12-25; these were taken as defaults, the maintainer's to change:

1. **One editor, `module-editor.js`:** a class the three extend, given what differs: the files it reads,
   how its address is read, the event that says they changed, and a place for what each adds.
2. **Each keeps its file, its element's name and its tag,** so the manifests, the addresses and the
   browser tests do not change.
3. **The overviews share their frame only:** which of the list, a module or a new one the address
   names, and the header. Each keeps its own rows.
4. **Nothing a person sees changes,** so no design board.

## Plan

Planned 2026-12-25. Checked against the code that day:

- **The pattern is there already.** The three trees of these rows extend `CromboloModuleTreeElement`
  (`module-tree.js`), each giving a `row` of what differs: its files, its event, how its address is
  read. The editor follows it.
- **What the three editors share:** following the address, the open module renamed, loading, the name
  field, checking and saving, and the frame they draw in. **What each adds:** an action creates one from
  a form and lists what it intercepted (`#create`, `#from`, `#intercepted`, `#actions`); a route asks
  before a save that takes an address away and lists its addresses (`#sure`, `#routes`); middleware lists
  where it runs (`#middleware`).
- A subclass cannot reach a `#private` method, so what a row adds is given as functions in its `row`
  (`before(save)`, `below(module)`), not as methods overridden.

Steps, each a commit:

1. `module-editor.js`: `CromboloModuleEditorElement`, from `route-module.js` and `middleware-module.js`,
   the two closest (250 of about 300 lines the same); those two become a `row` and what they add.
2. `action-module.js` onto it, its form and its interceptions given as what it adds.
3. `module-overview.js`: which of the list, a module and a new one the address names, and the header;
   the three overviews keep their rows and tables.

Tests: the models' tests as they are; the six browser files named below, run in CI.

## Acceptance criteria

- [ ] Loading, following the address, renaming, checking, saving and what is said of each are written
      once, and the three editors hold only what differs.
- [ ] The three overviews choose between the list, a module and a new one through one function.
- [ ] `action-module.js`, `middleware-module.js` and `route-module.js` together are under half their
      962 lines.
- [ ] Each screen looks and behaves as before: its words, its address, its requests and its events.
- [ ] The browser tests of Actions, Routes and Middleware, in Main and in a workspace, pass unchanged.
- [ ] The models' tests pass unchanged, and what is shared has tests of its own where it is pure.

It adds no operation, so no command.

## Notes

- After 811, as both are in 0.112.0: what is shared is written against one way of calling the server,
  and no file is moved twice.
- `tests/browser/actions.browser.ts`, `routes.browser.ts`, `middleware.browser.ts`,
  `workspace-action-posts.browser.ts`, `workspace-routes.browser.ts` and
  `workspace-middleware.browser.ts` are the ones that open these screens.
