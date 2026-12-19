# 669 — A covered change is made in a workspace, never onto Main

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 1.0
**Depends on:** 664, 668

## Story

As a site's owner, I want every covered change to go through its workflows whatever made it, so
that there is one way through and no path into Main to check for itself.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 10.

Today a covered page is changed in Main directly, by the back office, `--for-approval` on the
command line, a remote call or a schedule, each asking the workflow for itself (stories `367`,
`369`, `488`).

## Decisions

- **People work in Main by default.**
- **A covered change cannot be saved or published onto Main.** Save or Publish there asks for a
  new named workspace; the unsaved change is saved into it and the person is switched to it.
- **A change no workflow covers** saves to Main as it does today.
- **The command line, the remote protocol and API clients are refused** on a covered change in
  Main, naming the workflow; `--workspace <name>` makes or uses that workspace. `--for-approval`
  is retired.
- **Requests waiting or scheduled at the upgrade finish as they are,** by the old rules; no new
  per-page request can be made.
Taken 2026-12-19, planning this story:

- **One refusal at one place:** the content operations gate refuses a write to Main of a covered
  item (`covered`, naming the workflow), by the same coverage rule as `664`'s `workspaceCoverage`;
  administrators too. A test walks every content-writing route and fails if one writes a covered
  item to Main without asking.
- **Bundles and imports:** covered pages are left out and listed, and the rest is written. An
  administrator may opt in explicitly to skip the workflows and write them to Main (on the command
  line `--skip-workflows` on `site apply` and `site import`, with no reason asked and allowed to
  an administrator's unattended credential such as a CI deploy; in the back office, where bundles
  and imports are run, a choice), audited each time. Without it, each covered page left out is a
  line and `-o json` lists them in `leftOut`. The back office's words and place are drawn and
  approved before building.
- **Story `656`'s rule goes now,** with its tests, though per-page requests open at the upgrade
  still finish by the old rules.
- **The prompt's name** starts as the page's name, ready to keep or change (artboard 10 updated).
- **`--workspace <name>`** makes the workspace when there is none; API clients keep the
  `Crombolo-Workspace` header.

- **Words, approved:** "<workflow> covers this page", "Workspace", "Create workspace", "Cancel".

**Design:** Artboard 19 approved 2026-12-19 (the import screen with covered pages, and the administrator's *Skip the workflows*). Words: "Workflows cover these pages", "They are left out.", "Skip the workflows", "They are written to Main without approval.", "Import".

## Acceptance criteria

- [x] Every write to Main of a covered item is refused at one place, for the management API, the
      plugin's routes, the remote protocol, API clients, schedules and the command line alike; a
      test fails if a route writes a covered item to Main without asking it.
- [x] In the back office, Save and Publish on a covered item in Main open the prompt; Create
      workspace saves the change there and switches to it, losing nothing typed.
- [x] A bundle install or site import leaves covered pages out and lists them; an administrator's
      explicit opt-in writes them to Main, audited.
- [x] A scheduled publish of a covered page can only be set on a workspace's request (`664`).
- [x] `--workspace <name>` on each command that changes content makes the workspace if it is not
      there; the refusal names the workflow and that flag. `--for-approval` answers that it is
      retired and what to use.
- [x] No per-page request is made by any path. Those open at the upgrade stay in the Inbox and are
      decided by the old rules; `crombolo upgrade check` lists them.
- [x] Story `656`'s rule goes, its tests replaced.
- [x] Story `619` gains a criterion: the per-page path is removed at 1.0, and the upgrade is
      refused while a per-page request is still open, naming it.
- [x] Tests on both databases: each path refused; the prompt's model; an in-flight request finished;
      a browser test of the prompt.
- [x] `docs/workflows.md`, `docs/workspaces.md`, the CLI reference; release notes with the upgrade
      note for `--for-approval`.

## Implementation notes

- **The gate.** `createDocumentOperations` takes `coveredBy(writes)`; Main's, made only in
  `node-operations.ts`, answers it with `coveredInMain` (`workspace-requests.ts`), the coverage
  rule `workspaceCoverage` uses. A refusal is the kind `covered` with `covered: { workflow, page,
  key }` and the words `<workflow> covers "<page>": make the change in a workspace.` It is asked
  of people, command-line runs and API clients (`user`, `operator`), never of the site itself
  (`system`: the schedule, approvals finishing, form handlers). Gated: create, save, patch,
  publish (one, many, a branch), schedule, unpublish, trash, delete, move, copy (as a page made
  where it lands), sort and sort-by, rollback, and public access. Not gated: the recycle bin
  (Main's alone) and domains. The Management API answers `coveredProblem` (`@crombolo/core`):
  409, title `<workflow> covers this page`, `operationStatus: "Covered"`.
- **Every route.** `tests/covered-in-main.test.ts` walks `DOCUMENT_WRITE_OPERATIONS`, each
  refused or exempted with its reason, and checks Main's operations are made in one place with
  the workflows asked: the plugin's routes, the remote protocol, site code, the command line and
  the schedules all write through them.
- **The prompt.** `covered-prompt.js`, installed by `workspaces.js` on the Management API's
  client: a request interceptor keeps a copy of each Main write; on a `Covered` refusal the
  dialog (a native `<dialog class="crombolo-dialog">`, the back office's look) asks for the
  name; *Create workspace* opens it, sends the copy with its `Crombolo-Workspace` header, points
  the save's follow-up calls (Save and publish is two) at it, then switches with
  `switchWorkspace(key, { force: true })`. Its decisions are in `covered-prompt-model.js`,
  tested in `tests/covered-prompt.test.ts`; `tests/browser/covered-prompt.browser.ts` drives it.
- **Merges.** `workspace-merge-run.ts` no longer sends pages for approval (`forApproval` is
  gone): a covered publish or take-down that is not approved refuses the merge, naming the
  workflow. A workspace's send rehearses its merge as approved. On a locked site, a change
  approved where it was made is not asked again (`decidedElsewhere`).
- **Story 656** went: `approvalRefusals`, the after-save loop and the per-page sends at a merge,
  and `tests/merge-approvals.test.ts`. `Approvals.mergeRefusal` is gone.
- **Per-page requests.** `send` answers `410` (`PER_PAGE_RETIRED`); a page's `can.send` and
  `can.requestUnpublish` are false, so the bottom bar's actions do not show. Open requests are
  decided as before; `perPageRequestsOpen` lists them for `crombolo upgrade check`
  (`perPageRequests`). Tests stand for a site an upgrade finds with `ServerOptions.asBefore669`,
  which leaves Main ungated and lets pages be sent one at a time; no site sets it.
- **Bundles and imports.** `coveredInSet` finds a bundle's covered pages, by the workflows here
  before the install: a new page placed by its parent in the bundle, else in Main, else under
  the install's root; one below a left-out page is left out too; with a replace, Main's covered
  pages the file lacks are kept. `installBundleContent` drops them from the set, keeps them and
  every page above them out of the replace's pruning (`pruneSite`'s `keep`), and answers
  `leftOut`, or with `skipWorkflows` writes them and records *Workflows skipped* in the audit
  log. `checkBundleContent` answers `covered` and puts a `workflow-covers` finding on the
  Changes dashboard, which draws artboard 19's section and, for an administrator
  (`maySkipWorkflows`), *Skip the workflows*. The remote's apply takes `skipWorkflows` from an
  administrator or a CI deploy, refused otherwise.
- **The command line.** `--workspace <name>` opens a workspace no open one is named, owned by
  whoever is signed in or else the site's administrator (`openWorkspaceFor`); a key that names
  none is still not found. A refusal adds *Add --workspace <name> to make the change in a
  workspace, opened if there is none.* `--for-approval` stays as a flag so it can say it is
  retired. `site apply` and `site import` take `--skip-workflows` (`support/left-out.ts`).
- **`crombolo start --bundle`** leaves covered pages out too, listed in its banner
  (`leaveOutCovered`), or with `--skip-workflows` writes them, audited
  (`recordWorkflowsSkipped`); a site being made (its first start, or `--from`) is written whole,
  since nothing in Main is there for a workflow to keep. Extension content and `site copy` go
  through `installBundleContent` and leave them out too.
- **`content access set` and `clear`** take `--workspace`; the rule is set in the workspace's
  copy of the page, and read back as it stands there. A hosted site refuses the flag: its pages
  are changed in a workspace in its back office.
- **Decisions taken while building it:**
  1. `ServerOptions.asBefore669` leaves Main ungated and lets pages be sent one at a time,
     standing for a site an upgrade finds with requests open; no site sets it. The per-page
     engine's tests and those that seed covered pages in Main use it.
  2. Not gated: the recycle bin (restore, empty, delete from the bin), which only Main has, and
     domains.
  3. A covered page's rollback and branch publish are refused everywhere, as a workspace refuses
     both.
  4. `--skip-approval` no longer gets a covered page past the gate; `672` brings an
     administrator's publish without approval.
  5. `publishersMaySkip` is not asked until `671`.
  6. A merge that publishes or takes down a covered page without approval is refused, naming the
     workflow, a person's own one-page publish and a staged change applied as it came included.
     A workspace's send rehearses its merge as approved, or sending would refuse itself.
  7. An import is judged by the workflows already on the site, not those the bundle brings.
  8. `--workspace` opens none for a name an open workspace the person is not in already has, or
     for a value shaped like a key: those stay not found.
  9. The per-page send and request-unpublish actions stay registered, hidden by the server's
     `can.send` and `can.requestUnpublish` being false.
  10. `content-locked`'s "a page a workflow covers is not scheduled" asserts the merge is
      refused.
  11. The Plain Signal test seeds with `skipWorkflows`, or its seed would leave its articles out.
- **Caveats.** A left-out page's import conflicts are not shown while it is left out: an
  administrator who then skips the workflows meets them, and the import is refused until they
  are answered. The walkthrough in `docs/building-a-site-from-the-cli.md` (the workflow now
  after the first publish, the change through a workspace) has not been run through.
