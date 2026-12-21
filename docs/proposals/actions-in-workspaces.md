# Server actions: changed and run in a workspace, as its templates are

**Status:** proposed, decisions to be confirmed · **Date:** 2026-12-21

Let a workspace hold its own copy of `components/actions/`, change it, run it from the workspace's
preview and merge it, in place of every workspace posting to Main's actions. This reverses decision
2 of story `645` ("never copied into a workspace"), which
[`actions-in-components.md`](actions-in-components.md) left as its open decision 5.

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
real data, send its emails and take its payments". That risk is real, and most of this proposal is
about it.

## The proposal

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
- The function runs in the workspace's own process (story `378`). The node keeps the pipeline:
  CSRF, the rate limit, the time limit, and the signed cookie the result travels in. It hands the
  process the form and the request's plain values, and takes back the result, a redirect or an
  error.
- `site()` inside the process is asked of the node, call by call, so the node decides what a
  draft action may touch (below).
- Each form a workspace draws carries a signed hidden field naming the workspace. A post is run
  by the workspace its form names, never by whichever cookie the browser holds.
- A process that is stopped, over its memory, or failing answers the post with an error naming
  the workspace. It never falls back to Main's action.

**What a draft action may touch.** The decision the rest hangs on (open decision 1). Proposed:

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
- A change exported from a workspace carries its actions, and the site that takes it lists them
  the same way.

**Workspaces open today.**

- One opened since story `645` holds no copy: it is given Main's actions as they are at the
  upgrade.
- One opened before it holds a hidden copy it could not change or merge: that copy is replaced
  with Main's at the upgrade, since nothing it holds could have been meant.

## Pitfalls

1. **It is not a sandbox.** The table governs `site()` only. A draft action can still call
   `fetch`, read the environment and open the database itself. A workspace's templates can already
   do each of these while a page renders; what an action adds is code that is meant to have
   effects. The protection is who holds the Code permission and who can reach the workspace's
   site, not isolation.
2. **Who can post.** A workspace's site answers its members and anyone holding its preview link.
   A link's holder can run the draft action, and under the table can write content into the
   workspace, which later merges under the workspace's name.
3. **A cookie left behind.** On a site with no workspace hosts, a workspace is chosen by a cookie
   on Main's own host. Without the signed field, an editor's real form post on the live site would
   run draft code.
4. **A fallback would be worse than an error.** Main's action run against a form the workspace
   drew is the mix this proposal removes. Story `699` stops workspace processes first when memory
   is short, so the error has to be one a person understands: the preview is off for now.
5. **Stopped mid-write.** A process stopped at its time limit, or for its memory, gets no signal
   and no `dispose()`. A write half made through the node is whole or absent; one the action made
   itself is whatever it had reached.
6. **A frozen copy goes stale.** A fix to an action in Main does not reach an open workspace until
   Update from Main. A merge of an action the workspace never changed must leave Main's newer one
   alone: the three-way merge does, and a test must hold it.
7. **An endpoint nobody read.** With *Publish without approval* (story `703`), or a workflow
   that does not cover the workspace, an action change reaches Main unread, where today it is made
   in Main by someone with Code. Open decision 3.
8. **More processes.** A workspace that changes only an action now needs a view tree and a
   process, against a default of ten a node (`CROMBOLO_WORKSPACE_PROCESSES`), fewer once story
   `699` sizes them from the instance.
9. **Module state.** Each save imports every action module again in the workspace's process, the
   ones before staying loaded until it stops. The rule of story `644` holds there too: start
   nothing at a module's top level.
10. **Two things built twice.** [`actions-in-workers.md`](actions-in-workers.md) (stories
    `647`–`649`) runs Main's actions in a worker. The call from the node to a workspace's process
    is the same call: the form in, the result out, `site()` asked of the node. Built separately
    they will differ.
11. **What stays Main's.** The site's declared routes, its config and anything outside
    `components/` are not in a workspace. An action that needs a new route or a new setting still
    cannot be previewed whole.

## Alternatives considered

- **As on the site.** A workspace's action writes Main's real data through `site()`, as Main's
  actions do from a preview today. Nothing to proxy and nothing refused, and a preview behaves
  exactly as the site will. A draft action then takes a real payment, queues a real job and adds a
  real entry, at the hands of anyone with the link. Declined as the default; possible as a setting
  a site turns on (open decision 1).
- **Changed and merged, never run.** A workspace holds and merges its actions, and a post to one
  it changed is refused in the preview: "This runs once the workspace is merged." None of pitfalls
  1 to 5. The form and its action are reviewed together but still first run together on the live
  site. Offered as the first stage of the work rather than the whole of it.
- **An overlay in place of a copy.** A workspace holds only the action modules it changed, over
  Main's current ones. A fix in Main reaches every workspace at once, but an unchanged Main action
  still runs against the workspace's frozen components, the mix described above.
- **Leave it.** Actions change in Main or from the repository. Safe, and the first two problems
  stay.

## Pros and cons

For:

- A form and its action are changed, previewed, reviewed and merged as one piece of work.
- A workspace's preview runs one coherent snapshot, where today it runs a mix.
- An action change is seen by whoever approves the workspace, beside what it serves.

Against:

- Draft server code runs on a post, reachable by a preview link's holder, with no sandbox around
  what it does outside `site()`.
- A preview is not the site: writes the table refuses cannot be tried before the merge.
- More to run: a process for a workspace that changed only an action, and a call across it for
  every `site()` use.
- It reverses a decision taken three days before, with its screens, words and tests.

## Recommendation

Accept it in two stages, for the release after 0.107. The first (changed and merged, refused in
the preview) is small, safe and useful alone. The second (run in the workspace's process, with the
table above) follows once the call to the process is designed together with stories `647`–`649`.

## Open decisions

1. **What a draft action may touch:** the table above (the workspace's own content, everything
   else refused); or as on the site; or the table, with a setting for a site that wants its
   previews to write for real.
2. **One stage or two:** changed and merged first, run later; or both together.
3. **Who may merge an action change:** anyone who may merge the workspace, as its templates; or
   only someone with the Code permission; or a workflow kind for code, so a site can require an
   approver for it.
4. **A preview link's holder:** may post to a draft action as a member may; or only members, a
   link's holder being refused.
5. **A copy or an overlay:** frozen at open as the other components are (proposed), or only the
   changed modules over Main's current ones.
6. **The workers first:** build stories `647`–`649` before the second stage, so the call is
   designed once; or build the call here and have the workers take it.
7. **Screens and words:** the greyed row, the read-only editor and "Actions are changed in Main."
   go; the preview's refusals and the error for a stopped process are new words, and need a
   design board.

## Outline of the work

Stage one, changed and merged:

1. The copy at open, and the upgrade's seeding of workspaces already open, with its migration.
2. The workspace's file port takes `actions/`; the Actions row, the editor and the template's
   links read the workspace's; the refusal and the greyed state removed.
3. The merge, the diff, the exported change and `changedActions` carry a workspace's actions;
   `actionsLeftOut` removed; undo, copy, changed in Main and conflicts cover them.
4. A post to an action the workspace changed is refused on its site, in words to be approved; one
   it did not change runs the workspace's copy of it.
5. Who may merge one (open decision 3).
6. The command line: `components list`, `workspace diff` and the change commands for a
   workspace's actions.

Stage two, run in the workspace:

7. The call from the node to the workspace's process: the form, files included, and the request's
   values in; the result, a redirect or an error out; the time limit and what a stop leaves.
8. `site()` in the process asked of the node, with the table's rules, and the refusal as an
   `Outcome`.
9. The signed field naming the workspace in every form and island call a workspace draws, and the
   refusal of a post that names another.
10. No fallback: the errors for a process stopped, over memory or failing, and their place in
    `/health` and the processes report (story `396`).
11. A workspace that changed only an action gets a tree and a process.
12. Tests of each rule on both databases, a browser test of a form changed with its action, and
    [`workspaces.md`](../workspaces.md), [`rendering.md`](../rendering.md),
    [`writing-components.md`](../writing-components.md), [`changes.md`](../changes.md) and the
    release notes.
