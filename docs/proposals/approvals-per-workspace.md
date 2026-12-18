# Approvals: a workspace goes through a workflow as one piece of work

**Status:** proposed · **Date:** 2026-12-18

Send a workspace for approval, not each of its pages. The approver sees the workspace's whole
change in one Inbox item, with its preview and its difference from Main; the last stage's approval
merges it, and what it publishes and takes down happens in that merge. Every other way a covered
page is published becomes a workspace of one page sent the same way, so there is one way through.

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

## The proposal

- **A workspace is sent for approval,** from the workspace bar, the command line
  (`crombolo workspace send`) or the remote protocol. Sending checks the merge as a rehearsal does:
  a conflict or a finding not accepted refuses it, naming what to settle, as a merge would.
- **Once sent it is read only** to everyone until it is decided, withdrawn by its sender, or sent
  back. Withdrawing reopens it as it was.
- **One request, one Inbox item.** The approver sees who sent it and their note, the workspace's
  own site to look round, and its difference from Main as the merge view shows it today: pages
  with their fields, media, components, types, settings, findings. Comments on its pages are in it.
- **Which workflow** (decision 1) is found from the pages it publishes, takes down, moves or
  deletes, by the rules a page uses today.
- **The last approval merges it.** Its publishes and take-downs happen in that merge, through
  Main's writes, as an approved page's do now. Nothing is left in Main as a draft waiting for a
  second round, and the passed-on changes (stories `413`, `593`) are the merge's.
- **Sending back reopens it** to its owner with the approver's note, in one piece. A stage that
  sends back to an earlier stage keeps it read only.
- **A time** on the request schedules the merge, not each page (story `029`'s rules, per
  workspace).
- **A workspace no workflow covers** merges as it does now.
- **Every other way** a covered page is published or taken down, a direct edit in Main, the
  command line's `--for-approval`, a remote call, a scheduled change, becomes a workspace holding
  that page alone, sent at once (decision 4).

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

## Pros and cons

**For:**

- The approver sees the work as it was made, in one place, and approves all of it or none, as the
  merge already is.
- Approval comes before anything reaches Main, so Main never holds a draft waiting on someone.
- What a page depends on (its media, its component, a new type) is approved with it.
- One way through for every path, so `367`, `369` and `488` (nothing skips a workflow) hold by
  construction.

**Against:**

- A large workspace is a large review, and one problem in it sends all of it back.
- A request waits on Main: Main can change while it waits, and the request must be re-checked
  (decision 3).
- Every request in flight at the upgrade, and every tool that sends a page for approval, changes
  (decision 5).
- The workspace becomes the unit even on a site that never opens one: a quick fix to one page is
  a workspace of one, which the person should not need to see.

## Recommendation

Requests per workspace, with every workflow that covers any of its pages approving side by side,
and no part approval: it keeps the workflows a site has drawn meaningful, keeps the merge's
all-or-nothing rule, and gives the approver the whole change. Every direct path becomes a workspace
of one page, sent for the person without their seeing it as a workspace.

## Open decisions (to be confirmed)

1. **Which workflow, when a workspace's pages fall under several.**
   - Each covering workflow runs, side by side; the workspace merges when all have approved, and
     any one sending back sends it back. (Recommended.)
   - One graph made of all their stages, each stage once, in an order the site sets.
   - One workflow for workspaces, set per site; per-page workflows retired.
   And whether what is not a page (media, components, types, settings) brings a workflow of its
   own, or rides with the pages it changes.
2. **Part approval.** None: the workspace is approved whole or sent back whole. (Recommended.) Or
   an approver may take some pages, which splits the workspace into the approved part, merged, and
   the rest, sent back.
3. **Main changing while a request waits.**
   - The merge is checked again as the last stage approves; a new conflict or finding sends it back
     naming it. (Recommended.)
   - Main is held for the request's pages until it is decided.
   - Each stage sees the difference against Main as it is now, and is asked again if it changed.
4. **What still goes per page.** Whether direct edits in Main, `--for-approval`, remote calls and
   a schedule each become a workspace of one page (recommended), or keep per-page requests beside
   the workspace's, as two ways through.
5. **What carries over, and how:**
   - requests waiting or scheduled at the upgrade: finished per page as they are, or each made a
     workspace of one;
   - a locked site taking what a workflow let through where it was made (story `598`), now per
     change rather than per page;
   - webhooks for approvals (story `441`): per workspace, with its pages listed;
   - "a stage nobody can approve" (story `229`), checked as a workspace is sent;
   - the command line (story `240`): `approvals approve|send-back <workspace>`, and `<page>` for a
     workspace of one;
   - an own workspace (story `397`): publishing a covered page sends that work, all of it or the page
     alone.
6. **Who may send.** Anyone who may merge it today (`Crombolo.Workspace.Merge` and each change's
   verbs), or anyone who may edit in it, the merge then done as the approver.

## Outline of the work

Stories to be cut once the decisions are taken, roughly:

1. **A request per workspace:** sending, read only while sent, withdraw, send back; the workflow
   found from its pages; the last approval merges; a time schedules the merge. Data: a request
   names a workspace rather than a page, with a migration for requests in flight.
2. **The Inbox and the request view:** one item per workspace, its preview and its difference from
   Main, the decision buttons; the workspace bar's Send for approval and its state while sent.
3. **One way through:** direct edits, `--for-approval`, remote calls and schedules as a workspace of
   one page; an own workspace's publish.
4. **What carries over:** passed-on changes, locked sites, webhooks, stages nobody can approve.
5. **The command line and the remote protocol:** `workspace send`, `approvals` per workspace, the
   remote's request routes.
6. **Docs:** `workflows.md`, `workspaces.md`, `changes.md`, `webhooks.md`, and the release notes'
   upgrade notes for sites with requests waiting.

New interface (the request view, the workspace bar while sent) is drawn on a design board before the
stories are planned.
