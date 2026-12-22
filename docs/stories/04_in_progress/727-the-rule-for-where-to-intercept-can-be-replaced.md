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

- [x] `interceptIn` is taken on one operation, on `interceptable(action, { interceptIn })` and as
      a top-level `interceptIn` in the site's config. The nearest wins.
- [x] The default never intercepts on the live site. A developer's rule is asked everywhere.
- [x] An operation intercepted on the live site writes a warning to the log each time: the action
      and what it `does`, never what it `shows`. The visitor is answered as if it had been
      performed, and nothing is listed to them.
- [x] At a start, at each new generation of the views and in `crombolo components check`, the
      config's rule and each action's are asked what they would answer on the live site, and one
      that would intercept is a warning naming the action.
- [x] A rule given to a single operation is caught by the log's warning when it first intercepts.
- [x] A rule is handed `preview`, `workspace`, `workspaceKey` and `workflows`, per decision 1, and
      the check at a start asks it with none of the last three, as the live site would.
- [x] `crombolo status` names each action whose rule would intercept on the live site, with
      `-o json`. `/health` says nothing of it.
- [ ] Tests on SQLite and Postgres of each place a rule is given, of the order they win in, and of
      both warnings.
- [x] `docs/rendering.md`, `docs/writing-components.md`, `docs/operations.md` and the release notes.

## Implementation

**The config's key, 2026-12-22:** `actions` in `crombolo.config.ts` is where sites listed their
server actions before 1.0, and a site whose config has it is refused at start (story `646`). The
maintainer chose a top-level `interceptIn` in its place, since the rule covers operations, page
renders and jobs as well as actions.

- **The rule** (`packages/render/src/interceptable.ts`): `InterceptRule`,
  `InterceptRulePlace` (`preview`; `workspace`, `workspaceKey`, `workflows`, all absent in
  Main) and `defaultInterceptIn`. `interceptable(does, run, { interceptIn })` and
  `interceptable(action, { interceptIn })`; a wrapped action keeps its rule
  (`interceptRuleOf`) and runs with it in an `AsyncLocalStorage` of its own, so an operation it
  wraps with no rule takes it; wrapping a wrapped action again with a rule wraps the original.
  The nearest wins: the operation's, the action's, the scope's `siteRule` (the config's), the
  default. `askInterceptRule` asks one: a throw, a non-boolean or a promise intercepts and says
  what went wrong (`ruleFailed`). The workspace's key and workflows are read from the scope's
  `facts()` only when a rule is asked, once a scope. An action its rule intercepts runs in the
  scratch scope marked `ruled`, which `inScratch()` honours on the live site too; a process's
  call marked `true` only off it, as before.
- **The live site:** `recordIntercepted` and the operation never add to a live place's list,
  so no card, cookie or `intercepted` is answered; the scope's `record` is still told, and
  `interceptIn` (`packages/server/src/intercepted.ts`) logs it as a warning there.
- **The node** (`intercepted.ts`): `siteInterception(rule)` holds the config's rule and the
  facts, read by `readFacts` in `server.ts` once the workspaces are built: the workspace by key
  (`InterceptPlace.workspaceKey`, new, set by `requestPlace`, an action's post, a workspace's
  render) or, for a job, which stores only the name, by name; the workflows are the aliases in
  `workspacesApi.requests.coverage`. `interceptIn` takes it, from the routes' pipeline
  (`routes.ts`, `interception`), middleware and page renders (`server.ts`) and the job runner
  (`owner-jobs.ts`, from `core.ts`).
- **A workspace's own process** holds no config: `ChildInit.siteRule` says whether the site has a
  rule, and `askedInterceptionScope` asks the node for the config's answer, the facts and to log a
  failure over the `site()` call channel, on the path `crombolo:interception`
  (`processInterceptionScope`, `answerService` in `workspace-services.ts`, answered by
  `answerInterceptionAsk` in the request's own scope).
- **The checks:** `liveInterceptions(siteRule, actions)` asks the config's rule and each wrapped
  action's (its own, else the config's) with `LIVE_RULE_PLACE`. `actionGenerations` warns of each
  at every generation, the first at a start (`crombolo.render`); `checkComponents` answers
  `interceptOnLive`, which `crombolo components check` prints and returns; `siteStatus` loads the
  actions and adds `interceptOnLive: { config, actions }` and the warnings. `/health` unchanged.
- **Words a person sees** (logs and CLI):
  - `Intercepted "<does>" on the live site, from <from>: a rule for where to intercept answered true there` (warning, `crombolo.intercepted`)
  - `interceptIn <given to "<does>" | given to its action | in crombolo.config.ts> <threw: … | answered …, not true or false | is not a function | could not be told of the workspace: …>; intercepted in <place> to be safe, from <from>` (warning)
  - `interceptIn in crombolo.config.ts would intercept on the live site[ (it …)]: what it covers would not be performed there.`
  - `The action <id> would be intercepted on the live site by its interceptIn[ (it …)].`
  - `The action <id> would be intercepted on the live site by interceptIn in crombolo.config.ts.`
- **Deviations.** A job keeps the post's place, not an action's rule (a function cannot be
  stored): what it wraps is asked by its own rule, the config's or the default. An action its
  rule intercepts on the live site keeps its writes in the scratch store under Main's (`''`),
  with a visit cookie, as Main's preview does. A rule whose workspace's key or workflows cannot
  be read is not asked: it intercepts and is logged. So does one asked in a job whose workspace
  was renamed or closed after it was queued, as a job stores the name alone.
- **Tests.** `tests/interceptable-rules.test.ts` (unit): the default; the config's, an action's
  and an operation's rule and their order; what a rule is told in a workspace and in Main; facts
  read once and only when asked; a throwing, non-boolean and async rule, and one that cannot be told of its
  workspace; the live site's warning
  and empty list; a process's questions answered from the node's scope; `liveInterceptions`,
  each generation's warnings, `checkComponents`, and `siteStatus` naming each action whose rule
  would intercept (`interceptOnLive`). `tests/interceptable-action.test.ts`: its
  type check's `@ts-expect-error` moved to the argument now refused.
  `tests/interceptable-rules-posts.test.ts` (a real process): the config's rule letting a
  workspace named UAT perform, in Main's action and in its own process, and another workspace
  intercept; an action's own rule told the workspace's name, key and the covering workflow
  (`codeReview`, covering types and code), and on the live site none of the three; a config rule
  intercepting on the live site warned of at the real boot (the config's line and the action
  `notes.made`'s), answered as if performed and listing nothing, a warning each time, a whole
  action's write kept aside with no live page made, and `siteStatus`'s `interceptOnLive`.
