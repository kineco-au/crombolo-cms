# 688 — Walkthroughs for approvals per workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** 683, 684, 685, 686, 687

## Story

As someone trying crombolo, I want the demo site to walk me through setting up workflows and working
with them, so that I can use approvals per workspace without reading the reference docs first.

## Context

Asked 2026-12-20, for after stories `664`–`687` and before the release. The demo site's walkthroughs
are pages under `sites/crombolo-demo/content/pages/home/walkthroughs/`. Two describe what these
stories changed and are now out of date: `editors-and-approvals.ts` (per-page requests, Publish in
Main) and `work-in-a-workspace.ts` (the workspace of one's own, removed by `670`).

## Acceptance criteria

- [ ] **Set up a workflow:** the Workflows card in Settings, creating one, what it covers (pages under
      a branch, page types, *Everything in* a kind), stages, approvers, how many must approve, where
      a send-back goes, the publisher's skip; the same with `crombolo workflows new` and
      `workflows stage add`; `workflows check`.
- [ ] **Send a workspace for approval:** a covered change in Main asking for a workspace; the
      workspace; *Send for approval* with a note and a publish time; waiting and read only;
      withdrawing; sent back, the marks and notes, Undo change, sending again; on the command line.
- [ ] **Review and approve:** the request in the Inbox, Compare and Open, marking each item, comments
      with the owner, looking round the workspace, approving or sending back; on the command line.
- [ ] **When the usual way won't do:** a publisher's skip, an administrator's publish without
      approval with a reason, imports and `--skip-workflows`, someone's rights taken away and their
      workspaces reassigned, and turning workflows off.
- [ ] `editors-and-approvals.ts` and `work-in-a-workspace.ts` rewritten or replaced so nothing
      describes per-page requests or a workspace of one's own; the walkthroughs index lists the new
      pages.
- [ ] Each step checked against the built back office and commands (the CLI steps run against a
      demo site); `bun run build:template` after; the demo's tests pass.
- [ ] The drafted copy is shown to the maintainer and approved before it is written to the site.
