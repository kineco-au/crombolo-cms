# 1184 — The workspace a request names is looked up in one place

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1091, 1196

## Story

As an approver, I want to see the history of a page I can see, so that I can judge what I am asked to approve.

## Context

Item 13 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). The workspace a request names is looked up in six places, which differ on approvers who aren't members. An approver's History tab says there is no such workspace.

With `1091`, which has every route say what it asks of the person: this is the part of it about which workspace, and for whom.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. The six places and what each asks: member, approver, holder of a share link, administrator. A table here.
2. One `workspaceOf(request, asks)`, where `asks` is one of: read, change, approve.
3. The six call it. Who may read is decided once, in the table, and shown to the maintainer where it lets someone in who is kept out today.

## Acceptance criteria

- [ ] Every route finds its workspace through one function, and a test fails where another reads the header or the query itself.
- [ ] An approver who is not a member reads the history, the comparison and the comments of what they are asked to approve, and nothing else of the workspace.
- [ ] Nobody reads a workspace they couldn't before, other than as the table decides.
- [ ] `crombolo content history --workspace` answers the same for the same person.
- [ ] No new command and no operation added.
- [ ] Release notes, with what people would notice.
