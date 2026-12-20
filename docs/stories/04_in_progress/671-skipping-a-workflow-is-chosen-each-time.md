# 671 — Skipping a workflow is chosen each time

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 668, 669

## Story

As a publisher a workflow trusts, I want to skip its approval only when I say so, so that my work
is reviewed unless I decide otherwise.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 2, 3 and 10.

Today `publishersMaySkip` is `true` unless a workflow's file says otherwise, and a person with
Publish then publishes directly without being asked.

## Decisions

- **Off unless written.** `publishersMaySkip` defaults to `false`. A breaking change, with no
  fix that keeps the old value: a workflow whose file does not state it stops being skippable.
- **Per workflow.** Where it is on, a sender holding Publish on every page that workflow covers in
  the workspace may skip that workflow alone; every other covering workflow still runs.
- **Chosen, never assumed.** *Skip this approval* on the send dialog, unticked; *Publish without
  approval* in Main's prompt; `--without-approval` on the command line.
- **Not for kinds.** A workflow covering something that is not pages has no publisher's skip.
- **Words, approved:** "Skip this approval", "Skipped", "Publish without approval".

## Acceptance criteria

- [x] The default is `false` in the schema, the built-in pattern and `crombolo workflows new`;
      `crombolo upgrade check` lists each workflow that does not state it, and changes nothing.
- [x] The send dialog offers the skip only for a workflow that allows it and whose pages the
      sender may all publish; the server refuses a skip anyone else asks for.
- [x] A workspace whose workflows are all skipped merges at once, by the sender's own permissions,
      Publish included.
- [x] Main's prompt offers *Publish without approval* to the same people, and it saves or
      publishes onto Main.
- [x] Each skip is recorded on the change and in the audit log, with who chose it, and shown as
      Skipped on the request and the waiting panel.
- [x] `crombolo workspace send --without-approval <workflow>…` and `--without-approval` on the
      commands that change content; refused, naming why, where the skip is not allowed.
- [x] Tests on both databases: the default; one workflow skipped beside one that runs; a skip
      refused; the record.
- [x] `docs/workflows.md`; release notes, under breaking changes, with the upgrade note.

## Implementation notes

- **No migration.** A part skipped is an `approval_request` in the new state `skipped`, with one
  `skipped` history entry by its sender (`ApprovalState`, `ApprovalHistoryKind`); the change's
  record (`content_transfer_run.approvals`) gains `skippedBy` beside `approvedBy`
  (`ChangeApproval`).
- **The default.** `publishers-may-skip` reads `false` when a file leaves it out
  (`packages/schema/src/workflows.ts`); `newWorkflow` (`workflows new`), the designer's blank
  workflow and `setup-write.ts` (which now always writes it, so a file the designer or `workflows new` writes is never on `upgrade check`'s list) follow. The canonical text
  writes the value, so a workflow that relied on the old default has a new version and the
  schema a new hash: `loadSchemaDirectory` answers `hashBySkipBefore`, the hash an earlier
  release took with those workflows `true`, which `storedByEarlier` accepts, and a sync that
  rehashes so (`sync.ts`) syncs the workflows too, so the gate reads them off.
  `crombolo upgrade check` names each one (`unstatedSkip`, `support/upgrade-skips.ts`), changing
  nothing.
- **The rule.** `skipRefusal(workflow, chains, principal)` (`workspace-requests.ts`, pure, with
  `SKIP_WORDS`): the workflow lets publishers skip it, names no kind, and the person, signed in
  for themselves (not an operator, not a sign-in through a provider), may publish every page at
  those chains (an administrator always). `workspaceSkips` applies it to each covering workflow
  of a workspace by where its pages stand there; `skipInMain` to the workflows covering a write
  to Main.
- **The send.** `POST workspaces/{key}/send` takes `skip` (alias, name or key); the check answers
  each workflow's `maySkip` (`whoIsAsked(coverage, skips)`), in a refusal's `workflows` too. A
  skip not allowed is refused 403 (404 for a workflow not covering it) before anything is sent.
  Skipped workflows are left out of the time and nobody-can-approve checks; the rehearsal and
  the merge drop them from `approvedActs(coverage, skipped)`, so what only they cover takes the
  sender's own Publish and Unpublish. `startWorkspace` records the skipped parts and asks nobody
  for them; with every part skipped it is complete and merges at once. `decide` merges once
  every part is approved or skipped; `mergeApproved` passes the skipped workflows to the merge.
- **Main.** `createDocumentOperations` takes `skipInMain`; `coveredRefusal` asks it for people
  and the command line. The refusal carries `covered.maySkip`; a write whose actor has
  `withoutApproval` (`userActor`/`operatorActor`/`commandActor` option, the Management API's
  `Crombolo-Without-Approval: true` header) goes ahead where every covering workflow lets them
  skip it, noting the workflows on the actor, else is refused in the rule's words. Only making,
  saving, publishing, scheduling and taking down: moving, copying, sorting and deleting answer
  the usual covered refusal.
- **The record.** On the send, `Skipped approval` per workflow (*Skipped "<workflow>" for
  "<workspace>"*) and `Sent for approval` naming only those asked; with all skipped, the merge is
  `Merged` (*… through "<workflow>" (skipped by <name>)*) rather than `Merged on approval`. A
  write to Main: the event's audit entry says *Skipped "<workflow>"* (`auditEntryFor`), and
  `recordSkipped` (`content-events.ts`) puts each workflow with `skippedBy` on the person's newest
  change holding the page (`ChangeRepository.skippedOn`).
- **Back office.** The send view (`workspace-request.js`, words in `workspace-request-model.js`:
  `SKIP_LABEL`, `SKIPPED_LABEL`, `sendLabel`) shows *Skip this approval* where `maySkip`, unticked;
  ticked, the row shows *Skipped* and the check runs again with `skip`; with every workflow
  skipped *Send* reads *Merge*, and after it the workspace's own view opens. The waiting panel's
  *Skipped* row (668's `partRow`) now has parts to show. Main's prompt (`covered-prompt.js`,
  `covered-prompt-model.js`) offers *Publish without approval* where the refusal says `maySkip`;
  it sends the copy again with the header, and the publish of a Save and publish after it.
- **Command line.** `workspace send --without-approval <workflow>…` (repeatable; `--dry-run`
  names those skipped and says *would be merged* when all are); `--without-approval` on
  `content new|update|publish|unpublish|unschedule` and `content block add|update|remove|move`.
  The lines of a request whose every workflow was skipped say *merged*, not *approved and merged*.
- **Tests.** `tests/workflow-skip.test.ts` (the default, `upgrade check`'s list, the earlier
  hash and its resync, the rule; on the database under test: a workflow whose file says nothing,
  one skipped beside one that runs and the record, all skipped merging at once, each refusal,
  Main's prompt answer and header and their record and refusals), `tests/workflow-skip-cli.test.ts`,
  `tests/covered-prompt.test.ts` and `tests/workspace-backoffice.test.ts` (the models). Browser:
  `tests/browser/covered-prompt.browser.ts` and `tests/browser/workspace-send.browser.ts`, written
  and not run. Postgres runs in CI.

### Decisions taken (maintainer away)

1. The skip in Main covers making, saving, publishing, scheduling and taking down, as *Publish
   without approval* "saves or publishes onto Main"; moving, copying, sorting and deleting a
   covered page stay in a workspace. Rollback and a branch publish stay refused (669).
2. In Main every workflow covering the write must let the person skip it; one that does not
   refuses the whole write, in its words.
3. A command line with nobody signed in, and a sign-in through a provider (367), never skip:
   neither holds a publisher's own right to publish. An administrator may always, where the
   workflow allows it.
4. The skip asks for Publish on the pages the workflow covers; a take-down the workflow covers
   then needs the sender's own Unpublish, checked by the rehearsal, since a skipped workflow
   approves nothing.
5. `--skip-approval` is left as it was (the per-page engine's, still not past 669's gate);
   `--without-approval` is the new flag. Story 672 adds `--reason` beside it.
6. With every workflow skipped the send still makes a request, ended `merged` with its parts
   `skipped`, so the record and the request's history show the skip.
7. An upgraded site whose stored schema hash was taken with the old default keeps it
   (`hashBySkipBefore`), and its workflows are synced then, so production starts without a new
   version and the gate reads the new default.
8. Every workflow file written by the designer or the command line states `publishersMaySkip`,
   `false` included, so the upgrade's list only ever names files written before.

### Words beyond the approved ones

- Refusals: `"<workflow>" does not let publishers skip it.`, `"<workflow>" covers more than
  pages, so it cannot be skipped.`, `Skipping "<workflow>" needs someone signed in who may publish
  every page it covers.`, `A sign-in through a provider never skips a workflow.`, and
  `No workflow called "<x>" covers this workspace.` (664's words, now for a skip too).
- Audit: `Skipped approval`, `Skipped "<workflow>" for "<workspace>"`, `Merged`, `Skipped
  "<workflow>"`.
- *Merge* on the send view's button, from the board.
- Command line: the flags' summaries, `would be merged`, `<workflow>  skipped`, `merged`, and
  `upgrade check`'s `workflow  "<name>" (<file>) does not say publishersMaySkip, so publishers no
  longer skip it`.

### Differences from the board

- Umbraco's look. In Main's prompt *Publish without approval* is the dialog's danger action
  beside *Cancel* and *Create workspace*, not a separate row under a rule.
