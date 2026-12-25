# 822 — A workspace process loads only what it draws with

**Epic:** M — Running at scale · **Priority:** could · **Size:** M · **Release:** 0.112.0
**Depends on:** 699

## Story

As whoever runs a site where several people work in workspaces, I want each open workspace to cost less memory, so that more
can be looked at on the same instance.

## Context

`workspace-render-child.ts` draws a workspace's pages in a process of its own. On a Mac, 2026-12-25, loading its code took 67
to 72 MB, of the 95 it holds in the 512 MB test: 1,131 modules, whose source is 8 MB on disk. With a package replaced by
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

- [ ] A workspace's process holds at least 25 MB less in the 512 MB test, or the story says why not.
- [ ] It loads neither sign-in, the migrations, `transfer` nor the Management API's routes, held by a test, or the story
      says which it still needs and why.
- [ ] Pages, forms, actions, routes, middleware and islands in a workspace work as they did.
- [ ] As many run at once as before; `docs/operations.md` has the new figure for one.
- [ ] No command: it adds no operation. Release notes.
