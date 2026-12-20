# Approvals: a workspace goes through a workflow as one piece of work

**Status:** accepted · **Date:** 2026-12-18 · **Decided:** 2026-12-19

Send a workspace for approval, not each of its pages. The approver sees the workspace's whole
change in one Inbox item, with its preview and its difference from Main; the last approval merges
it, and what it publishes and takes down happens in that merge. A covered change cannot be saved
onto Main: saving one there asks for a workspace, so there is one way through. This is 1.0 work:
release 1.0 (story `624`) waits on it.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>.

## The problem

A workflow covers pages: by the branch root above them, else by their content type
([`workflows.md`](../workflows.md), "What it covers"). Each covered page goes through it alone.

Workspaces arrived later and meet the workflow only at the end. A merge saves each covered page in
Main as a draft and sends its publish or take-down for approval once the merge commits
([`workspaces.md`](../workspaces.md), "Merging"). So:

- **A workspace of ten covered pages is ten requests,** each approved, sent back or scheduled on
  its own. The approver never sees the work as the editor made it, and can approve half of it.
- **Approval comes after the merge.** The workspace is already closed; a page sent back has nowhere
  to go but Main's draft, and the next edit to it in Main mixes with what was sent.
- **What is not a page is not asked about.** Media, the Library, components, types, forms and
  settings in the same workspace merge without approval, while the page that uses them waits.
- **Main holds drafts nobody owns** between the merge and each approval, which a later workspace
  meets as Main's own changes.
- **An own workspace** (`CROMBOLO_WORKSPACES_REQUIRED`, story `397`) merges one page at a time
  as it is published, so the same holds there page by page.
- **Outside a workspace** a covered page is changed in Main directly, by the back office, the
  command line, a remote call or a schedule, each path checking the workflow for itself.

## What was decided

### A workspace is sent, whole

- **A workspace is sent for approval,** from the workspace bar, the command line
  (`crombolo workspace send`) or the remote protocol. Sending checks the merge as a rehearsal does:
  a conflict or a finding not accepted refuses it, naming what to settle, as a merge would.
- **Once sent it is read only** to everyone until it is decided, withdrawn by its sender, or sent
  back. Withdrawing reopens it as it was.
- **One request, one Inbox item.** The approver sees who sent it and their note, the workspace's
  own site to look round, and its difference from Main as the merge view shows it today: pages
  with their fields, media, components, types, settings, findings. Comments on its pages are in it.
- **A time** on the request publishes later: the merge happens at the last approval, and the pages
  it publishes or takes down are scheduled for that time (story `029`); changes that are not pages
  go live at the merge. Decided 2026-12-19, planning story `664`.
- **A workspace no workflow covers** merges as it does now.

### Every covering workflow approves (decision 1)

- **Each workflow that covers anything in the workspace runs,** side by side, with its own stages
  and approvers.
- **The workspace merges when every one has approved** or been skipped (below). Any one sending it
  back sends the whole workspace back.

### A workflow can cover more than pages (decision 2)

- **A workflow can also cover a kind of thing:** media, the Library, types and code, settings.
- **A workspace changing a covered kind needs that workflow's approval,** even with no page in it.
- **What no workflow covers rides along:** it is shown to the approvers of what is covered, and
  asks for nobody of its own.

### Approved whole, marked item by item (decision 3)

- **No part approval.** A workspace is approved whole or sent back whole.
- **The request view shows which changes each workflow covers,** so an approver sees what is
  theirs to decide and what is there beside it.
- **An approver may mark each item accepted or rejected,** in the request or while looking round
  the workspace, where the tree carries the marks. Marking is not required to approve. Any
  rejection sends the whole workspace back, and the marks, each with its optional note, are what
  its owner is told: in the workspace's list of changes, in its tree, and on the page itself.
- **Another workflow's items are shown** with that workflow's state, and cannot be marked.
- **Marks carry to the next round.** An accepted item nobody touched stays accepted when the
  workspace is sent again; one edited since is shown as *Changed since* beside its old mark.
- **A rejected take-down** is undone in the workspace with Undo change (story `677`,
  `crombolo workspace undo`), as any rejected item is.
- **Sending back reopens it** to its owner in one piece. A stage that sends back to an earlier
  stage keeps it read only.

### Main may move while a request waits (decision 4)

- **Nothing in Main is held** for a waiting request.
- **The merge is rehearsed again as the last approval comes.** A new conflict or finding sends the
  workspace back to its owner, naming it.

### A covered change is made in a workspace (decision 5)

- **People work in Main by default.** Story `397`'s mode goes: `CROMBOLO_WORKSPACES_REQUIRED`
  and the unnamed workspace of one's own are removed. At the upgrade each person's own workspace
  becomes a named workspace of theirs, and `crombolo upgrade check` names the setting to remove.
- **A covered change cannot be saved or published onto Main.** Save or Publish there asks for a
  new named workspace; the unsaved change is saved into it and the person is switched to it.
- **A change no workflow covers** saves to Main as it does today.
- **The command line, the remote protocol and API clients are refused** on a covered change in
  Main, naming the workflow. `--workspace <name>` makes or uses that workspace, and `crombolo
  workspace send` sends it. `--for-approval` is retired.
- **There is no per-page request any more,** so `367`, `369` and `488` (nothing skips a workflow)
  hold by construction.
- **Requests waiting or scheduled at the upgrade finish as they are,** by the old rules, until
  none are left; `crombolo upgrade check` lists them. The old path goes at 1.0 (story `619`).

### Approval stands in for Publish (decision 6)

- **Anyone working in the workspace may send it:** its owner, a member, someone in a group it is
  shared with.
- **The sender needs each change's own permission,** as a merge asks today (story `650`), except
  publishing and unpublishing, which the approval grants.
- **Checked as it is sent,** so a refusal comes before any approver's time is spent.

### Skipping a workflow (decision 7)

Two ways, and neither happens unless someone asks for it, each time.

- **A publisher's skip, per workflow.**
  - A workflow allows it only when `publishersMaySkip: true` is written in it. **The setting's
    default becomes off:** a breaking change, with no fix that keeps the old value. A workflow
    whose file does not state it stops being skippable at the upgrade; `crombolo upgrade check`
    lists those workflows and changes nothing.
  - Where it is allowed, a sender holding Publish on every page that workflow covers in the
    workspace may skip that workflow alone. Every other covering workflow still runs.
  - **The skip is chosen, never assumed.** Sending asks every covering workflow unless the sender
    ticks *Skip this approval* for one; in Main the prompt for a workspace offers *Publish
    without approval* beside it; the command line takes `--without-approval`.
  - A workflow covering a kind that is not pages has no publisher's skip: Publish does not apply.
  - Each skip is recorded on the change, with who chose it.
- **An administrator's break-glass, for all of it.**
  - Only an administrator, with a reason they type: on a waiting workspace, in Main's prompt, or
    with `--without-approval --reason` on the command line.
  - The merge is recorded in the audit log and on the change as merged without approval, with who
    and why, and each skipped workflow's approvers are told.
  - A site can turn it off.

### Comments in a review

- **Comments sit beside the rejection's note:** the note says why an item was rejected; page
  comments ([`comments.md`](../comments.md)) are the conversation, in their panel beside the
  page, one thread with one reply field.
- **Approvers take part in a workspace's comments** from when it is sent until it merges or is
  discarded, after it is sent back too. Comments stay open while the workspace is read only.
- **The request and the workspace's list count each page's comments.**
- **An open thread blocks nothing.** A merge closes the threads still open; it no longer names
  them to be accepted (`open-comments` goes).

### Workflows are set in Settings, in Main

- **Workflows leave workspaces.** A workspace cannot change the workflow that judges it: they are
  edited only in Main, take effect at once, and a waiting workspace is judged by Main's workflows
  as they are when each decision is made.
- **A card in Settings, *Workflows*,** opens them. They stay files in `components/workflows/`, so
  they deploy with the code, travel in bundles and are read only where code is locked.
- **Settings to read, Code as well to change.** Without Code the screen is read only and says
  "You don't have permissions to edit this page". The group editor lists workflows under Code,
  no longer under Types and forms.

## Alternatives considered

- **Keep requests per page, grouped in the Inbox by the workspace they came from.** Cheap, and
  the approver sees the set together. It keeps every problem above but the Inbox's length: approval
  still follows the merge, pages can be half approved, and nothing else in the workspace is asked
  about.
- **Approve before the merge but still per page.** The workspace stays open until every covered
  page is approved, then merges. Approval comes first, but a workspace can sit half approved, and
  a page approved early can still change before the merge.
- **A workflow of its own for workspaces,** chosen per site, with per-page workflows left as they
  are for direct edits. Two kinds of workflow to explain and two ways through.
- **A direct edit as a hidden workspace of one page.** Familiar to editors, but the largest build,
  and a change of several pages made directly still arrives as several requests. Requiring
  workspaces was chosen instead.
- **Only administrators skip.** One exception with one trail, but a site whose publishers publish
  directly today loses that. The per-workflow skip was kept, off unless written and chosen each
  time.
- **Workspaces required wherever a workflow is,** everyone in a workspace of their own. Decided
  first, then replaced: people stay in Main and are asked for a named workspace only when a change
  is covered.
- **Workflows as a setting in the database.** Editable where code is locked, but they would lose
  their history, stop deploying with the code and need a migration of every file.

## Pros and cons

**For:**

- The approver sees the work as it was made, in one place, and approves all of it or none, as the
  merge already is.
- Approval comes before anything reaches Main, so Main never holds a draft waiting on someone.
- What a page depends on (its media, its component, a new type) is approved with it, and a
  workflow can ask for those on their own.
- One way through for every path.

**Against:**

- A large workspace is a large review, and one problem in it sends all of it back.
- A request waits on Main: Main can change while it waits, and the request is checked again at
  the end.
- A quick fix to one covered page is a named workspace of one page.
- Every request in flight at the upgrade, and every tool that sends a page for approval, changes.

## Still to settle, as the stories are planned

1. **What else carries over:** a locked site taking what a workflow let through where it was made
   (story `598`), now per change; webhooks for approvals (story `441`), per workspace with its
   pages listed; "a stage nobody can approve" (story `229`), checked as a workspace is sent; the
   command line (story `240`), `approvals approve|send-back <workspace>`.
2. **How a workflow names the kinds it covers** in its file.
3. **Story `656`'s rule** (a merge asks each covered page's workflow before writing) stands until
   this lands, then goes.

## Outline of the work

The stories are in [`../stories/README.md`](../stories/README.md), Epic S.
