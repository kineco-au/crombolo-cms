## The model

Crombolo in six sentences. Every story rests on them:

1. **Main is the live site. The only way to change it is to publish a workspace.**
2. **A workspace is the site with a set of edits on top:** to pages, media, types, templates or code. Only those edits are held back.
3. **Publishing applies all of a workspace's edits together, or none of them.**
4. **If Main has changed the same thing since, you resolve that first.**
5. **Once published, it's a change.** It's listed, and can be reverted as a whole.
6. **Settings, such as users, languages and hostnames, are set directly and apply at once.** They're in no workspace and no change, and they stay on this site.

- A story's doc says which sentence it rests on, or names the exception it adds, in a line. An exception that can't be said in a line is a fault in the design: raise it before building
- From 0.119.0 "a change" means only what was published. Before publishing it is a workspace, whatever made it (`docs/proposals/a-model-in-six-sentences.md`)

## Definition of Done

- Run formatting checks and unit tests - all warnings and errors must be fixed
- For new features there must be covering unit tests
- After a change to a command, a setting, a guide, a template or the supported API, run `bun run generate` and commit what it changes
- Changes to the repo structure, architecture, or core tool chain should be documented in `docs/development.md`; the README stays an introduction and getting started
- Story docs and the index table in `docs/stories/README.md` updated with the implementation details and the latest state - completed stories moved to `05_completed`, unblocked stories moved to `03_ready`
- A completed story's row moves from `docs/stories/README.md` to `docs/stories/completed.md`, under the same epic, with its state `done`

## Workflow

- Prompt for a decision for all important architectural decisions before starting work
- Push back on any requests which don't make sense or where there's a simpler alternative
- Move a story doc to `docs/stories/04_in_progress` before starting work on it
- Move a story doc to `docs/stories/05_completed` once tested and all acceptance criteria are met
- Each time a story is closed, check every `**Depends on:**` in `docs/stories/02_backlog` and move each story whose dependencies are now all in `05_completed` to `03_ready`, updating its row in `docs/stories/README.md`
- Planned work is a story, not a section of an info doc: the docs at the root of `docs/` describe what exists and why, and point at a story by number for what is still to come
- An idea not yet decided on is a proposal, not a story: one file in `docs/proposals`, listed in its README with its status. Write stories from it only once it is accepted
- Any work requiring significant new interface elements should be drawn up on a design board and the design approved as part of planning

## Code shape

- Read, decide, write: a function that reads, decides and writes keeps the order, the transaction and every
  read and write, and what it decides is a function of what was read, exported from its own file and tried
  with a table of cases and no site (`docs/proposals/decisions-apart-from-reads-and-writes.md`)
- A story that opens a long function leaves its decisions apart in that way, and new code is written so
- A function of 150 lines or more of its own is listed with its length, and may not grow or arrive unlisted
  (story 1186, `tests/long-functions.test.ts` once it is built)

## Boundaries

- Do not store lengthy commentary in code files, prefer storing implementation details in md files in the docs directory
- You must not read or write from/to any crombolo source code repositories except those which are also open source

## Testing

- Run the bun wrapper scripts don't invoke the test frameworks directly
- Local tests should be run through the docker containers not on the local system
- Run tests in the background and report when complete
- `bun run docker:test:affected` picks and runs the tests a change is likeliest to break (`--list` to see them);
  it misses some, so add those you know of (`docs/testing.md`)
- Only run the database dialect tests when the changes impact the data layer
- Don't run the browser playwright tests unless either asked to or explicitly needed to verify changes which can't be verified by the other tests

## Versioning

- A migration's `release` must be a version of this CMS that exists: the release
  it actually ships in, never a number chosen ahead of time. `bun run release:version`
  sets the package version; a migration added before the next release names that
  next version, and nothing later
- `tests/migrations.test.ts` enforces this against the `VERSION` constant, so a
  migration claiming an unreleased version fails the suite rather than landing in
  someone's `migration_history` as a release that was never cut
- These two numbers drifted badly before 0.3.0 — the migrations ran to 0.9.0 while
  the packages sat at 0.2.0 — which is why they are now checked rather than trusted
- `@crombolo/backoffice-dist` moves with the rest. It once tracked the Umbraco
  release it vendors instead, and npm kept the 14 October build while every
  later patch to the vendored client went unpublished; `dist/VERSION` records
  the Umbraco release now

## Release notes

- Every release updates `docs/release-notes.md` before it is tagged: the
  `## Unreleased` section becomes `## v<version> — <date>` with a fresh empty
  `## Unreleased` above it
- Each user-facing change gets a bullet with its story number, every migration
  is listed, and the upgrade notes say what an operator must do
- Keep `## Unreleased` current as work lands, so a release only renames it

## Git

- Pushing a `v*` tag publishes to npm (`.github/workflows/release.yml`), so treat
  a tag push as a release, not a bookmark
- If the code hasn't changed since the last full test run, use --no-verify when pushing changes to skip the pre-push hooks.

## Releasing

- CI runs the unit suite on SQLite and Postgres, and the integration files where the
  database matters on both, on every push to `main` (story 085); the browser suite only
  when the last commit's message says `--browser-tests` or `--release`, and the load
  tests and benchmarks only when it says `--release`. The pairs of operations run on SQLite
  every time, on Postgres for a release (story 938)
- The random sequences of operations and the random stops are not in CI and stop no release:
  `sequences.yml` runs them each night `main` has changed, and keeps an issue of the seeds
  that failed (story 1033, `docs/testing.md`, "Each night"). Look at it before a release
- A test that runs on one database only is listed in `docs/testing.md`, "One database
  only", with why: `tests/dialect-skips.test.ts` enforces it
- A release is cut in two pushes: first `main` alone, with `--release` in the last
  commit's message, which runs the browser suite and the load tests in CI; the tag only
  once that CI run has passed
- The tag's Release workflow runs no tests: it checks the tagged commit's CI run passed
  with the browser suite, the load tests and the `beside` jobs (`release:verify-ci`), then
  publishes. A tag
  on any other commit is refused before anything is published
- `--skip-load-tests` beside `--release` skips the load tests and benchmarks, and lets the
  tag publish without them, only when the maintainer asks for a release without them
- `--skip-browser-tests` beside `--release` does the same for the browser suite, only when
  the maintainer asks for a release without it
- The `beside` jobs try a release commit beside the releases before it, still running
  (story 601, `docs/packaging-and-upgrades.md`); nothing skips them. Head the release notes
  with the version before `release:version`, which writes the line they check
- Locally before pushing `main`, run `check` and the SQLite suite, and the browser tests a
  change touches

## Rules

- You must not bring in any dotnet dependencies
- Don't leak implementation details or tech jargon into the user interface - keep the UI user focused.
- Never use the browser's own `confirm`, `alert` or `prompt` in the back office: ask with
  `ask()` (`packages/backoffice-host/plugin/ask.js`, the back office's own confirmation)
  and say things in the screen itself. A native `<dialog>` the plugin opens outside a
  component's shadow root carries the `crombolo-dialog` class and calls
  `useDialogStyles()` (`dialog-styles.js`), so it looks like the rest of the back office.
  `tests/backoffice-dialogs.test.ts` enforces both
- The same holds for extensions: `extensionDialogProblems` (`native-dialogs.ts` in
  `@crombolo/backoffice-host`) refuses back-office code using any of them in
  `crombolo extension check` and at every install, from the command line or the Marketplace
