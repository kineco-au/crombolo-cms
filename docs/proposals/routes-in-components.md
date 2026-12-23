# Route handlers and middleware: listed in the back office, then kept with the site's components

**Status:** accepted, stories `767`–`773`, for 0.110.0 · **Date:** 2026-12-23

**As accepted,** 2026-12-23, it differs from what follows, which is kept as it was argued. Everything
ships in one release, so nothing here is built in stages or kept for a transition:

- **Routes are read from `components/routes/` alone.** The config's `routes` is moved by
  `crombolo upgrade check --fix` and then refused (story `768`), so there is no `componentRoutes()`.
- **Routes and Middleware are rows under Components.** There is no read-only list first, and no screen
  in Settings.
- **A protection is turned off with the Code permission, asked first.**
- **A route taken away is listed with where it is named, and can be forced.**
- **Middleware's order is a number in each file,** and middleware has no rule of its own for who may
  change it: it follows the site's rule for other code.
- **`componentMiddleware()` and `after()`** are as written below.

The decisions are in the stories.

Show every address a site answers in the back office, and then keep a site's own route handlers
in `components/routes/`, loaded as its actions are, so that one can be changed in the back office,
tried in a workspace and merged with approval, with no restart. Middleware can follow the same way: one
entry in the config, placed by the developer, runs what is kept as files. And a way to run a few lines
once the answer has been sent, `after()`.

## The problem

A route handler (story `211`) is the site's own endpoint: any path, any method, answered ahead of
the site's pages. It is listed in `crombolo.config.ts` (`routes: [route('/api/…', { GET, POST })]`)
and read once, when the site starts ([`rendering.md`](../rendering.md#route-handlers)).

A server action was the same until stories `644`–`646` moved it into `components/actions/`
([`actions-in-components.md`](actions-in-components.md)). Since then the two have drifted apart:

| | A server action | A route handler |
|---|---|---|
| Where it lives | `components/actions/` | `crombolo.config.ts` |
| When it is read | with each components snapshot | once, as the site starts |
| In the back office | Components → Actions | not shown |
| In a workspace | its own copy, tried on its site, merged by line | carried to the merge by an administrator, never tried there |
| Its address | fixed by its name, posts only | any path, any method |

Three things follow.

1. **Nobody in the back office can see what the site answers.** A site's routes, its bundles' and
   its extensions' are each declared somewhere else. Which addresses take a post from anyone, and
   which have their forgery check turned off, is known only to whoever reads the files.
2. **A route cannot be tried before it is live.** A workspace carries a change to the config file
   to its merge ([`workspaces.md`](../workspaces.md)), but its site goes on answering Main's
   routes. A page or an island changed to call a new endpoint cannot be tried with it.
3. **A change needs the server's files and a restart.** Someone who works on the site only through
   the back office and the command line against a remote cannot change one at all.

How much this matters is not proven. None of the six sites in `sites/` declares a route: they use
actions, the Delivery API and, for the apps, posts to forms. A route is needed for what those do
not cover: a `GET` endpoint of the site's own, a webhook receiver, a caller that is not a browser.

## Why routes are still in the config

Each reason has to be answered, as the actions' were.

1. **A route claims an address.** An action is reached at `/crombolo/actions/{id}` and nowhere
   else. A route takes any path, wins over a published page there, and may not use a path of
   Crombolo's or one another route has. The start refuses a site whose routes clash, by name. Read
   with each snapshot, the same check has to refuse the snapshot instead.
2. **A route sets its own protections.** `csrf: false`, `rateLimit: false`, `cors` and `members`
   are options of the route. An action has none of them: its post goes through the same checks every time. Whoever may
   change a route may turn its protections off.
3. **Others call it.** A payment service or an app is given a route's address and keeps it. Nothing
   in the site says who calls a route, so a renamed or removed one fails somewhere nobody is
   looking.
4. **It may need code that is not a component.** A handler often calls a service's own package, or
   the site's code under `src/`. Components are snapshotted alone; what they may import from
   outside is the same question the actions left open
   ([`actions-in-components.md`](actions-in-components.md), decision 4).

## The proposal

In three stages. Each is worth having without the next.

### Stage one: the list

**Components → Routes** lists every address the site answers that is not a page or Crombolo's own:

- **Each row:** the path, its methods, who may call it (anyone, any member, the groups named), and
  where it comes from: the site's files, a bundle by name, an extension by name.
- **What is turned off is said,** in words, on the row: "Takes posts from other sites" for
  `csrf: false`, "No rate limit", "Answers other origins" for `cors`.
- **A route that hides a published page** names the page, as the "Routes and pages" status check
  does today.
- **Read only.** A route from the site's files says so, and has no editor.
- **The order a request goes through** is shown whole, Crombolo's own steps in their place and marked
  as fixed: `request` middleware, public files, routes, redirects, the page found, `route`
  middleware, public access, `page` middleware, the page.
- **`crombolo components list --routes`** prints the same, and `--json`.

Nothing about how a route is loaded changes.

### Stage two: routes as components

- **A route module lives in `components/routes/`.** Each named export is a route, declared with
  `route()` as today, so moving one from the config is a cut and a paste:

  ```ts
  // components/routes/records.ts
  import { route } from '@crombolo/crombolo/routes'

  export const bySpecies = route('/api/records/:species', {
    GET: (_request, { params, site }) =>
      site().queries.observations.forSpecies(Number(params.species)),
  })
  ```

- **Loaded with each snapshot,** as actions are. The route table already takes routes added and
  removed while the site runs, for extensions (story `346`); a snapshot's routes replace the last
  one's in one step. A request already being answered finishes on the code that took it.
- **Checked when the snapshot is taken,** not at the start: a path of Crombolo's, two routes on one
  path (the config's, a bundle's and an extension's counted), an export that is not a route. A
  snapshot that fails is not swapped in, and the save is refused naming the route, as for a
  template that does not compile.
- **In the back office** a route from `components/routes/` opens in the code editor, with the Code
  permission, and not at all under `CROMBOLO_CODE=locked`. A save that turns a protection off, or
  that takes a path a published page has, asks first, saying which.
- **Commands:** `crombolo components new routes/<name>`, and the components commands that read,
  write, rename and delete a file, as for an action.
- **One line in the config turns it on:** `routes: [componentRoutes()]`, beside whatever else is
  listed there. A site without it has no address but those its files give it, whoever holds the Code
  permission. See [One entry that runs the rest](#one-entry-that-runs-the-rest).
- **The config's own routes stay** (open decision 2), for a handler that needs code outside
  `components/`. They are listed as "from the site's files", and win over a component's on one path.
- **Islands refuse to import** anything under `components/routes/`, as they refuse actions.

### Stage three: in a workspace

- **A workspace holds its own copy** of a route module it changed, as of an action (story `722`).
- **Its site answers from its own routes,** and never falls back to Main's for a path it removed.
  The entry in the config already asks, for each request, whose routes to use: Main's, or those of the
  workspace the request's site is.
- **What it writes there** follows an action's: a page written through `site().content` is one of
  the workspace's changes, where today a route on a workspace's host writes to Main
  ([`workspaces.md`](../workspaces.md)). The rest is real unless wrapped in `interceptable`
  ([`actions.md`](../actions.md#performed-only-on-the-live-site)), which already knows a route's
  place.
- **The merge view lists routes first,** with actions, and in words: an address added, one
  removed ("Nothing will answer `/api/hooks/stripe`"), one whose callers changed, one with a
  protection turned off.
- **A workflow covering *Types and code* covers them,** and merging one needs the Code permission.
- **A merge is refused,** with nothing written, where Main's routes would not load after it or
  would clash with a bundle's or an extension's.

### One entry that runs the rest

Raised by the maintainer 2026-12-23: a middleware whose job is to run other middleware, those kept
as files or made in the back office.

```ts
// crombolo.config.ts
import { componentMiddleware } from '@crombolo/crombolo/middleware'

export default defineConfig({
  middleware: {
    request: [securityHeaders(), componentMiddleware(), regionRedirect()],
  },
})
```

```ts
// components/middleware/oldShop.ts
import { defineMiddleware } from '@crombolo/crombolo/middleware'

export const oldShop = defineMiddleware(
  { name: 'Old shop', stage: 'request', matcher: '/shop/:path*' },
  (_request, _next, { url }) =>
    Response.redirect(new URL(url.pathname.replace('/shop', '/store'), url), 308),
)
```

`componentMiddleware()` stands for every middleware in `components/middleware/` of the stage it is
listed in. For each request it takes those of the current snapshot, or of the workspace whose site was
asked, and runs the ones that match, nested as if each had been listed there itself.

What it settles:

- **It keeps today's rule,** that nothing joins the chain without a line in the config. The line is
  written once, by a developer. A site that has not written it runs nothing from the back office.
- **The developer decides how far it reaches, by where it goes.** What is listed before it is
  outside it: `securityHeaders()` above sees and changes every answer, and nothing in a file can take
  it away. What is listed after it runs only for what the files let through.
- **No restart.** The entry is read at the start and what it runs at each request, so a save, a merge
  or a new snapshot changes it at once.
- **A workspace tries its own,** as it would its routes, with no table or chain of its own to build
  ahead.
- **Routes work the same way:** `componentRoutes()` in `routes`. One mechanism does for both.

How it runs them:

- **As the runner's own entry, not as a function that calls others.** The runner puts the files'
  middleware in its place. Each then has its own matcher and its own name in the log, and all share the
  chain's one time limit, where a function that ran them itself would be one name with one clock.
- **Order** is said in the file, `order: 10`, then by name, and the back office lists them in the
  order they run (open decision 9).
- **Checked when the snapshot is taken:** a stage or a matcher that is not one, two of one name. A
  snapshot that fails is not swapped in.

**Middleware is the riskier of the two.** A bad route breaks one address. A bad `request` middleware
can break every page, or lead every visitor somewhere else, and no check at a save would find it:

- **The back office is always reachable.** Middleware never runs for it, or for the APIs, so what broke
  the site can be put right there.
- **Each can be turned off** in the back office and with `crombolo components middleware disable <name>`, and
  all of them with `CROMBOLO_COMPONENT_MIDDLEWARE=off` for whoever has the server.
- **One that throws answers the error page,** as the config's does. Passing over it would be kinder to
  visitors, but one that guards a page would then let everybody in.
- **A save to Main asks first** where it has no matcher, or one that matches every page, and offers a
  workspace to try it in. Whether Main takes one directly at all is open decision 10.

### After the answer is sent

Asked for by the maintainer 2026-12-23. Code after `await next()` runs once a page is drawn, but the visitor
waits for it, and it spends the chain's time. A background job keeps nobody waiting, but needs a
module, an entry in the config and a payload that can be stored. There is nothing between them for a few
lines that should run just after the answer has gone. Next.js has `after()` for this.

```ts
import { after } from '@crombolo/crombolo/server'
import type { Middleware } from '@crombolo/crombolo/middleware'

export const countViews: Middleware = async (_request, next, { page }) => {
  const answer = await next()
  if (page && answer.status === 200) after(() => views.add(page.key))
  return answer
}
```

- **Where it can be called:** middleware, a route handler or an action, wherever there is a request.
  Anywhere else it throws, saying so. Not in a page's template: a visitor whose browser or CDN has the
  page kept draws nothing, so what a template asked for would run for some visitors and not others.
- **When it runs:** once the answer's body has been sent, failed or been cancelled, in the order asked
  for. It runs whatever the answer was: code that should run only for a success looks at the answer
  first, as above.
- **What it has:** `site()` as the request had it, with the same visitor and the same workspace or preview,
  so what is wrapped in `interceptable` is intercepted there too, and logged. The answer has gone, so it can set no
  cookie and no header, and nothing it intercepts can be listed on the page.
- **It is not a job.** It runs once, on the server that answered, and is never tried again. One that throws is
  logged with the request's reference. One still running when the server stops is given the time a
  request is, and then lost. Anything that must happen, an e-mail or an order, is a job.
- **Limits:** a time limit of its own, ten seconds as a route has, and a limit on how many may be waiting at
  once, past which the oldest are dropped and the log says how many. Without one, a slow service
  would fill the server's memory on a busy site.

It depends on none of the stages above, and could be built first or alone.

## Alternatives considered

- **Stage one alone.** Answers problem 1, at a fraction of the work and with no new risk. It is
  the recommendation until a site needs more.
- **Tell developers to use an action.** Already true for a form or an island. It does not cover a
  `GET`, a webhook receiver or a caller that is not a browser, and an action cannot have its
  forgery check turned off for a service that cannot send the token.
- **Routes by file path,** as Next.js has: `components/routes/api/records/[species].ts`. The path
  is seen in the tree, and two files cannot take one path. But a route's path would then follow a
  rename in the tree, patterns such as `:path*` need a syntax of their own, and
  `fromRouteModule` already takes a Next.js module for whoever has one. Declined for `route()`,
  which is today's contract.
- **Reload the config's routes without a restart.** Keeps one place. But the config is one module
  with everything else the site starts from, a workspace could still not try a route, and nothing
  would show in the back office.
- **Move everything in the config that is code:** jobs, schedules, content events and named queries
  as well. One model for all server code, and the gap that
  [`actions-in-workspaces.md`](actions-in-workspaces.md) lists as not covered ("Code that is not
  an action"). Much larger. Left for a proposal of its own once routes and middleware have shown
  whether the pattern holds.
- **List page routing as an entry too,** last in the chain: `request: [securityHeaders(), pages()]`. The
  order would then be read from one place. But it could only ever go last, as nothing after it would run;
  leaving it out would take every page down; and public access and the redirect tables are part of it,
  which no config should be able to leave out by accident. A middleware does what an entry would allow
  already: acts before or after the pages round `next()`, answers a 404 from somewhere else, or keeps an
  address from reaching them. The list in the back office shows the fixed steps in their place instead.
- **Run whatever is in `components/middleware/` with no entry in the config.** Less to set up, but a
  site would gain the ability by upgrading, and nothing would say where the files' middleware goes among the
  config's.

- **Have `after()` queue a job.** It would survive a restart and be tried again. But a job is stored, and a
  function cannot be: it would need a name and a payload, which is what `site().jobs.enqueue` is.

## Pros and cons

For:

- Every address the site answers, and each one's protections, can be read in one place.
- A route and the page or island that calls it are changed, tried and merged as one.
- A route's change is reviewed: it is under the same approval as an action's.
- No restart and no access to the server's files, for a site worked on through the back office.
- Routes travel with the site's components wherever those go.
- Server code works one way, where today an action and a route differ for history's sake.

Against:

- **A bad save reaches further than an action's.** It can hide a page or open an address with no
  forgery check. The checks and the question asked at a save narrow that; they do not close it.
- **Little evidence of need.** No site in this repository declares a route. Stages two and three
  may be built for nobody.
- **Two places to declare a route** while the config's stay, and a move for every site that has
  them if they do not.
- **Someone with the Code permission gains a new kind of endpoint.** They can already run any
  server code in an action or a template, so the power is not new; an address of their choosing
  with its checks off is.
- **Callers are not known.** A merge can say an address is going. It cannot say who still calls it.
- **Old code stays in memory** until the process exits, as for actions
  ([`actions-in-workers.md`](actions-in-workers.md), stories `647`–`649`).
- **Middleware from the back office can take the whole site down,** and what limits that is being able
  to turn it off, not being unable to do it.
- **It invites the same question** of jobs and events, without answering it.

## Recommendation

Build stage one, with middleware in the list: each one's name, stage, matcher and place in the order.
It is small, changes nothing about how a site runs, and is useful to an administrator whatever is
decided next.

Hold stages two and three until a site needs to change a route without a deploy, or to try one in
a workspace. When that comes, build them together: a route that can be saved in the back office
but not tried in a workspace has the risk of the first without the safety of the second.

Use one entry in the config for both, `componentRoutes()` and `componentMiddleware()`. It makes the later
stages something a site opts into, and replaces the separate route tables stage three would have
needed. Build routes first and middleware on the same mechanism after, as it is the one that can break
every page.

## Open decisions

1. **Where the list goes:** a Routes row under Components, beside Actions, or a screen in
   Settings, since in stage one nothing in it can be changed?
2. **The config's `routes` after stage two:** kept beside `components/routes/`, or moved by
   `crombolo upgrade check --fix` and then refused, as `actions/` was (story `646`)? Kept is the
   proposal, as a handler may need code that components cannot import.
3. **What a route module may import.** Only what a component may, or the site's own code and
   packages too? The answer decides whether decision 2 can ever be "moved".
4. **Turning a protection off in the back office:** allowed with the Code permission after a
   question, allowed only for an administrator, or never, so that `csrf: false` comes only from
   the site's files?
5. **A route removed in a merge:** refused while a page, a template or an island of the site still
   names its path, or only listed?
6. **One export a route, or one module a route?** Several in a module keeps related endpoints
   together; one each makes the tree the list.
7. **`interceptable` round a whole route,** as round a whole action (story `726`): part of stage
   three, or left as wrapping each operation?
8. **Jobs and content events next?** They have no address and nobody outside calls them, so they
   are closer to actions than routes are. Whether they come before routes' stages two and three.
9. **The order of the files' middleware:** a number in each file, a list in one file
   (`components/middleware/order.ts`), or dragged into order in the back office and kept in the
   site's settings? A number is the proposal, as it is merged with the file it is about.
10. **Middleware changed in Main directly:** allowed with the Code permission after a question, or only
    ever by merging a workspace that tried it?
11. **`after()` and the work it loses:** whether losing it when a server stops is said only in the docs, or
    also counted in the site's status, so that a site relying on it for something that matters finds out.
12. **An answer already cached:** whether a change to middleware clears the pages the site keeps, and
    what an operator with a CDN is told. A 308 stays in a visitor's browser whatever is done.

## Outline of the work

1. **The list** (stage one): one reading of the site's, bundles' and extensions' routes for the
   back office and the command line; the Routes row, its words for what is turned off, the page a
   route hides; `components list --routes`; `docs/rendering.md`.
2. **Loaded per snapshot:** `componentRoutes()`, `components/routes/` read with the snapshot and
   replaced in one step, the checks at snapshot time, the islands' refusal, a snapshot's routes beside the
   config's.
3. **In the back office and the command line:** the editor, the questions at a save,
   `components new routes/<name>`, the other components commands taught the folder.
4. **In a workspace:** the copy, the workspace's routes on its site, page writes as the
   workspace's, the merge view's words, the workflow's cover, the refusals at a merge.
5. **Middleware on the same entry:** `defineMiddleware`, `componentMiddleware()` in the runner
   (`packages/server/src/middleware.ts`), the order, turning one or all off, in the back office, the command line
   and a workspace.
6. **`after()`,** apart from the rest: what holds it for a request, running it once the answer is sent,
   its limits, a server's stop, the place it takes; `docs/rendering.md`, `docs/actions.md`.
7. **Followed end to end:** a route added in a workspace, called by an island there, sent for
   approval and merged, as an integration test; the walkthrough; `docs/workspaces.md`,
   `docs/actions.md`, `docs/writing-components.md`.
