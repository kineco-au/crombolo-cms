# Server actions: run in a sandbox, and changed in a workspace as its templates are

**Status:** proposed; the sandbox is decided, the rest to be confirmed · **Date:** 2026-12-21

Run every server action in a sandbox like an extension's, in Main and in a workspace alike, with a
declared way out for one that needs more. Then let a workspace hold its own copy of
`components/actions/`, change it, run it from its preview and merge it, in place of every workspace
posting to Main's actions. This reverses decision 2 of story `645` ("never copied into a
workspace"), which [`actions-in-components.md`](actions-in-components.md) left as its open
decision 5, and would replace [`actions-in-workers.md`](actions-in-workers.md) (stories `647`–`649`).

**Decided** (maintainer, 2026-12-21): Main's actions run in the sandbox too, now rather than later,
and there is an escape hatch, which has to be declared.

## The problem

A workspace's templates are its own; its actions are Main's (story `645`,
[`workspaces.md`](../workspaces.md), "No actions").

- **A form and its action cannot be changed together.** Someone who adds a field to a form and to
  the action that reads it sees, in the workspace's preview, the new form posting to Main's old
  action. The pair is first seen working after the merge, on the live site.
- **The preview already runs a mix nobody wrote.** A workspace's view tree is its frozen copy of
  the components with Main's action modules as they are now written over it
  (`workspace-views.ts`). A Main action that imports a shared component runs against the
  workspace's copy of it, frozen at open.
- **An action change skips the workspace's review.** It is made straight in Main, or comes from
  the repository, so a workflow that covers the workspace never shows it to an approver beside the
  template change it belongs to.

Story `645` chose this because a draft action posted to from a preview "would write to the site's
real data, send its emails and take its payments". And in Main an action has the whole server: its
environment, its database and any address on the network, whether or not it uses them.

## The proposal

**Every action runs in a sandbox.**

- The same one an extension has (story `311`, [`extension-threat-model.md`](../extension-threat-model.md)):
  a Deno process with no environment, no database, no write to disk, no address on the network and
  read access to its own build only, with a memory cap.
- The modules under `components/actions/` and what they import are built into one file for it, as an
  extension's server half is.
- The node keeps the pipeline: CSRF, the rate limit, the time limit, and the signed cookie the result
  travels in. It hands the process the form, files included, and the request's values, and takes back
  the result, a redirect, cookies or an error.
- `site()` and `cart()` are asked of the node, call by call, as a workspace's pages do since story
  `717`. The node makes the call as the person or member the post is for, under its own locks.
- An action's code does not change: `ok`, `Outcome`, `redirect()`, `cookies()`, `headers()`, `site()`
  and `cart()` work as they do. The actions Crombolo ships, Harbourstone's and the shop's, import
  nothing else.
- A change to an action starts a new process beside the old one, which finishes its posts and stops,
  so old code is really gone.

**The way out is declared in the site's config**, module by module:

```ts
// crombolo.config.ts
actions: {
  // Still in the sandbox, with only this added.
  checkout: { origins: ['https://api.stripe.com'], env: ['STRIPE_KEY'] },
  // Out of it: runs in the server, as every action does today.
  'reports/build': { sandbox: false, reason: 'Reads the warehouse database' },
}
```

- **Most need only the first kind:** the addresses and the settings it names, and nothing else.
- **The second is the escape hatch**, for a database of its own, a native package or a file on disk.
  It takes a `reason`, which the back office and `crombolo status` show beside the module.
- **In the config and not in the action**, because an action that could declare its own way out would
  not be in a sandbox: a draft in a workspace could free itself. The config is changed only by a
  deploy, never from the back office or a workspace.
- **Permissions are a process's**, so modules that declare nothing share one, and each that declares
  something has its own.
- An action that reaches for what it has not declared fails with an error naming the module, what it
  asked for and the line to add. `crombolo check` finds what it can before a deploy: `process.env`,
  `Bun`, `node:` modules and database packages.

**A workspace holds its actions.**

- A workspace takes a copy of `components/actions/` when it is opened, in the same file list as
  its other components, each text kept once by hash (`workspace-schema.ts` `snapshot`).
- With the workspace's header, the Actions row lists the workspace's modules, and one is opened
  and saved there under a template's rules: the Code permission, never while
  `CROMBOLO_CODE=locked`, compiled first, audited, and a generation that fails its checks (an
  export that is not a function, two modules on one id) not taken.
- Undo change (`677`), copy to another workspace (`678`), changed in Main and Update from Main
  (`679`), the diff and the conflict view treat an action module as any other file of the
  workspace.

**A post on a workspace's site runs the workspace's action.**

- `/crombolo/actions/{id}` on a workspace's site answers from the workspace's own generation, so
  a page and the action it posts to come from one snapshot, as in Main. A workspace that changed
  no component has no tree of its own and goes on using Main's.
- It runs in a sandbox of the workspace's own, apart from the process that draws its pages. The node
  answers its `site()` calls, so the node decides what a draft action may touch (below).
- **What the config declares is not given to a draft.** One that declares addresses or settings is
  refused them in a preview, and one outside the sandbox does not run there at all: "This runs once
  the workspace is merged." A site can name a module's test keys for previews (open decision 2).
- Each form a workspace draws carries a signed hidden field naming the workspace. A post is run
  by the workspace its form names, never by whichever cookie the browser holds.
- A process that is stopped, over its memory, or failing answers the post with an error naming
  the workspace. It never falls back to Main's action.

**What a draft action may touch.** Open decision 1. Proposed:

| Through `site()` | A workspace has its own? | A post from a workspace's site |
|---|---|---|
| `content`, `queries` | yes | reads and writes the workspace's copy; a write is one of the workspace's changes |
| a form's entries, `members` | no | a read is Main's; a write is refused: "This is a workspace's preview" |
| `jobs` | no | refused |
| `commerce` | no | reads as on the site; a cart or checkout write is refused |

The refusal is the one an extension's public routes already give a visitor's write on a workspace's
site (story `459`). An action sees it as an `Outcome`, so its form shows it as any other refusal.

**A merge carries them.**

- An action module merges by line, as every other component does, and a conflict is settled in
  the conflict view.
- The merge's preview lists them first, under Actions, "Anyone can send to these from the site.",
  each New, Changed or Removed: the group story `645` built for a change staged from another site.
  One the config gives more access says so there: the merge hands that access to the changed code.
- A change exported from a workspace carries its actions, and the site that takes it lists them
  the same way.

**Workspaces open today.**

- One opened since story `645` holds no copy: it is given Main's actions as they are at the
  upgrade.
- One opened before it holds a hidden copy it could not change or merge: that copy is replaced
  with Main's at the upgrade, since nothing it holds could have been meant.

## Pitfalls

1. **Templates are not in it.** A draft template runs in the workspace's process with the server's
   environment, as it does today. Someone with the Code permission who means harm can still do it from
   a template. The sandbox contains mistakes, a package an action imports, and what a visitor or a
   link's holder can set off; it is not a wall against the site's own developers.
2. **Existing actions break.** One that reads a key, opens a database or calls a service stops working
   until it is declared. The upgrade has to name each, and say what to add (open decision 3).
3. **A declared module is trusted by name.** Once `checkout` may reach the payment service, any later
   change to `checkout` may. The merge says so; open decision 4 is who may make it.
4. **Bun is not Deno.** A `Bun.` function, a native package or a Node module Deno lacks fails in the
   sandbox. The declared way out is the answer, and the error has to say so.
5. **Memory.** An extension's process takes about 40 MB. Main's actions add one, each declared module
   another, and a workspace running a draft one more, on a 512 MB site whose fullest step already holds
   433 MB (story `698`). Started at the first post and stopped when idle, and counted in that test. It
   has to be measured before the work is accepted.
6. **Speed.** Each post, and each `site()` call in it, crosses to another process, and the first after
   an idle spell waits for one to start. Neither has been measured for an action.
7. **Alpine.** Deno has no build for musl Linux, so a site there has no sandbox. It needs
   `CROMBOLO_DENO` or every action declared, where today its actions just run.
8. **Who can post.** A workspace's site answers its members and anyone holding its preview link. A
   link's holder can run the draft action, and under the table can write content into the workspace,
   which later merges under the workspace's name.
9. **A cookie left behind.** On a site with no workspace hosts, a workspace is chosen by a cookie on
   Main's own host. Without the signed field, an editor's real form post on the live site would run
   draft code.
10. **A fallback would be worse than an error.** Main's action run against a form the workspace drew is
    the mix this proposal removes. A site short of memory stops every preview (story `699`), so the
    error has to be one a person understands: previews are off for now.
11. **Stopped mid-write.** A process stopped at its time limit, or for its memory, may leave a call to
    an outside service half done. A write through `site()` is whole or absent.
12. **A frozen copy goes stale.** A fix to an action in Main does not reach an open workspace until
    Update from Main. A merge of an action the workspace never changed must leave Main's newer one
    alone: the three-way merge does, and a test must hold it.
13. **An endpoint nobody read.** With *Publish without approval* (story `703`), or a workflow that
    does not cover the workspace, an action change reaches Main unread. The sandbox limits what it can
    do there, unless its module is declared.
14. **What stays outside a workspace.** The site's declared routes, its config, and so an action's
    declaration. A new action that needs a new address cannot be previewed whole.

## Alternatives considered

- **The sandbox for drafts alone.** Main's actions stay in the server and nothing existing breaks, but
  an action then runs one way in a preview and another on the site. Declined (maintainer, 2026-12-21).
- **A Bun worker** ([`actions-in-workers.md`](actions-in-workers.md)). Unloads old code and needs no
  declaration, but contains nothing: a worker has the server's environment, disk and network. The
  process here unloads old code as well, so it would replace those stories.
- **Declared in the action's own file.** Nearer the code, but a draft could give itself access. It
  could say what it needs there, for the error and the check, with the config still granting it.
- **A question in the back office**, as an extension's permissions are granted. No deploy needed, but
  whoever may change an action could often answer it too.
- **As on the site.** A workspace's action writes Main's real data through `site()`, as Main's
  actions do from a preview today. Nothing to proxy and nothing refused, and a preview behaves
  exactly as the site will. A draft action then takes a real payment, queues a real job and adds a
  real entry, at the hands of anyone with the link. Declined as the default; possible as a setting
  a site turns on (open decision 1).
- **Changed and merged, never run.** A workspace holds and merges its actions, and a post to one
  it changed is refused in the preview. The form and its action are reviewed together but still
  first run together on the live site. Offered as a stage of the work rather than the whole of it.
- **An overlay in place of a copy.** A workspace holds only the action modules it changed, over
  Main's current ones. A fix in Main reaches every workspace at once, but an unchanged Main action
  still runs against the workspace's frozen components, the mix described above.
- **Leave it.** Actions change in Main or from the repository. Safe, and the first two problems
  stay.

## Pros and cons

For:

- An action has only what it was given, in Main as in a workspace, and a site can see which have more.
- A form and its action are changed, previewed, reviewed and merged as one piece of work.
- A preview runs an action as the site will, but for what it is refused.
- Old action code is gone when it changes, which stories `647`–`649` were for.

Against:

- Existing actions that use keys, services or a database need a declaration at the upgrade.
- Another process on every site that posts to an action, and slower posts.
- Actions are contained and templates are not, which has to be said plainly wherever this is described.
- Writes a preview refuses cannot be tried before the merge.
- It reverses a decision taken three days before, with its screens, words and tests.

## Recommendation

Accept it in three stages, each useful alone:

1. **The sandbox and the declaration, in Main.** The largest, and the one that breaks sites, so before
   1.0. Measure its memory and speed first, on the 512 MB site, and stop there if it does not fit.
2. **Changed and merged in a workspace,** a changed action refused in the preview.
3. **Run in the preview,** in the workspace's own sandbox, with the table above.

## Open decisions

1. **What a draft action may touch:** the table above (the workspace's own content, everything else
   refused); or as on the site; or the table, with a setting for a site that wants its previews to
   write for real.
2. **What a declared module has in a preview:** nothing it declares, as above; or test keys and
   addresses the config names for previews.
3. **At the upgrade:** the site starts and an undeclared action fails when it is posted to, with the
   check naming each before then; or the site does not start until each is declared; or one release
   that only warns, and runs them as today.
4. **Who may merge an action change:** anyone who may merge the workspace, as its templates; or only
   someone with the Code permission; or that only for a module the config declares.
5. **A preview link's holder:** may post to a draft action as a member may; or only members, a
   link's holder being refused.
6. **A copy or an overlay:** frozen at open as the other components are (proposed), or only the
   changed modules over Main's current ones.
7. **Screens and words:** what each action may reach, shown in the Actions tree; the greyed row, the
   read-only editor and "Actions are changed in Main." go; the refusals are new words. Needs a design
   board.

## Outline of the work

Stage one, the sandbox in Main:

1. A trial: an action in an extension's kind of process, its memory, its start and its cost per
   `site()` call measured, on the 512 MB site too.
2. The build of `components/actions/` into one file, and the versions of `ok`, `Outcome`,
   `redirect()`, `cookies()`, `headers()`, `site()` and `cart()` that work in the process.
3. The call from the node: the form with its files and the request's values in; the result, a
   redirect, cookies or an error out, its stack naming the file someone can open.
4. The config's `actions`, a process for each declared module, and the errors that name what to add.
5. The swap when an action changes; stopped when idle; a process that dies; `/health` and
   `crombolo status`, with what each module may reach.
6. `crombolo check`, the upgrade notes, and what happens to an undeclared one (open decision 3).
7. Tests of each thing the sandbox stops, as `tests/extension-isolation.test.ts` has for extensions.

Stage two, changed and merged in a workspace:

8. The copy at open, and the upgrade's seeding of workspaces already open, with its migration.
9. The workspace's file port takes `actions/`; the Actions row, the editor and the template's
   links read the workspace's; the refusal and the greyed state removed.
10. The merge, the diff, the exported change and `changedActions` carry a workspace's actions;
    `actionsLeftOut` removed; undo, copy, changed in Main and conflicts cover them.
11. A post to an action the workspace changed is refused on its site; one it did not runs its copy.
12. Who may merge one (open decision 4), and the merge naming the modules with more access.
13. The command line: `components list`, `workspace diff` and the change commands.

Stage three, run in the workspace:

14. A sandbox for a workspace that changed an action, with the table's rules on `site()`.
15. The signed field naming the workspace in every form and island call a workspace draws, and the
    refusal of a post that names another.
16. No fallback: the errors for a process stopped, over memory or failing.
17. Tests of each rule on both databases, a browser test of a form changed with its action, and
    [`workspaces.md`](../workspaces.md), [`rendering.md`](../rendering.md),
    [`writing-components.md`](../writing-components.md), [`changes.md`](../changes.md) and the
    release notes.
