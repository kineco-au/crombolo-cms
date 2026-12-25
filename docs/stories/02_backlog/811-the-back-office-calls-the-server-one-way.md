# 811 — The back office calls the server one way

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** to be decided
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

Taken as defaults, the maintainer's to change:

1. **One module, `api.js`,** holds `base()`, the address of a route (`apiUrl(name, path)`, and the
   Management API's), and `callerOf(name)`, moved from `workspace-client.js`.
2. **A refusal is one thing:** an `Error` with `status` and `body`, its words taken from `detail`, then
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

## Acceptance criteria

- [ ] `api.js` gives the back office's address, a route's address and a caller for a named set of routes;
      its tests cover a body sent, none, a `204`, a refusal in each of the three fields, and an answer
      that is not JSON.
- [ ] Every `*-client.js` and every screen that called `fetch` itself calls through it; no file but
      `api.js` reads `<base>`.
- [ ] A refusal carries its `status` and `body` wherever it is caught.
- [ ] A test fails for a `fetch(` or a read of `<base>` outside `api.js` that is not a listed exception.
- [ ] A call made after a session has ended still signs in again and is sent once.
- [ ] No word, address or request a screen sends changes, but for the refusals of decision 3, each listed
      below.
- [ ] The browser suite passes unchanged.
- [ ] `docs/development.md` says where a screen's calls go.

It adds no operation, so no command.

## Notes

- Nothing outside the plugin imports from it, and an extension's own back-office code is not held to
  this: the supported API for extensions is unchanged.
- The 67 files that pass `credentials: 'include'` are more than the 55 that call `fetch`: some pass it to
  a helper. Each is found by the test of decision 5.
- Words built separately in the command line, the back office and the server (counts, sizes, times) are
  not this story: sharing those needs a module all three can load, which is not decided.
