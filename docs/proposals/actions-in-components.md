# Server actions: kept with the site's components, and in the back office

**Status:** accepted, stories `644`–`646` · **Date:** 2026-12-18

Keep a site's server actions in `components/`, beside the templates that use them, loaded with each
views snapshot rather than once at boot from the config, so that they show in the back office, can be
changed there like any other component, and always travel in the site's bundle.

## The problem

A server action (story `219`) is a function a form or an island posts to. Today it lives in `actions/`,
is listed module by module in `crombolo.config.ts` (`actions: { profile }`), and is imported by views as
`#actions/profile.ts`, through a subpath import in the site's `package.json`.

That makes actions invisible to everyone who works in the back office. Templates, shared components,
stylesheets and scripts are listed there under Components, and changed there; actions are not listed
at all. Someone looking at a template sees `<form action={profile.save}>` and has nowhere to find what
`save` does.

It also breaks sites in transit. A bundle always carries `components/`, but other code only from the
globs in `crombolo.code` (story `192`), and `actions/` is in neither unless the site lists it. A site
whose views use an action builds a bundle without its actions, and every page that uses one fails once
the bundle is installed (story `227`).

## Why actions were put outside `components/`

Story `219` chose `actions/` for three reasons, and a proposal to move them has to answer each:

1. **Pages render from a copy of `components/`.** The views cache holds a snapshot of `components/`, and
   a new snapshot replaces it whenever a template changes, from the back office too. Actions are
   registered once at boot from the config, and the renderer recognises an action by the function
   itself. An action inside `components/` would exist twice, the config's import of the original and
   the views' import of the copy, and every form would fail as using an action the config does not
   list. `#actions/…` resolves to the same module from both.
2. **Endpoints would drift from what is shown.** An action changed in the back office would reach the
   pages with the next snapshot, while `/crombolo/actions/{id}` went on running the version loaded at
   boot until a restart.
3. **Server code beside browser code.** Shared components can be sent to the browser in an island.
   Keeping actions apart is how the build keeps server-only code, which reads cookies and secrets and
   writes, out of anything a visitor downloads.

## The proposal

**Actions are components, loaded per snapshot.**

- An action module lives in `components/actions/` (a folder of its own, as `forms/` is), and each
  function it exports is an action, its id the module's name and the export's, `profile.save`, as today.
- The views snapshot loads them with the templates. The endpoint answers from the snapshot that is
  current, so a page and the action it posts to always come from the same snapshot, and a change made in
  the back office reaches both together, on every node, as a template change does.
- The config no longer lists actions, and the `#actions/*` import goes; views import them as any other
  component, by a path within `components/`.
- Islands refuse to import anything under `components/actions/`, as they refuse `#actions/…` today, and
  receive an action only as a prop, as today.
- Checks made at boot today, an export that is not a function and two actions on one id, are made when a
  snapshot is taken, and a snapshot that fails them is not swapped in, as a template that does not
  compile is not.

**In the back office.**

- Actions get a row of their own under Components, with its icon and count, listing each module and the
  actions it exports.
- They are opened and changed in the code editor as templates are, with the same rules: the Code
  permission to change them, and nothing changeable with `CROMBOLO_CODE=locked`.
- A template's editor links each action it uses to its module.

**In bundles.** Nothing to do: `components/` is always carried, so story `227` is no longer needed.

**For sites that use `actions/` today.** A release moves them: `crombolo upgrade check` names each
`actions/` module and the views importing it, and `--fix` moves the files into `components/actions/`,
rewrites the imports and drops `actions` from the config. A site that keeps `actions/` is refused at
boot, naming the fix, from the release that removes it.

## Alternatives considered

- **Story `227` alone:** always pack `actions/`. Fixes bundles, leaves actions invisible in the back
  office. Small, and still worth doing if this is declined.
- **List `actions/` in the back office without moving it:** a read-only row reading the folder. Shows
  what an action does, but changing one there would bring back problem 2 (the endpoint loaded at boot),
  so it could only ever be read there.
- **`'use server'` files anywhere in `components/`,** as Next.js does. Story `219` declined it: an action
  is then found by scanning, an inline closure cannot be given a stable id, and nothing marks where
  server-only code is.

## Pros and cons

For:

- Actions are seen, and changed, where the templates that use them are.
- A site's bundle always carries them; story `227` goes.
- A page and its action can never be out of step, on one node or several.
- Less to set up: no config list, no `package.json` import.

Against:

- Anyone with the Code permission can create a public endpoint from the browser. Templates already let
  them run server code while a page renders, but an endpoint takes posts from anyone, so
  `CROMBOLO_CODE=locked` matters more on a production site.
- A mistake in an action is found when the snapshot is taken rather than at boot. A bad snapshot is not
  swapped in, so the site keeps running the last good one, but the error reaches the person who made it
  in the editor rather than stopping a deploy.
- Every site using actions has to move them, once. Before 1.0 is the cheap time.

## Recommendation

Accept it, for 1.0, in place of story `227`. It removes the bundle bug for good, makes actions a part of
the site the back office can show, and the move is cheapest before 1.0 promises where a site's files
live.

## Open decisions

1. **Folder:** `components/actions/`, or actions allowed anywhere under `components/` with a marker?
   Decided 2026-12-18: `components/actions/` (story `644`).
2. **Changing actions in the back office:** allowed with the Code permission, as templates are, or read
   only there, with changes coming only from the repository or a bundle?
3. **Move window:** removed outright in 1.0, or `actions/` still read, with a warning, until 2.0? Decided
   2026-12-18 (story `646`): refused from 1.0, moved by `crombolo upgrade check --fix`.
4. **No state at module level:** every generation imports every module again under a new path, and
   the old one stays loaded until the process exits, so code at the top of an action module runs
   again whenever any template is saved, beside the copy before it. A connection pool, a timer or an
   in-memory counter there leaks or resets. Say that an action module starts nothing when imported
   and keeps nothing between calls, with anything long-lived in `lib/` outside `components/`
   (imported once); and whether the snapshot check warns of the plain cases, such as a timer or a
   connection made at the top of the file. [`actions-in-workers.md`](actions-in-workers.md) proposes
   running actions in a worker, which would make old code really go. Decided 2026-12-18 (story
   `644`): no shared place outside `components/` in 1.0; the snapshot check warns of the plain cases,
   and a module may export `dispose()`.
5. **Workspaces hold no actions of their own:** templates are copied into a workspace (story `505`),
   but a draft action posted to from a workspace's preview would write to the site's real data,
   send its emails and take its payments. Either actions are never copied into a workspace, so they
   change in Main or from the repository, or a workspace's preview always posts to Main's actions.

## Outline of the work

1. Load action modules from the views snapshot; answer `/crombolo/actions/{id}` from the current one;
   checks at snapshot time; the config list and `#actions` import retired.
2. Islands refuse `components/actions/` imports; an action as a prop as today.
3. The back office: the Actions row, its count, the editor, the template's links to its actions.
4. The move: `upgrade check` reports, `--fix` moves and rewrites, boot refuses `actions/` once removed.
5. Templates, the demo and `docs/rendering.md` ("Server actions"), `docs/writing-components.md`,
   `docs/bundles.md`; story `227` closed as no longer needed.
