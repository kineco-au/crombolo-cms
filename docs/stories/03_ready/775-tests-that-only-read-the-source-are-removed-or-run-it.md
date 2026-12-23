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

- [ ] The tests of decision 1 are gone, with any helper only they used, and no other test is.
- [ ] Each replacement of decision 2 fails when its behaviour is broken by hand, shown for each in the
      Implementation, and the tests it replaces are gone.
- [ ] A signal sent to a server started as `crombolo start` starts it is tested in docker, where it
      is not PID 1, and the story says what that leaves untested.
- [ ] `docs/testing.md` says when a test may read source: for a rule over the codebase, for what the
      vendored client has to have, and for browser code that guards against an attack; and what to write
      otherwise.
- [ ] The number of tests before and after is in the Implementation, with each file changed.
- [ ] No operation is added, so there is no command.
