# 686 — The workflow journeys are tested end to end

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** 676, 683, 684, 685, 687, 689

## Story

As the maintainer releasing approvals per workspace, I want its main journeys tested end to end
through the command line, and a site with no workflow shown to work exactly as before, so that the
release neither breaks the new path nor the sites that never set one up.

## Context

Asked 2026-12-20, before the release of stories `664`–`685`. Each story has unit and route tests;
none walks a whole journey through the real CLI as `tests/integration/*.integration.ts` do
(`docs/testing.md`, "The CLI, end to end"). Several stories changed what a site without workflows
meets (669's gate, 670's removal of the own workspace, 671's default, 674's move to Settings,
682's check on rights): each said nothing changes there, but no one test says it for all of them.

## Acceptance criteria

- [ ] `tests/integration/workflows.integration.ts`, through `crombolo` commands against a started
      site, spawned per step:
  - [ ] **Send and approve:** a workflow covering a branch; a covered change in Main refused naming
        it; the change made with `--workspace`; `workspace send`; the approver marks and approves
        (`approvals show|mark|approve`); the workspace merges and the page is published; the change
        records who approved.
  - [ ] **Send back and resend:** a rejection with a note; `workspace status` shows the mark; the
        owner changes the item and sends again; approval merges it.
  - [ ] **Two stages and two workflows:** both must approve; one sending back sends all back.
  - [ ] **A publisher's skip** where the workflow allows it, and refused where it doesn't.
  - [ ] **An administrator's merge without approval** with a reason, and refused without one.
  - [ ] **A kind:** a media workflow needing approval for a workspace of media only.
  - [ ] **Rights taken away:** a group losing a permission refused until `--new-owner`, then the
        waiting workspace's approval merging as the new owner.
  - [ ] **Import:** a bundle with a covered page left out and listed; `--skip-workflows` writes it.
- [ ] **No workflow set up** — a separate file, or a block run on a site with no workflow file,
      showing nothing new is asked: content saved, published, scheduled, moved and deleted in Main;
      a workspace merged directly (no send); `site apply` and `site import` write every page with
      nothing left out; changing a group's rights asks for no new owner; no workflow, request or
      approval line appears in `workspace status`, `inbox` or `upgrade check`.
- [ ] A review of the unit suites for the same negative case, listing in the story each feature of
      `664`–`685` and the test that shows a site without workflows unaffected, adding any missing.
- [ ] Runs in `bun run test:integration` (SQLite) and on Postgres in CI; `docs/testing.md` lists the
      new file.
