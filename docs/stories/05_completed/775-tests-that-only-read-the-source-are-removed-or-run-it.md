# 775 — Tests that only read the source are removed, or run it

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.110.0
**Depends on:** —

## Story

As a maintainer, I want each test to fail when something breaks and not when a line is reworded, so
that a failure is worth reading and code can be changed without editing tests that prove nothing.

## Context

Asked for by the maintainer 2026-12-23, and found by a scan of the 712 unit test files the same day:
those that never run what they are about, and match strings in this repository's own source. They fail
when a line is reworded and pass when the behaviour breaks.

The scan searched by pattern and read the likely files. It did not look for tests that repeat each other
in different files.

## Decisions

Taken 2026-12-23, approved by the maintainer as suggested:

1. **Removed,** as copies of the code, or of its colours and words:
   - `start-site.test.ts`: every test that reads `scripts/start-site.ts` as text, under *The compose
     invocation*, *Ctrl-C*, *The container --docker leaves behind* and *What it runs*. Those that run the
     script stay, and so do the checks of `.gitignore`, `compose.yaml` and the workspaces.
   - `branding.test.ts`: *Repaints the accent…*, *Puts white on the accent…*, *Leaves the semantic
     colours alone…*, *Set the wordmark in cocoa…*, *The favicon is the mark alone…*, *Says bundle in the
     flow…*, *Names its three views…* and *Loses the two curves…*.
   - *One row, Content types, and no headings or notes* (`type-tree-model.test.ts`), *The group editor
     shows each area and heading by its name* (`area-names.test.ts`) and *Says bundle where Umbraco said
     package* (`bundles-backoffice.test.ts`).
   - *Registers completion and hover through monaco…* (`tailwind-completion.test.ts`), and *Translates
     what it inserts…* and *Hides the inserts…* (`tsx-snippets.test.ts`).
2. **Replaced by a test that runs it,** the old ones going only once the new one passes:
   - *Shutting down* (`boot.test.ts`), five tests: a server started in a process of its own is sent
     SIGTERM and SIGINT, closes its database and its live connections, and exits; one that will not
     close is ended by a second signal, and by the time limit.
   - The template editor's set-up (`editor-types.test.ts`), four tests: a browser test that opens a
     template with JSX in it, sees no false error and a completion of the site's own types, and
     inserts a part translated to TSX.
   - *Offers its forms for a site bundle alone* (`bundles-backoffice.test.ts`): the element itself, or a
     browser test of the Bundle Editor's Forms tab for each kind of bundle.
3. **Kept, though they read files:** what holds Crombolo to the vendored client, so that an upgrade that moves
   something fails; rules over the whole codebase (`backoffice-dialogs`, `keys-per-workspace`, `no-toml`, no
   Umbraco name on screen); the contrast checks; `docker.test.ts`; licences and packaging; and the source
   checks in `security.test.ts` and `extension-screens.test.ts`, which guard browser code against an attack.
4. **After 0.109.0,** so that the release is not tested against a suite that is changing.

## Acceptance criteria

- [x] The tests of decision 1 are gone, with any helper only they used, and no other test is.
- [x] Each replacement of decision 2 fails when its behaviour is broken by hand, shown for each in the
      Implementation, and the tests it replaces are gone.
- [x] A signal sent to a server started as `crombolo start` starts it is tested in docker, where it
      is not PID 1, and the story says what that leaves untested.
- [x] `docs/testing.md` says when a test may read source: for a rule over the codebase, for what the
      vendored client has to have, and for browser code that guards against an attack; and what to write
      otherwise.
- [x] The number of tests before and after is in the Implementation, with each file changed.
- [x] No operation is added, so there is no command.

## Implementation

**Removed and replaced.** Tests in each file, before and after:

| File | Before | After |
| --- | --- | --- |
| `start-site.test.ts` | 30 | 17 |
| `branding.test.ts` | 55 | 47 |
| `type-tree-model.test.ts` | 14 | 13 |
| `area-names.test.ts` | 23 | 22 |
| `bundles-backoffice.test.ts` | 14 | 12 |
| `tailwind-completion.test.ts` | 9 | 8 |
| `tsx-snippets.test.ts` | 8 | 6 |
| `boot.test.ts` | 20 | 15 |
| `editor-types.test.ts` | 31 | 27 |
| `shutting-down.test.ts` (new) | 0 | 6 |
| `browser/template-editor.browser.ts` (new) | 0 | 1 |
| Together | 204 | 174 |

These are the tests as written; a `test.each` counts as one.

**Shown to fail,** each behaviour broken by hand, run, and put back:

- *Shutting down* (`packages/cli/src/support/serve.ts`): no SIGTERM handler, all six fail; the server never closed, five; its
  connections left open, *one that will not close…*; a second signal ignored, *so does a second one…*; no time limit,
  *and the time limit…*; the handler registered late, all six.
- *The template editor* (`tsx-editors.js`), one test, which fails with any of these: the model not named `.tsx`, `jsx`
  not set, `.ts` imports refused, `strict` off, `razor` not read as a view, the site's types not given, monaco fetched at
  boot, and an insert not translated.
- *Forms in the Bundle Editor* (`bundle-editor-sections.js`): `bundle-editor.browser.ts` already opened the tab for an
  extension and for a site bundle, so it is the replacement and is unchanged. It fails with the forms offered to any bundle,
  and to none.

**Taken as defaults:**

- `editor-types.test.ts` had six tests of the set-up that read source, and the story names four. Those the browser test
  runs went: the TypeScript service on a `.tsx` file, the site's `tsconfig.json`, Razor read as a view, and monaco out of
  the boot. *Reaches the TypeScript service where this monaco actually keeps it* reads the vendored client, which decision 3
  keeps. *Says so in the console when it cannot configure the dialect* is not something the browser test shows, so it stays.
- *Changes no service definition* read `compose.yaml` and the script: it keeps the first.
- The sixth test of *Shutting down* starts a server and closes it, so it stays.

**Not tested:** a signal to PID 1. In docker the test runs `crombolo start` as a child process, where a signal nothing
handles would end it; as PID 1 the kernel drops it. A second signal sent to the supervisor ends the site by either of two
ways, the supervisor's kill or the server's own exit, and only the server's is told apart. Ctrl-C under `bun run site`, and
the container it removes, have no test now.
