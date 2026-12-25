# 811 — The back office calls the server one way

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.111.1
**Depends on:** —

## Story

As someone building a back office screen, I want one function that calls the site's API, so that I do not
write another, and a refusal is read the same way on every screen.

## Context

Asked for by the maintainer 2026-12-25, from a look for repeated code that day.

The plugin (`packages/backoffice-host/plugin`, about 380 files) has no one place that calls the server.
Counted on 2026-12-25:

| What | Files |
|---|---|
| Call `fetch` themselves | 55 |
| Read the back office's address from the page's `<base>` | 79 |
| Define a `base()` of their own, in three spellings | 40 |
| Add the workspace header | 29 |
| Use the shared `callerOf` (`workspace-client.js`) | 2 |

Each wrapper is a few lines, and they have drifted:

- **What a refusal says.** 16 places read `body.message`, 6 `body.title`, 3 `body.detail`; a refusal whose
  words are in the field a screen does not read shows that screen's fallback instead of the reason.
- **What a refusal is.** Most throw an `Error`; `callerOf` throws one with `status` and `body`;
  `module-client.js` returns `{ ok, status, …body }`; `commerce-dashboard.js` throws a class of its own.
- **Content type.** Some send `content-type` only with a body, some always.
- **An empty answer.** Only `callerOf` allows for `204`.

`session-guard-model.js` wraps the page's `fetch` to sign in again when a session has ended: whatever is
shared must still go through `fetch`, so it stays covered.

## Decisions

Decision 2 and the release are the maintainer's, 2026-12-25; the rest were taken as defaults, the
maintainer's to change:

1. **One module, `api.js`,** holds `base()`, the address of a route (`apiUrl(name, path)`, and the
   Management API's), and `callerOf(name)`, moved from `workspace-client.js`.
2. **A refused call is thrown:** an `Error` with `status` and `body`, its words taken from `detail`, then
   `message`, then `title`, then what the caller gives. A screen that shows a refusal in place keeps a
   small wrapper that turns it into `{ ok: false, message }`.
3. **Nothing a person sees changes.** Each screen keeps its own words for when the server gives none. Where
   a screen showed its fallback only because it read the wrong field, it now shows the server's reason:
   those are listed in the story as they are found.
4. **The workspace header stays asked for,** by the caller, as now: some calls are Main's whatever
   workspace is chosen.
5. **A test keeps it so:** `fetch(` and a read of `<base>` are refused in the plugin outside `api.js`,
   with each exception listed and why (the session guard, an upload that reports progress, a download).
6. **Moved in batches,** an area at a time, each batch a commit with its screens' tests run.

## Plan

Planned 2026-12-25. Checked against the code that day:

- **Refusals already agree with their screens.** Each client looked at reads the field its routes answer
  (`analytics.ts` and `site-searches.ts` send `title` and `message` or `detail` together), so no screen
  was found showing its fallback for want of the right field. The server answers refusals in four
  shapes: `{ message }` (45 places), `{ title }` (11), `{ error }` (11) and problem details. The shared
  reader takes `detail`, `message`, `title`, then `error`.
- **Refused calls are mostly thrown:** about 135 files catch one, 28 test an answer's `ok`.
- **Of the 55 files that call `fetch`, 13 add the workspace header and 42 do not.** Adding it for all
  would change what the 42 read wherever the server honours it, so it stays the caller's to ask for,
  said once where a client makes its caller: `callerOf('forms', { workspace: true })`.
- **Two wrappers of the page's `fetch` stay as they are:** the session guard and the connection guard
  (`connection-guard.js`). Umbraco's own client and its interceptors are not touched.
- **Not JSON:** a download (`download.js`), a file's body (`file-body.js`), an upload and a count that is
  polled each have a reason to call `fetch`; they take their address from `api.js` and are the listed
  exceptions.

Steps, each a commit:

1. `api.js` with its tests, and the test that lists every file still calling `fetch` or reading
   `<base>`: the list starts full and only shrinks.
2. `workspace-client.js` and `releases-client.js` import `callerOf` from it.
3. The other 21 `*-client.js` files, an area at a time: components and types; forms and entries;
   translation and dictionary; search, synonyms and analytics; bundles, schema transfer and received
   files.
4. The screens that call `fetch` with no client of their own: settings and dashboards, then the rest.
5. The 40 `base()` copies that only build a link, not a call.
6. `docs/development.md`.

Tests: `api.js` is pure given a `fetch`, so it is tested without a browser; each batch runs the model
tests of its screens; the browser suite runs once in CI at the end.

## Acceptance criteria

- [x] `api.js` gives the back office's address, a route's address and a caller for a named set of routes;
      its tests cover a body sent, none, a `204`, a refusal in each of the three fields, and an answer
      that is not JSON.
- [x] Every `*-client.js` and every screen that called `fetch` itself calls through it; no file but
      `api.js` reads `<base>`. The exceptions are listed below.
- [x] A refusal carries its `status` and `body` wherever it is caught.
- [x] A test fails for a `fetch(` or a read of `<base>` outside `api.js` that is not a listed exception.
- [x] A call made after a session has ended still signs in again and is sent once.
- [x] No word, address or request a screen sends changes, but for the refusals of decision 3, each listed
      below.
- [x] The browser suite passes unchanged.
- [x] `docs/development.md` says where a screen's calls go.

It adds no operation, so no command.

## Implementation

- `api.js`: `base`, `apiUrl`, `managementUrl`, `callerAt(address, options)` and `callerOf(name, options)`;
  `settled` and `answered` turn a refusal into a result, `saying` and `notAllowedOr` give it a screen's own
  words. It works with no page, so the unit tests import it. `workspaceHeaders`, `headerFor` and
  `WORKSPACE_HEADER` moved there from `workspace-client.js`, which still exports them.
- Options keep each request and its words as they were: `workspace`, `headers` (`undefined` leaves one out),
  `send` (`coveredFetch`, or a test's), `reads` (which fields hold the words), `otherwise`, `strict` (an
  answer that is not JSON is an error).
- **The exceptions,** in `tests/backoffice-api.test.ts` with why: `connection-guard`, `session-guard`,
  `scheduled-prompt`, `covered-prompt`, `handover-prompt`, `publishing-contract`, `markdown-preview-app`,
  `download`, `file-body`, `media-jobs`, `shared-code`, `theme-sync` (its save), and `workspace-client` (a
  publishing action, and a workspace sent back). All but the two guards and `publishing-contract` take any
  back office address from `api.js`.
- **`document.baseURI` is not held to this:** 33 files resolve a link against it, none a call.
- **Refusals that now say why** (decision 3). Where content is locked, a workflow covers the item, or the
  tab's workspace is gone, the server answers a title and detail, which these read past to their own words or
  none: types and their files and folders, form folders, what is read of components, routes and middleware,
  the dictionary, page addresses, the schema import, workspaces, releases, approvals, history, comments and
  the live side's form entries.
- **Kept, by `reads`:** `title` for a received file added to the library and for CI access, `reason` for a
  webhook's workflows and media permissions, `message` then `title` for history, `detail` for two-factor
  sign-in, `detail` then `message` for components and forms saved as files, `message` for an extension's
  screen. Screens that gave one fixed sentence still do.
- **Compared:** the 43 modules that load without a page had their exports called with stand-in arguments,
  before and after, against eleven kinds of answer: each request was the same but for that `content-type`, and
  each result but for the refusals above.
- **`content-type` is no longer sent with no body** by workspaces, releases, history, approvals and
  environment values.

## Notes

- Nothing outside the plugin imports from it, and an extension's own back-office code is not held to
  this: the supported API for extensions is unchanged.
- The 67 files that pass `credentials: 'include'` are more than the 55 that call `fetch`: some pass it to
  a helper. Each is found by the test of decision 5.
- Words built separately in the command line, the back office and the server (counts, sizes, times) are
  not this story: sharing those needs a module all three can load, which is not decided.

**Released in 0.111.1,** 2026-12-25: the browser suite passed in CI on its commit, 265 tests.
