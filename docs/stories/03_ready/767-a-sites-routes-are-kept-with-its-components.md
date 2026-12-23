# 767 — A site's routes are kept with its components

**Epic:** O — Building a site · **Priority:** should · **Size:** L · **Release:** 0.110.0
**Depends on:** — · **Ships with:** 768–773, in one release

## Story

As a developer, I want my site's route handlers kept in `components/routes/` and shown in the back
office, so that I can see every address the site answers and change one without the server's files
or a restart.

## Context

From the proposal [`routes-in-components.md`](../../proposals/routes-in-components.md), accepted
2026-12-23. A route handler (story `211`) is listed in `crombolo.config.ts` and read once, as the
site starts. Server actions were the same until story `644` moved them into `components/actions/`.
This story does for routes what `644` did for actions; story `768` moves the routes sites have.

```ts
// components/routes/records.ts
import { route } from '@crombolo/crombolo/routes'

export const bySpecies = route('/api/records/:species', {
  GET: (_request, { params, site }) =>
    site().queries.observations.forSpecies(Number(params.species)),
})
```

The route table already takes routes added and removed while the site runs, for extensions (story
`346`), and actions already run through the routes' pipeline.

## Decisions

Taken 2026-12-23. Those asked on their own are marked.

1. **Routes are read from `components/routes/` and nowhere else** (asked). The config's `routes` goes
   (story `768`), and no line in the config turns the folder on. A site that wants no code changed
   in the back office sets `CROMBOLO_CODE=locked`, as for actions.
2. **Routes and Middleware are rows under Components,** beside Actions (asked). There is no screen
   in Settings. The Routes row lists every address the site answers: the site's own, each opening
   in the editor, and a bundle's or an extension's, read only and named by where it comes from.
3. **A protection turned off in the back office is allowed with the Code permission, asked first**
   (asked): `csrf: false`, `rateLimit: false`, `cors`, and `members` taken away from a route that had
   it. The question names what is turned off.
4. **Each named export is a route,** declared with `route()` as today, so a module may hold several.
   A default export is refused, as a form's is.
5. **A route module may import what an action module may:** the site's code under `components/`, and
   its packages.
6. **A clash is refused at the save,** naming both: a path of Crombolo's, or one another route has,
   a bundle's and an extension's counted. A path a published page has is asked about, naming the
   page; the route wins there, as today.
7. **`interceptable` round a whole route is not part of this.** Round an operation it works in a
   route already (story `725`).
8. **Where two routes match one address, the more exact path answers** (asked, 2026-12-23): fixed words
   before `:id`, and `:id` before `:rest*`. Where neither is more exact, as `/api/:type/new` and
   `/api/records/:id`, the save is refused, naming both. The config's list, whose first match answered,
   gave an order that separate files do not have. A number in each file, and refusing any overlap, were
   offered and not chosen.

## Design

The board "Routes and middleware in Components", approved 2026-12-23:
<https://claude.ai/artifact/MCZ5QhBNuEyzN37TaVMxvQ>. It covers stories `767` to `771`: the Routes list,
a route's file, the question at a save, the Middleware list with the order a request goes through, and
a workspace's changes with the question at a merge. Labels are the board's, word for word.

## Acceptance criteria

- [ ] Every named export of a module under `components/routes/` that `route()` made is a route of the
      site, answered at its path with its methods and options as one in the config was: the
      context, `Outcome`, CSRF, the rate limit, the time limit, `signal`, caching and CORS
      (`docs/rendering.md`, "Route handlers").
- [ ] Routes are read with each components snapshot. A save, from the back office or to the file,
      changes what the site answers on every node with no restart, and a request already being
      answered finishes on the code that took it.
- [ ] A snapshot's routes replace the last one's in one step, with no request between them unanswered. A
      caller's count towards a rate limit carries over a save.
- [ ] A snapshot whose routes fail a check is not taken, and the save is refused naming the route: a
      path of Crombolo's, two routes on one path, two that match one address with neither more exact, an
      export that is not a route, a default export.
- [ ] Of two routes that match an address the more exact answers, whatever their files are named.
- [ ] The "Routes and pages" status check, an extension's root page and the check as an extension is
      installed read the routes the site has now.
- [ ] An island refuses to import a module under `components/routes/`, as one under
      `components/actions/`, and `crombolo components check` says so.
- [ ] Components has a Routes row with its count. Its list shows each address with its methods, who
      may call it (anyone, any member, the groups named), what is turned off in words ("Takes posts
      from other sites", "No rate limit", "Answers other origins"), where it comes from, and the
      published page it hides, if any.
- [ ] One of the site's own is made, opened, saved, renamed and deleted there under an action's
      rules: the Code permission, never while code is locked, compiled first, audited. A bundle's
      and an extension's have no editor.
- [ ] A save that turns a protection off, or takes a path a published page has, asks first with
      `ask()`, saying which. Saved from the command line or to the file, it is listed the same and
      asks nothing.
- [ ] `crombolo components new routes/<name>` writes a module that passes the checks.
      `crombolo components list --routes` lists what the row does, and `-o json`.
      `crombolo components check` names every problem a save would be refused for. Each is in the
      CLI reference and run by a test, its refusals included.
- [ ] A route's old code stays in memory until the process exits, as an action's does; the snapshot
      check warns of a timer or a connection made at the top of a module, and a module may export
      `dispose()` (story `644`).
- [ ] The starter and the templates have no `routes` in their config, and their READMEs name the folder.
- [ ] `docs/rendering.md` ("Route handlers"), `docs/writing-components.md`, `docs/bundles.md` and the
      release notes.
- [ ] Tests on SQLite and Postgres.
