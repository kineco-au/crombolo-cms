# 812 — Actions, routes and middleware share one editor

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** —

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

Taken as defaults, the maintainer's to change:

1. **One editor, `module-editor.js`:** a class the three extend, given what differs: the files it reads,
   how its address is read, the event that says they changed, and a place for what each adds.
2. **Each keeps its file, its element's name and its tag,** so the manifests, the addresses and the
   browser tests do not change.
3. **The overviews share their frame only:** which of the list, a module or a new one the address
   names, and the header. Each keeps its own rows.
4. **Nothing a person sees changes,** so no design board.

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

- Best built after 811, so the shared editor is written against one way of calling the server; it does not
  depend on it.
- `tests/browser/actions.browser.ts`, `routes.browser.ts`, `middleware.browser.ts`,
  `workspace-action-posts.browser.ts`, `workspace-routes.browser.ts` and
  `workspace-middleware.browser.ts` are the ones that open these screens.
