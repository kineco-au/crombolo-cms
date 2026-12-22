# 727 — The rule for where to intercept can be replaced

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 725, 726

## Story

As a developer, I want to give my own rule for where an operation is intercepted, so that a
workspace we use for acceptance testing can send for real.

## Context

Stage two of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. The default rule is one function:

```ts
const interceptIn = ({ preview, workspace }: Place) => preview || workspace !== undefined
```

A developer's own rule is asked on the live site too, where the default always answers no. That is
also the easy mistake: `workspace !== 'UAT'` is true where there is no workspace, and would stop the
live site's email.

## Decisions

Decided (maintainer, 2026-12-22): the default never intercepts on the live site and a developer's
own rule may; an operation intercepted on the live site is a warning in the log; a rule that would
intercept there is warned of at a start.

Open, to be asked before building:

1. **What the rule is told** (the proposal's open decision 10): `preview` and the workspace's name
   (proposed); or more, such as the workflow that covers the workspace or who posted.
2. **A setting for the whole site** (open decision 5): none beyond the config's rule (proposed); or
   one that intercepts every action's `site` and `cart` writes off the live site, wrapped or not.
3. **`/health` and `crombolo status`** say that a rule intercepts on the live site (proposed); or
   the log alone.

## Acceptance criteria

- [ ] `interceptIn` is taken on one operation, on `interceptable(action, { interceptIn })` and as
      `actions: { interceptIn }` in the site's config. The nearest wins.
- [ ] The default never intercepts on the live site. A developer's rule is asked everywhere.
- [ ] An operation intercepted on the live site writes a warning to the log each time: the action
      and what it `does`, never what it `shows`. The visitor is answered as if it had been
      performed, and nothing is listed to them.
- [ ] At a start, at each new generation of the views and in `crombolo components check`, the
      config's rule and each action's are asked what they would answer on the live site, and one
      that would intercept is a warning naming the action.
- [ ] A rule given to a single operation is caught by the log's warning when it first intercepts.
- [ ] Per decisions 1 to 3.
- [ ] Tests on SQLite and Postgres of each place a rule is given, of the order they win in, and of
      both warnings.
- [ ] `docs/rendering.md`, `docs/writing-components.md`, `docs/operations.md` and the release notes.
