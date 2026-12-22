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

Taken 2026-12-22, each asked on its own:

1. **What the rule is told:** `preview`; `workspace`, its name; `workspaceKey`, its key, so a
   rule outlasts a rename; and `workflows`, the aliases of the workflows that cover it. In Main
   there is no workspace, no key and no workflows. Not who posted.
2. **No switch for the whole site.** Only what a developer wraps is intercepted; the config's
   rule changes where.
3. **Reported in `crombolo status` and the log.** Not in `/health`, and not in the back office.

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
- [ ] A rule is handed `preview`, `workspace`, `workspaceKey` and `workflows`, per decision 1, and
      the check at a start asks it with none of the last three, as the live site would.
- [ ] `crombolo status` names each action whose rule would intercept on the live site, with
      `-o json`. `/health` says nothing of it.
- [ ] Tests on SQLite and Postgres of each place a rule is given, of the order they win in, and of
      both warnings.
- [ ] `docs/rendering.md`, `docs/writing-components.md`, `docs/operations.md` and the release notes.
