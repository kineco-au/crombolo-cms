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
| `mergeWorkspace(workspace, …)` | none of its own |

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
5. **A time on a merge is not part of this story.** First decided as "merged at once, its pages live
   together at a time", and built that way on a commit that is not merged (`7a5545fc1`, branch
   `story-785`). The maintainer dropped it later the same day: only pages could wait, with media, types
   and code live at the merge. The proposal
   [`scheduled-releases.md`](../../proposals/scheduled-releases.md) has the merge itself wait.
6. **The buttons move, and their two tests are rewritten.** Asked again once the request was built
   (2026-12-24): *Publish to Main*, its menu and *Save as new workspace* make the one request.
   `tests/browser/publish-to-main.browser.ts` and `tests/publish-to-main.test.ts` watched the browser's
   own steps, so they are changed to watch the one request, with everything a person sees still
   asserted. Leaving the buttons as they are, and turning Umbraco's own requests into the request, were
   offered and not chosen.

Taken as defaults, not asked:

- **A command line's `--merge` is recorded as the command line's,** as before this story, not as a
  request's.
- **A time sent with `merge` is refused, saying why,** not ignored.
- **One request on the server for each action,** which opens, writes, merges and undoes what it opened.
- **For a site's own code** and the packages it imports, and not installed extensions.
- **Marked "may change in a minor"** until story `618` decides what 1.0 promises.
- **A page open with a mistake in it,** a required field empty among them, is refused with the reason, and
  stays open as it was typed.
- **`dryRun` reads what is typed too,** and saves nothing.

## Design

None of its own now. Artboard 40, *Go live* on the merge screen, was approved for decision 5 as first
taken, and its words go to the proposal's first story.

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
- [x] A page open in the tab's editor is saved first, with what is typed in every language, an upload and a
      new page included. One not open there is published as last saved.
- [x] What a workflow covers never reaches the live site before it is approved. It is sent for approval,
      with `note`, unless `send: false`.
- [x] `withoutApproval` publishes at once for an administrator, recorded and told to the approvers as story
      `672` does, and is refused, saying why, for anyone else, with no reason given, and where the site has
      it off.
- [x] **No new way round anything.** A test for each: a person without the permission, a page a workflow
      covers, a page below that one covers, a conflict, a draft in Main the publish would take, content
      locked, and each of an administrator's and an editor's
      rights.
- [x] The audit log, the change, its history and the events are as those of the built-in buttons.
- [x] *Publish to Main*, its menu and *Save as new workspace* use the same request, as does `--merge` on
      `content publish`, `content unpublish` and `content update`. Their words, dialogs and exit codes do
      not change. The command line's tests pass unchanged; the buttons' two test files watch the one
      request, and assert everything a person sees as before (decision 6).
- [x] `merge-at-once.ts` and `publish-to-main-model.js` no longer hold the sequence.
- [x] A site's screen calls each of them in a browser test, on a site whose Main takes changes only by a
      merge and on one where it does not.
- [x] **The command line:** every action has its command already (`content publish`, `unpublish`,
      `update`, `workspace merge`). `--dry-run` answers the same facts as `dryRun`, with
      `--merge` too. `cli:spec` updated.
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
- `--merge` on the content commands is refused, writing nothing, on a page a workflow covers. That stays,
  so the shared request has to take that rule from its caller as well as sending for approval.
- `packages/crombolo/src/workspace.ts` is bundled into the site's code as a copy, so that module is a
  contract between releases. This one has the same constraint: a copy from one release calls the server of
  the next.

## Implementation

Built in four commits on `story-785`, the time on a merge in a commit of its own that is not merged
(decision 5); the buttons moved onto the request after, on `story-785-buttons` (decision 6).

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
  on a merge-only site without `--merge` it refuses as the command would. A `--merge` is recorded as
  before this story: the workspace opened and each write with the source `cli`, the merge and a
  discard with `request`. The remote protocol's route passes `source: 'cli'`, which `publishingFor`
  gives the writes' actor and the workspace's opening; the back office's request gives `request` and
  the person's address, as the Management API's writes have.
- **A time sent with `merge`** is refused with a `400` saying *A merge takes no time: it goes into
  Main now.* (`publishingAsked`).
- **The module** is `@crombolo/crombolo/publishing`, re-exporting `publishing-contract.js` (with its
  `.d.ts`), which a site bundles as a copy and which imports only `workspace-contract.js`. Before a call
  it asks the back office for what is typed with `crombolo:editor-values`; after one, `crombolo:published`.
  The back office's half is `publishing.js`, an entry point of its own, with a workspace context that keeps
  each open document editor (`publishing-editor-context.js`) and the editor's data mapped to the
  Management API's model (`publishing-editor-model.js`). `unpublish` saves nothing typed. A `@mayChange`
  mark on an export list puts its names under `mayChange` in `docs/api/surface.json`
  (`scripts/api-surface.ts`). `mergeWorkspace` takes no time (decision 5).
- **The buttons** (decision 6) are `publishing-steps.js`: *Publish to Main* and its menu
  (`publishInOneStep`) and a page's *Save as new workspace* (`saveAsNewInOneStep`, from
  `covered-save.js`). Each asks what Umbraco's own asks, with Umbraco's own dialogs (the languages,
  `UMB_DOCUMENT_SCHEDULE_MODAL`, `UMB_DOCUMENT_PUBLISH_WITH_DESCENDANTS_MODAL`, *Unpublish*'s
  through `UmbContentUnpublishEntityAction` with a repository of its own,
  `Crombolo.Repository.Document.PublishToMain`), checks the page as Umbraco does
  (`runMandatoryValidationForSaveData`, `askServerToValidate`, `validateVariantsAndSubmit`), then
  sends one request with what is typed (`constructSaveData` mapped by `typedIn`). What follows is
  `publish-to-main-model.js`'s `afterAnswer`: stay in Main and reload; or move to `keptIn`, with the
  *Not published to Main* line where the merge refused it; or say why and keep what was typed. A
  publish Umbraco's checks stop is saved as typed in a workspace named after the page
  (`keptRequest`, a `save-draft`) and the tab moves there, as Umbraco's own saved it there. The
  toasts the Management API's answers carried (*Document saved*, *Publishing scheduled*,
  *<n> published*, each warning) are said from the answer (`SERVER_SAID`), and Umbraco's own after
  them. To write as Umbraco's did, the request takes `schedules` (each language's times, published
  as Umbraco's publish with times) and `includeUnpublished` (a branch publish); what a workflow
  covers is kept, unsent (`send: false`), the tab moving to its workspace with the line in the
  merge's own words; a covered page below that the branch leaves out, being unpublished, holds
  nothing back. The preview of *Save and preview*'s
  *Save as new workspace* is opened in the workspace through the covered prompt's `inWorkspace`.
  The *Save as new workspace* of media, Library items, types and code and settings (story 720) is
  not a page's, and stays each screen's own save sent into the workspace it opens.
- **What a person sees that is not as before:** a merge refused as not the person's to make (`400`,
  `403`; the button shows only where it is theirs) now discards the workspace and says why, where
  it was kept and switched to; the merge's own warnings now show with the save's. The Management
  API's `Umb-Notifications` toasts are said by the button from the answer, not by the server's
  header.
- **A request that gets no answer** (offline, cut off, a gateway's page) is said by Umbraco's
  `tryExecute`, in the words of a save's lost connection, and leaves what was typed; nothing that
  fails after a good answer (the reload, the tree, a preview) is said as a failed publish.
- **The time on a merge** was built on `7a5545fc1` and is not merged (decision 5).
- **Tests:** `tests/publishing.test.ts` (each route, outcomes, dry run, refusals, a request cut off, a
  workflow, without approval, each of *No new way round anything*, a time on a merge refused, and the
  audit log, the change, its history and the events of each button's request against the steps the
  browser made before, *Save as new workspace* included), `tests/publishing-cli.test.ts` (with the
  sources of a `--merge`), `tests/publishing-contract.test.ts` (the calls and the editor's model, an
  upload and every language included), `tests/publish-to-main.test.ts` (the button's requests and
  what follows each answer), `tests/browser/publish-to-main.browser.ts` (each button watched making
  the one request and none of the steps it replaced, everything a person sees asserted as before,
  *Save as new workspace* saving for real) and `tests/browser/publishing.browser.ts` (a site's panel
  calls each, beside an editor with typed changes, on this site and the merge-only one, and a new
  page not yet saved open in the editor).
