# 822 — A workspace process loads only what it draws with

**Epic:** M — Running at scale · **Priority:** could · **Size:** M · **Release:** 0.112.0
**Depends on:** 821

## Story

As whoever runs a site where several people work in workspaces, I want each open workspace to cost less memory, so that more
can be looked at on the same instance.

## Context

`workspace-render-child.ts` draws a workspace's pages in a process of its own. Loading its code takes about 70 MB (Mac,
2026-12-25), of the 95 it holds in the 512 MB test. Among its 1,131 modules are the whole of the data layer with its
migrations, the site-file reader (`transfer`), the Management API and sign-in, which drawing a page should not need.
`workspace-views.ts`, `site-forms.ts` and `form-posts.ts` each bring in most of it.

How many run at once is worked out from the memory limit at 192 MB each (story `699`), so a lighter one allows more.

After `821`, as building the packages changes what each module costs.

## Plan

1. List what each import brings in, and which of it runs while a page, a form post, a route or middleware is answered.
2. Move what the process does use out of the files that bring in the rest.
3. Hold it with a test of what the process loads, as story `814` does for `crombolo restart`.

## Acceptance criteria

- [ ] A workspace's process holds at least 25 MB less in the 512 MB test, or the story says why not.
- [ ] It loads neither the migrations, `transfer` nor the Management API, held by a test.
- [ ] Pages, forms, actions, routes, middleware and islands in a workspace work as they did.
- [ ] The number run at once is worked out from the new figure; `docs/operations.md` says it.
- [ ] No command: it adds no operation. Release notes.
