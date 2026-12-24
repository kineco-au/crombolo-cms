# 785 — A site's code publishes as the back office's own buttons do

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** after 0.110.0
**Depends on:** 553, 669, 703, 716, 778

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
if (answer.outcome === 'needs-approval') notify(`${answer.workflow.name} has to approve this.`)
if (answer.outcome === 'refused') notify(answer.reasons.join(' '))
```

| Call | Options |
|---|---|
| `saveDraft(page, …)` | `values`, `into`: a workspace, or a new one by name |
| `publish(page, …)` | `cultures`, `below` |
| `schedule(page, …)` | `cultures`, `publishAt`, `unpublishAt` |
| `unpublish(page, …)` | `cultures` |
| `mergeWorkspace(workspace, …)` | none of its own |

Each also takes `choices`, the answers to what the site asks at a merge (story `696`), the person's
defaults where left out, and `dryRun`. Each answers the same shape:

| `outcome` | Means | Also says |
|---|---|---|
| `done` | It is in Main, or saved where asked | the pages, the change, and each choice made |
| `needs-approval` | A workflow covers it, so it waits in a workspace | the workflow and the workspace |
| `refused` | Nothing reached Main | the reasons, and `keptIn`: the workspace that holds the work, or nothing |

**The route is the site's, not the caller's.** Where Main can be changed directly, `publish` publishes in
Main. Where it takes changes only by a merge, it goes there by one. In a workspace, it publishes in that
workspace. The caller does not ask which.

## Decisions

Taken 2026-12-24, with the proposal's recommendation: a site's own code and the packages it imports, and
not installed extensions.

Open, to be taken when it is planned, the suggestion first:

1. **One request on the server for each action** (suggested), which opens, writes, merges and undoes what
   it opened. A closed tab then leaves nothing half done, and the command line and the browser share it.
   The alternative is to share the browser's steps as they are: less work, with both faults kept.
2. **What is typed and not saved.** Suggested: the calls act on what is saved, and `publish` and the rest
   take `values` for a caller that has its own form. The page open in the editor is the back office's to
   save. The alternative is a call that saves the open editor first, which ties it to Umbraco's.
3. **A page a workflow covers.** Suggested: the change is put in a workspace and the answer is
   `needs-approval`, leaving the person to send it. The alternative is `send: true` to send it for
   approval in the same call, as `workspace send` does.
4. **Merging at a time.** Asked for. Today only an approval can carry a time, though the merge itself can
   take one (`publishAt` in `workspace-merge-run.ts`). Suggested: a story of its own, with the back
   office's button and `workspace merge --at`, as it is a new thing to do and not only a new way to call.
5. **Whether it is promised.** Suggested: marked "may change in a minor" until story `618` says otherwise.

## Acceptance criteria

- [ ] `@crombolo/crombolo/publishing` exports the five calls with their types, and
      `docs/api/surface.json` has them, marked as decision 5 says.
- [ ] Each does the whole job where Main can be changed directly, where it takes changes only by a merge,
      and in a workspace, with nothing left open behind it.
- [ ] Each answers `done`, `needs-approval` or `refused` as above, and throws only where it could not
      ask: signed out, or no answer.
- [ ] `dryRun` answers what would be done, what would be lost and each refusal, and writes nothing: no
      workspace, no version, no audit entry and no event.
- [ ] A refusal says where the work is. One before anything was saved leaves no workspace; one at the
      merge keeps the workspace and names it.
- [ ] A request cut off halfway leaves either the finished work or a workspace that holds it, never an
      empty workspace, and a test cuts one off.
- [ ] **No new way round anything.** A test for each: a person without the permission, a page a workflow
      covers, a page below that one covers, a conflict, a draft in Main the publish would take, a merge
      choice left out and one unknown, content locked, and each of an administrator's and an editor's
      rights.
- [ ] The audit log, the change, its history and the events are as those of the built-in buttons.
- [ ] *Publish to Main*, its menu and *Save as new workspace* use the same request, as does `--merge` on
      `content publish`, `content unpublish` and `content update`. Their words, dialogs and exit codes do
      not change, and their existing tests pass unchanged.
- [ ] `merge-at-once.ts` and `publish-to-main-model.js` no longer hold the sequence.
- [ ] A site's screen calls each of them in a browser test, on a site whose Main takes changes only by a
      merge and on one where it does not.
- [ ] **The command line:** every action has its command already (`content publish`, `unpublish`,
      `update`, `workspace merge`). `--dry-run` answers the same facts as `dryRun`, with `--merge` too.
      `cli:spec` updated.
- [ ] Tests on SQLite and Postgres.
- [ ] `docs/rendering.md` ("Staff screens"), `docs/workspaces.md`, `docs/api.md` and the release notes,
      with an example screen.

## Notes for the build

- Built in three cuts, each leaving everything working: the request, with the command line on it; the
  back office's own buttons; then the module.
- `GET /publish-to-main/{page}` answers whether a page can go in one step, which is part of a dry run.
- The button saves the open editor through the covered prompt's interceptors (`inWorkspace`), as Umbraco's
  editor sends its own requests. Moving it to one request means taking the editor's values from its
  context, new pages, uploads and languages included. It is the riskiest part, and to be tried first.
- `accept: ['publishes-shared-draft']` is sent for descendants alone. The same rule has to hold for every
  caller.
- `packages/crombolo/src/workspace.ts` is bundled into the site's code as a copy, so that module is a
  contract between releases. This one has the same constraint: a copy from one release calls the server of
  the next.

## Implementation

_Not started._
