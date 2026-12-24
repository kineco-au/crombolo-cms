# 785 — A site's code publishes as the back office's own buttons do

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** after 0.110.0
**Depends on:** 553, 669, 703, 716, 778, 786

## Story

As a developer of a site's own back-office screens, I want one call for each publishing action, so that
my button does exactly what the built-in one does, whatever goes wrong halfway.

## Context

The first part of the proposal
[`publishing-in-back-office-code.md`](../../proposals/publishing-in-back-office-code.md), asked for by
people who host Crombolo. Its named places and its promise between releases stay a proposal.

**For the site's own code,** from `backoffice.entryPoints`, its staff screens and its panels (stories
`431`, `437` and `438`), and the packages that code imports. An installed extension runs no code in the
back office (story `431`), and this does not change that.

What such code has today is the Management API, one step at a time. On a site whose Main takes changes
only by a merge, publishing a page is: open a workspace named after it, save there, publish there, merge,
and put right whatever a failure left. That sequence is written twice:

| Where | What it does |
|---|---|
| `publish-to-main-model.js`, with `publish-to-main.js` and `covered-save.js` | The back office's buttons, as several requests from the browser |
| `packages/cli/src/support/merge-at-once.ts` | `--merge` on `content publish`, `unpublish` and `update` |

The two have the same rules in two places: when to discard the workspace, which merge refusals keep it,
and that a page's descendants go with the drafts Main holds of them. In the browser's, a tab closed
halfway leaves an open workspace behind.

## The calls

`@crombolo/crombolo/publishing`, beside `@crombolo/crombolo/workspace`:

```ts
import { publish, schedule, unpublish, saveDraft, mergeWorkspace } from '@crombolo/crombolo/publishing'

const answer = await publish(page, { cultures: ['en'], below: false })

if (answer.outcome === 'done') notify(`${answer.name} is live.`)
if (answer.outcome === 'sent') notify(`${answer.workflow.name} has to approve this.`)
if (answer.outcome === 'refused') notify(answer.reasons.join(' '))
```

| Call | Options |
|---|---|
| `saveDraft(page, …)` | `values`, `into`: a workspace, or a new one by name |
| `publish(page, …)` | `cultures`, `below` |
| `schedule(page, …)` | `cultures`, `publishAt`, `unpublishAt` |
| `unpublish(page, …)` | `cultures` |
| `mergeWorkspace(workspace, …)` | `publishAt` |

Each also takes `send`, `note` and `withoutApproval` for what a workflow covers, and `dryRun`.
Each answers the same shape:

| `outcome` | Means | Also says |
|---|---|---|
| `done` | It is in Main, or saved where asked | the pages and the change |
| `sent` | A workflow covers it, so it waits in a workspace and was sent for approval | the workflow and the workspace |
| `needs-approval` | The same, not sent, as `send: false` asked | the workflow and the workspace |
| `refused` | Nothing reached Main | the reasons, and `keptIn`: the workspace that holds the work, or nothing |

**The route is the site's, not the caller's.** Where Main can be changed directly, `publish` publishes in
Main. Where it takes changes only by a merge, it goes there by one. In a workspace, it publishes in that
workspace. The caller does not ask which.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **The back office's own buttons and the command line move onto the shared version in this story.** The
   buttons are the riskiest part and are tried first; if they cannot move safely, that comes back to the
   maintainer. Moving the command line alone, or neither, was offered and not chosen.
2. **A page open in the tab's editor is saved first,** so what is typed goes live, as with *Save and
   publish*. One that is not open there is published as last saved. Publishing only what is saved, and
   leaving it to the button's developer, were offered and not chosen.
3. **A page a workflow covers is not published until it is approved.** The change is kept in a workspace
   and **sent for approval by default**; `send: false` keeps it unsent. It goes live once approved.
4. **An administrator may publish without approval only where the button asks for it,** with
   `withoutApproval: '<reason>'`, under the rules of story `672`: administrators alone, the reason
   recorded, the approvers told, and off where the site turns it off. Left out, their change is sent for
   approval as anyone's is.
5. **A workspace is merged at once, and its pages can go live together at a time.** `publishAt` on
   `mergeWorkspace`, `--at` on `crombolo workspace merge`, and a time on the back office's own merge, all in
   this story. It is what an approval with a time does today, without needing one. Nothing is merged
   later.

Taken as defaults, not asked:

- **One request on the server for each action,** which opens, writes, merges and undoes what it opened.
- **For a site's own code** and the packages it imports, and not installed extensions.
- **Marked "may change in a minor"** until story `618` decides what 1.0 promises.
- **Only pages wait for `publishAt`.** Media, Library items, types and code are live from the merge, as with
  an approval that has a time, and the merge screen says so where the workspace holds any.
- **The time is a schedule on each page,** seen, changed and cancelled there as any other.
- **A time in the past is refused.**
- **A page open with a mistake in it,** a required field empty among them, is refused with the reason, and
  stays open as it was typed.
- **`dryRun` reads what is typed too,** and saves nothing.

## Design

The time on the merge screen, approved 2026-12-24 with its wording:
<https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 40: *Go live*, *Now* or *At a scheduled time*.
*Merge* from the Workspaces list stays immediate. Story `786` takes out the
question an extension could ask of a merge (story `696`), so *Go live* is all this screen asks.

## Acceptance criteria

- [x] `@crombolo/crombolo/publishing` exports the five calls with their types, and
      `docs/api/surface.json` has them, marked as ones that may change.
- [x] Each does the whole job where Main can be changed directly, where it takes changes only by a merge,
      and in a workspace, with nothing left open behind it.
- [x] Each answers `done`, `sent`, `needs-approval` or `refused` as above, and throws only where it could not
      ask: signed out, or no answer.
- [x] `dryRun` answers what would be done, what would be lost and each refusal, and writes nothing: no
      workspace, no version, no audit entry and no event.
- [x] A refusal says where the work is. One before anything was saved leaves no workspace; one at the
      merge keeps the workspace and names it.
- [x] A request cut off halfway leaves either the finished work or a workspace that holds it, never an
      empty workspace, and a test cuts one off.
- [ ] A page open in the tab's editor is saved first, with what is typed in every language, an upload and a
      new page included. One not open there is published as last saved.
- [x] What a workflow covers never reaches the live site before it is approved. It is sent for approval,
      with `note`, unless `send: false`.
- [x] `withoutApproval` publishes at once for an administrator, recorded and told to the approvers as story
      `672` does, and is refused, saying why, for anyone else, with no reason given, and where the site has
      it off.
- [ ] Merging a workspace with `publishAt` merges it now and schedules each page it publishes or takes down
      for that time, together; refused for a time in the past. From a call, the back office's merge and
      `crombolo workspace merge --at`.
- [ ] The back office's merge screen offers the time as drawn, and says when the workspace holds something
      that will not wait for it.
- [x] **No new way round anything.** A test for each: a person without the permission, a page a workflow
      covers, a page below that one covers, a conflict, a draft in Main the publish would take, content
      locked, and each of an administrator's and an editor's
      rights.
- [ ] The audit log, the change, its history and the events are as those of the built-in buttons.
- [ ] *Publish to Main*, its menu and *Save as new workspace* use the same request, as does `--merge` on
      `content publish`, `content unpublish` and `content update`. Their words, dialogs and exit codes do
      not change, and their existing tests pass unchanged.
- [ ] `merge-at-once.ts` and `publish-to-main-model.js` no longer hold the sequence.
- [ ] A site's screen calls each of them in a browser test, on a site whose Main takes changes only by a
      merge and on one where it does not.
- [ ] **The command line:** every action has its command already (`content publish`, `unpublish`,
      `update`, `workspace merge`), and `workspace merge` gains `--at`. `--dry-run` answers the same facts
      as `dryRun`, with `--merge` too. `cli:spec` updated.
- [x] Tests on SQLite and Postgres.
- [x] `docs/rendering.md` ("Staff screens"), `docs/workspaces.md`, `docs/api.md` and the release notes,
      with an example screen.

## Notes for the build

- Built in cuts, each leaving everything working: the request, with the command line on it; the back
  office's own buttons; the time on a merge; then the module.
- `GET /publish-to-main/{page}` answers whether a page can go in one step, which is part of a dry run.
- The button saves the open editor through the covered prompt's interceptors (`inWorkspace`), as Umbraco's
  editor sends its own requests. Moving it to one request means taking the editor's values from its
  context, new pages, uploads and languages included. It is the riskiest part, and to be tried first.
- `accept: ['publishes-shared-draft']` is sent for descendants alone. The same rule has to hold for every
  caller.
- `publishAt` in `workspace-merge-run.ts` already schedules a merge's publishes and take-downs; only an
  approval passes it today. `workspace send --at` is the command's model.
- `--merge` on the content commands is refused, writing nothing, on a page a workflow covers. That stays,
  so the shared request has to take that rule from its caller as well as sending for approval.
- `packages/crombolo/src/workspace.ts` is bundled into the site's code as a copy, so that module is a
  contract between releases. This one has the same constraint: a copy from one release calls the server of
  the next.

## Implementation

Built in four commits on `story-785`; the buttons were left as they are (below), and the time on a merge is
in a commit of its own, its last, while how it is to work is reconsidered.

- **The request** is `packages/server/src/publishing.ts`, `createPublishing(deps).handle(principal, action,
  body, workspace)`, given what it needs of the workspace routes by `publishingFor` in `workspaces.ts`:
  open, discard, merge (the merge route's own `mergeNow`), send, merge without approval, the workflows
  that cover a workspace. It is served at `<backoffice>/crombolo/api/publishing/{action}` (`server.ts`) and
  `publishing/{action}` on the remote protocol (`remote-workspaces.ts`, `content` access), and answers
  `200` for every outcome. Its route and rules are in [`workspaces.md`](../../workspaces.md), "One
  request for each publishing action". The request writes no audit entry of its own
  (`selfAudited`): the workspace, each write and the merge do, as the buttons' do.
- **The command line:** `support/merge-at-once.ts` asks it rather than holding the sequence; its words,
  dialogs and exit codes are those of story 703 and 778, and `tests/publish-to-main-cli.test.ts` passes
  unchanged. `ifCovered: 'refuse'` keeps `--merge`'s refusal of a page a workflow covers, a take-down
  included. `content publish` and `content unpublish` gain `--dry-run`, which asks the request's dry run;
  on a merge-only site without `--merge` it refuses as the command would. The audit entries of a
  `--merge` now carry the source `request`, as they come through the server.
- **The module** is `@crombolo/crombolo/publishing`, re-exporting `publishing-contract.js` (with its
  `.d.ts`), which a site bundles as a copy and which imports only `workspace-contract.js`. Before a call
  it asks the back office for what is typed with `crombolo:editor-values`; after one, `crombolo:published`.
  The back office's half is `publishing.js`, an entry point of its own, with a workspace context that keeps
  each open document editor (`publishing-editor-context.js`) and the editor's data mapped to the
  Management API's model (`publishing-editor-model.js`). `unpublish` saves nothing typed. A `@mayChange`
  mark on an export list puts its names under `mayChange` in `docs/api/surface.json`
  (`scripts/api-surface.ts`). `mergeWorkspace` takes no `publishAt` until the time on a merge is settled.
- **The buttons stay as they are.** *Publish to Main* and *Save as new workspace* still run
  `publish-to-main-model.js`'s sequence. `tests/browser/publish-to-main.browser.ts` fakes and records the
  browser's own `POST /workspaces/<key>/merge` (a `409` with a blocker; the `accept` bodies sent, with and
  without the pages below) and `tests/publish-to-main.test.ts` tests the sequence itself, so neither can
  pass unchanged once the browser makes one request. The options are to change those tests to watch the
  one request with the same visible assertions; to keep the buttons as they are; or to have the
  interceptor turn Umbraco's own `update-and-publish`, publish and schedule calls into the request, the
  pages below needing a task to poll.
- **The time on a merge** (its own commit): `publishAt` on the merge route and the request's `merge`,
  `workspace merge --at`, and *Go live* on the merge screen (`merge-time-model.js`), shown where the
  workspace publishes or takes down a page and saying what is live as soon as it merges. Tested by
  `tests/publishing.test.ts` ("a merge with a time"), `tests/publishing-cli.test.ts`,
  `tests/merge-time-model.test.ts` and `tests/browser/merge-time.browser.ts`; its criteria are left
  unticked while it is reconsidered.
- **Tests:** `tests/publishing.test.ts` (each route, outcomes, dry run, refusals, a request cut off, a
  workflow, without approval, and each of *No new way round anything*), `tests/publishing-cli.test.ts`,
  `tests/publishing-contract.test.ts` (the calls and the editor's model, an upload and every language
  included) and `tests/browser/publishing.browser.ts` (a site's panel calls each, beside an editor with
  typed changes, on this site and the merge-only one). A new page open in the editor is covered by the
  unit tests only.
