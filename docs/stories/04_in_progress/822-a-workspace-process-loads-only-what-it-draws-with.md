# 822 — A workspace process loads only what it draws with

**Epic:** M — Running at scale · **Priority:** could · **Size:** M · **Release:** 0.112.0
**Depends on:** 699

## Story

As whoever runs a site where several people work in workspaces, I want each open workspace to cost less memory, so that more
can be looked at on the same instance.

## Context

`workspace-render-child.ts` draws a workspace's pages in a process of its own. On a Mac, 2026-12-25, loading its code took 67
to 72 MB, of the 132 it holds in the 512 MB test, about 95 of them shared with no other process: 1,131 modules, whose source is 8 MB on disk. With a package replaced by
an empty one, five runs each:

| Left out | Memory |
| --- | --- |
| nothing | 67 to 72 MB |
| sign-in (`@crombolo/auth`, `jose` with it) | 52 MB |
| sign-in, `transfer` and the Management API | 54 MB |

What the migrations and their schema (177 modules) cost was not measured: the code does not load without them.

What brings each in first, by static import:

- **sign-in and the Management API:** `form-posts.ts`, `site-entries.ts`, `site-content.ts`;
- **`transfer` and the Management API's rules:** `adapters/documents.ts`, `adapters/workspace-dictionary.ts`,
  `scheduled-in-main.ts`, then `site-file-source.ts`, `workspace-schema.ts`;
- **the migrations:** `@crombolo/data`'s own `index.ts`;
- **the schema builders:** `site-forms.ts`.

Many files import each, so cutting the first path is not enough: 37 name `@crombolo/auth`.

## Decided

Maintainer, 2026-12-25: **the memory saved is left free.** As many run at once as now, one on 512 MB and two on 1 GB
(`workspaceProcessShare`, 192 MB each), and `CROMBOLO_WORKSPACE_PROCESSES` wins as it does. Not chosen: running more at once.

## Plan

1. Sign-in first, as it is the most. List what each import brings in, and which of it runs while a page, a form post, a route or middleware is answered.
2. Move what the process does use out of the files that bring in the rest.
3. Hold it with a test of what the process loads, as story `814` does for `crombolo restart`.

## Acceptance criteria

- [x] A workspace's process holds at least 25 MB less in the 512 MB test, or the story says why not.
- [x] It loads neither sign-in, the migrations, `transfer` nor the Management API's routes, held by a test, or the story
      says which it still needs and why.
- [x] Pages, forms, actions, routes, middleware and islands in a workspace work as they did.
- [x] As many run at once as before; `docs/operations.md` has the new figure for one.
- [x] No command: it adds no operation. Release notes.

## Implementation

On a Mac, 2026-12-25, each row with those before it. Memory is the peak of a fresh process that only loads the code, five
runs; modules is what it loaded.

| Step | Memory | Modules |
| --- | --- | --- |
| before | 64 to 70 MB | 1,131 |
| 1. sign-in, `transfer`, the Management API and `jose` gone | 43 to 47 MB | 824 |
| 2. the migrations, and what writes and syncs definitions, gone | 38 to 42 MB | 615 |
| 3. `@crombolo/crombolo` no longer brings the server | 39 to 41 MB | 624 |

**Step 3 is what a real page gains, and was not in this story's findings.** A component that takes any value from
`@crombolo/crombolo` (`usePage`, `Blocks`, `Form`, `defineForm`) loaded that package's `index.ts`, which imported the whole
server, so the first page drawn put back everything steps 1 and 2 took out. With the Harbourstone demo's footer loaded after
the process's own code:

| | Mac, peak | Linux container, resident |
| --- | --- | --- |
| before | 147 to 150 MB | 207 to 212 MB (108 to 111 before the footer) |
| after steps 1 and 2 | 150 to 152 MB | 171 to 196 MB (79) |
| after step 3 | 42 to 45 MB | 81 to 82 MB (76 to 78) |

What was done:

- **Small helpers moved to files of their own,** the old file giving the same names: `entry-answers.ts` (from
  `site-entries.ts`), `live-interceptions.ts` (`intercepted.ts`), `action-generations.ts` (`actions.ts`),
  `declared-routes.ts` (`routes.ts`), `version.ts` (`config.ts`), `host-config.ts` (`host-token.ts`), `remote-paths.ts`
  (`remote.ts`, `site-public.ts`), `definition-merge.ts` (`definition-tree.ts`), and the reading halves of
  `adapters/workspace-dictionary.ts` and `workspace-languages.ts`. `bun run release:version` now writes `version.ts`.
- **Three entry points of internal packages:** `@crombolo/data/store`, all of it but the migrations and the first
  administrator's seed; `@crombolo/schema/reading`, definitions and forms read and not written; `@crombolo/server/site`, what
  a site's config and components take. The first two are part of their package's `index.ts`, so each module is loaded once.
- **Four constants and helpers left migration files,** each of which brought in the whole chain: `tree-groups.ts`,
  `now-live.ts`, `event-names.ts`, and `STATE_AUDIT_LOG` in `audit.ts`.
- **`@crombolo/crombolo` imports the server when a site is started,** in `crombolo()` and `cromboloServer()`, and in the
  deprecated `createServer`, `checkBundleCode` and `installBundleCode`, which were asynchronous already. Its names are the
  same. In a workspace's process none of them is called.
- `tests/workspace-process-loads.test.ts` holds what the process loads, alone and with the entry points a component imports.
  Every component of the four sites in `sites/` that a workspace loads was also loaded after it once, by hand: nothing heavy.

What was left:

- **`migrations.ts`, one file,** which runs migrations and holds none: the settings in `key_value` are read through it.
- **The built-in types and data types** in `data/src/schema/`, which definitions are read against.
- **Kysely** (254 modules), which every query is written with.
- **The repositories the process does not use.** Naming only those it does saves 2 MB more, for a list to keep.

`workspaceProcessShare` is as it was.

**In the 512 MB test,** 2026-12-25, on one CPU of an Apple silicon machine (arm64), showing an extension's screen and a
workspace's page:

| | Workspace's process | Whole site, held | Whole site, peak |
| --- | --- | --- | --- |
| before, one run | 132 MB | 377 to 401 MB over the day's runs | 413 to 429 MB |
| after, three runs | 95, 95 and 84 MB | 342, 340 and 336 MB | 369, 367 and 388 MB |

The test's limit for what that step holds came down from 500 to 395 MB, by its own rule (the most measured, plus 15%).
