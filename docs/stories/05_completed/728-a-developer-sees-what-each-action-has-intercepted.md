# 728 — A developer sees what each action has intercepted

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 725, 726, 727

## Story

As a developer or a reviewer, I want to see which actions have what they do intercepted off the live
site and which run it, so that I know what a preview will really do before anyone posts to it.

## Context

Stage two of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. Intercepting is asked for action by action, so an action that wraps nothing
sends real email from a preview. This is where that shows.

What an action has intercepted is read from its code: whether it is wrapped in `interceptable`, and
each operation wrapped in it, found through the action's imports as "Actions it uses" finds them.

## Decisions

Taken 2026-12-22:

1. **The names:** the test helper is `intercept(action, form)`, and the command
   `crombolo components intercept <action> field=value`.
3. **A journey in a test** (2026-12-22): the helper returns the scratch store its run used and
   takes one, `intercept(action, form, { scratch })`, so a test can create a member in one call
   and update it in the next. The command takes `--scratch <file>`, written and read back, so a
   journey can be tried a step at a time.
2. **The words:** the column "Intercepted"; "Nothing" where an action wraps nothing; "Default" or
   "Its own" for its rule.

## Design

Approved 2026-12-22, with the column's heading shortened to "Intercepted": "Every action, with what
is intercepted", "An action module says what is intercepted" (the tree's mark included) and "On
the command line and in the log", on the board "Story 645: server actions in the back office"
(https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q).

## Acceptance criteria

- [x] Opening Actions lists every action with what uses it, what it has intercepted, and whether its
      rule is the default or its own.
- [x] An action module's panel says the same of each action it exports, and the tree marks a module
      that has something intercepted.
- [x] An operation whose description is not a plain string is shown as an operation, unnamed.
- [x] `crombolo components list --actions` prints the same columns, and takes `--json`.
- [x] `intercept(action, form)` runs an action as anywhere but the live site would, and returns
      its result, what was intercepted and its scratch store; given `{ scratch }` it runs against
      that store, and a test creates a member in one call and updates it in the next.
- [x] `crombolo components intercept <action> field=value` runs an action that way and prints
      what was intercepted, with `-o json`. Nothing is stored or sent. `--scratch <file>` reads
      the store from the file and writes it back after, so the next step sees what this one made.
- [x] Unit tests of what is read from an action's code, and a browser test of the list and a module
      (written, not run here: left to CI).
- [x] `docs/writing-components.md`, `docs/rendering.md`, `docs/testing.md` and the release notes.

## Implementation

Built on `story-728`, 2026-12-22. No migration.

- **Read from the code** (`packages/server/src/action-interceptions.ts`): `interceptionReader(files)`
  answers, for an exported action, `{ whole, operations: [{ does, path }], rule, rulePath }`. Each
  module is stripped of its types by Bun's transpiler and read as tokens, not matched as text. From
  the action it follows the names its function uses: the module's own functions, named, namespace
  and re-exported imports by relative path under `components/`. An operation inside another's `run`
  is not listed, as it is not reached off the live site. `actionModulesOf`
  (`action-modules.ts`) puts it on each action, for Main and a workspace alike, so
  `GET …/api/actions` carries it. `actionUseNamer` (`actions-api.ts`) names what uses an action,
  for the back office and the command line.
- **The rule** is "Its own" where the wrapped action, or an operation it reaches, gives
  `interceptIn`. The config's rule is the site's, so an action under it reads "Default".
- **The back office:** `actions-overview.js` lists actions, not modules; `action-module.js` says
  the same of each in its panel; `actions-tree.js` marks a module; the words are in
  `actions-model.js`. A module that exports no action is in the tree and not in the list.
- **Trying one** (`packages/server/src/intercept.ts`, `ServerHandle.intercept`): the action runs at
  Main's preview's place in a scope marked `always`, which asks no rule, inside `triedScope`, which
  sends every write through `site()` to the scratch store and lists only what is wrapped. The
  store is `HeldScratch` (`scratch-records.ts`), records in memory that the store's reads and
  writes use in place of the table. `siteToTry` opens the folder's site as a `web` node, or an
  empty one in memory where there is no SQLite file.
- **`intercept(action, form, { scratch, member })`** is exported from the new entry point
  `@crombolo/crombolo/testing`; **`crombolo components intercept`** takes `--scratch`, `--member`
  and `-o json`. For MCP clients it is not destructive, and over HTTP has no `--scratch`.
- **Taken by the build, beyond the decisions:**
  - `member`, and `--member`: a member changes only their own record, so the next call has to be
    signed in as the member the first one made.
  - A write the action does not wrap is kept in the store too and not listed: a preview would make
    it, and nothing may be stored here.
  - A rule is not asked, as one may let a preview perform.
  - The command refuses an action with nothing intercepted, which would run for real. A `fetch` or
    SQL beside a wrapped operation is still real, and the docs say so.
  - A change to the shop's cart, or to members another site holds, is refused: no store holds it.
  - `site().members.me()` in a wrapped action finds a member the scratch store holds.
- **Words a person sees.** Back office: "Action", "Used by", "Intercepted", "Rule", "Site and cart",
  "Nothing", "Default", "Its own", "An operation"; in a module's panel "Intercepted: …", "Rule: …";
  the mark's label "Intercepted off the live site". Command line: the headings in capitals,
  "Nothing intercepted is stored or sent.", "Refused 422 …", "<action> has nothing intercepted: it would run
  for real.", "There is no action …", "There is no member …", "<file> is not a scratch store.",
  "It changes the cart, which only the shop can do: try it in a preview.", "It changes a member,
  and this site's members are on another site: try it on a test site."
- **Tests.** `tests/action-interceptions.test.ts`: what is read, and the back office's words.
  `tests/intercept.test.ts`: a site's own `bun test` registering a member and changing them in the
  next call; the command, its file, its refusals; `components list --actions`; on a site with a
  database, nothing reaching it. `tests/browser/intercepted.browser.ts`: the list, a module's panel
  and the tree's mark. Postgres is left to CI.
