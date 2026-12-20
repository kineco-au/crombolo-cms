# 672 — An administrator merges without approval, with a reason

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 671

## Story

As an administrator in an emergency, I want to merge without waiting for approval and leave a
record of why, so that a workflow never stops an urgent fix and never gets bypassed quietly.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 3, 5 and 10.

## Decisions

- **Only an administrator,** and only with a reason they type.
- **Where:** on a waiting workspace, in Main's prompt, and on the command line.
- **The trail:** the audit log and the change both say merged without approval, who and why; each
  skipped workflow's approvers are told, in their Inbox and by e-mail where they have it on.
- **A site can turn it off.**
- **Words, approved:** "Publish without approval", "Not approved", "Reason".

**Decided 2026-12-19:** on unless a site turns it off.

## Acceptance criteria

- [x] *Publish without approval* is shown to administrators only, on a waiting workspace and in
      Main's prompt; the dialog lists the workflows not yet approved and stays disabled until a
      reason is typed. The server refuses an empty reason and anyone who is not an administrator.
- [x] The merge rehearses as any other and is refused by a conflict or a finding not accepted.
- [x] The change and the audit log carry the reason; the workspace's request closes as merged
      without approval, not as approved.
- [x] Each skipped workflow's current approvers are told once.
- [x] A site setting turns it off, in `crombolo.config.ts` and its environment variable,
      documented in `docs/configuration.md`; with it off the button is not shown and the route
      refuses.
- [x] `crombolo workspace merge <workspace> --without-approval --reason <text>`, and the same two
      flags on the commands that change content in Main.
- [x] A CI rule and an API client can never break glass.
- [x] Tests on both databases: the refusals; the record; approvers told; the setting off.
- [x] `docs/workflows.md`, `docs/audit-log.md`; release notes.

## Implementation notes

- **Rule:** `withoutApprovalRefusal` / `withoutApprovalRefused` in
  `packages/server/src/without-approval.ts`, with `WITHOUT_APPROVAL_WORDS`. Allowed for an
  administrator signed in for themselves (a CLI sign-in or token included); refused, in this
  order, when the site has it off, to CI (`principal.ci`), an API client's account
  (`user_account.kind` not 0), a sign-in through a provider, anyone not an administrator, and
  an empty reason.
- **Setting:** `CROMBOLO_MERGE_WITHOUT_APPROVAL` / `mergeWithoutApproval`, default `true`
  (`settings.ts`, `config.ts`, `docs/examples/crombolo.config.ts`, tables regenerated in
  `docs/configuration.md`).
- **Workspace:** `POST workspaces/{key}/without-approval` `{ reason, accept?, rehearse? }` →
  `mergeWithoutApproval` in `workspace-requests.ts`. Works on a waiting request and on a covered
  workspace not yet sent (a request is recorded for it, ended merged). Rehearses with the
  passed-over workflows' Publish/Unpublish as any merge (refusals 403, blockers 409, *It cannot
  be merged as it is.*); merges as the administrator keeping the request's time and accepted
  findings; writes `notApproved: { by, reason }` on the change's approvals; ends the parts
  still waiting as `not-approved` (history `not-approved`, the reason its comment); the request
  is `merged` with outcome *Not approved: merged by <name>. Reason: <reason>*; audit `Merged
  without approval`. `can.mergeWithoutApproval` on the request view drives the button.
- **Main:** the actor's `withoutApproval.reason` (`Crombolo-Without-Approval-Reason`, URI
  encoded, beside `Crombolo-Without-Approval: true`; `--reason` on the command line) makes
  `coveredRefusal` ask `withoutApprovalInMain`, over the same writes the publisher's skip covers
  (`SKIPPABLE`). The covered refusal carries `mayOverride: true` for an administrator where the
  site allows it. The content event sink records `notApproved` and tells the approvers
  (`tellPassedOver`); the audit detail is *Without the approval of "<workflow>": <reason>*.
- **Told once:** `approval_notice` (migration 146 `AddApprovalNotices`, release 0.106.0),
  `ApprovalNoticeRepository.tell` skipping anyone with an unread notice for the same subject,
  by the same person for the same reason (so Save and publish tell once). Approvers are the
  members of every stage's approver groups who are people, approved and not locked out, not
  the administrator. E-mail (`tellApprovers`) only to those newly told, where the site's
  e-mail is set up. Inbox kind `not-approved` (pill *Not approved*, only for someone told),
  `POST inbox/not-approved/{id}/read`, `crombolo inbox --kind not-approved`.
- **Back office:** `askWithoutApproval` in `workspace-request.js` (a `crombolo-dialog`, `useDialogStyles()`),
  the action in the request view's bar; `covered-prompt.js` adds a *Reason* field where
  `needsReason`; `inbox-item.js` shows the notice with *Mark as read*.
- **CLI:** `workspace merge --without-approval --reason` (one workspace; asks first without
  `--yes`), `reasonFlag` on the content commands, threaded through `commandActor`.
- **Tests:** `tests/without-approval.test.ts`, `tests/without-approval-cli.test.ts`, model tests in
  `covered-prompt.test.ts`, `workspace-backoffice.test.ts`, `handover-prompt.test.ts`;
  `tests/browser/without-approval.browser.ts` written, not run.

### Decisions taken (maintainer away)

- **Sharing the button and the flags with 671:** one button, *Publish without approval*, and
  one flag, `--without-approval`; a reason is what makes it the administrator's. Without one it
  is the publisher's skip, as 671 built. In Main's prompt the *Reason* field appears only where
  the publisher's skip is not offered; where it is, 671's button works as before.
- **`--skip-approval` retired** on every content command (and `content rollback`): it fails
  with a usage error naming `--without-approval --reason <text>`. Nothing conflicted: since
  669 it only bypassed pre-669 per-page request locks. The actor's internal `skipApproval`
  stays for its remaining in-process callers.
- **In Main**, only saving and publishing are covered, as for 671; moving, copying, sorting and
  deleting stay in a workspace.
- **The CLI's merge also takes a covered workspace not yet sent;** the back office offers it on
  the waiting view only, as the board shows.
- **Who is told:** every approver in any stage of each workflow passed over; workflows already
  approved, or skipped by their sender, are not passed over. "By e-mail where it is on" is read
  as the site's e-mail being set up: there is no per-person approval e-mail setting.
- **The request's state** stays `merged` (its outcome and parts say not approved) rather than a
  new state, so everything reading merged requests is unchanged.

### Words beyond the approved ones

- Refusals: *Only an administrator publishes without approval.*, *Give a reason to publish
  without approval.*, *Publishing without approval is turned off on this site.*, *CI never
  publishes without approval.*, *An API client never publishes without approval.*, *A sign-in
  through a provider never publishes without approval.*, *It cannot be merged as it is.*
- Audit: `Merged without approval`, *Merged "<workspace>" without the approval of …:
  <reason>*, *Without the approval of "<workflow>": <reason>*, and *without the approval of* in
  the `Merge` entry. Request outcome: *Not approved: merged by <name>. Reason: <reason>*.
- E-mail: subject *Not approved: <name>*; text *<who> merged|published "<name>" without the
  approval of "<workflow>".* then *Reason: <reason>*.
- CLI: *it would merge without the approval of …: --yes merges it*, *merged without the
  approval of …*, *merged without approval*, *not approved*, the inbox line, the flags'
  summaries, *Merge one workspace at a time without approval.*, *--reason goes with
  --without-approval.*, the `--skip-approval` retirement message.
- Back office: *Cancel* in the dialog; *Mark as read* on the Inbox item.

### Differences from the board

- Built in Umbraco's look (uui), as the rest of the back office.
- In Main's prompt, *Reason* is a field in the existing prompt's form and *Publish without
  approval* its danger action, rather than a separate dialog.
- On the waiting view the action is a danger button in the view's action bar, beside Withdraw.
- In the dialog, *Cancel* comes before the action, as in the back office's other dialogs.

