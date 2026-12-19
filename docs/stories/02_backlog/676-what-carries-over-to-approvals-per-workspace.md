# 676 — What carries over to approvals per workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 664, 669

## Story

As someone relying on what approvals already do, I want webhooks, locked sites and the checks on a
workflow to work per workspace, so that nothing I set up stops when requests change shape.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Stories `229`, `240`, `441` and `598` were built on a request per page.

## Acceptance criteria

- [ ] **Webhooks for approvals** (`441`) fire per workspace request, for sent, approved, sent
      back, withdrawn, skipped and merged without approval, each listing the workspace, its
      workflows and its pages. The per-page events fire only for requests left from before.
      `docs/webhooks.md` gives the new payloads and what changed.
- [ ] **A locked site** (`598`) takes a change a workflow let through where it was made: the
      change carries which workflows approved or were skipped, and a staged change is not asked
      again for what they covered.
- [ ] **A stage nobody can approve** (`229`) is checked as a workspace is sent, naming the stage,
      and reported by `crombolo workflows check`.
- [ ] **The approvals commands** (`240`) take a workspace wherever they took a page; a page is
      accepted only for a request left from before.
- [ ] **The MCP tools** (`643`) list the new commands, each with its verb decided.
- [ ] `docs/workflows.md`, `docs/workspaces.md`, `docs/changes.md`, `docs/webhooks.md` and
      `docs/permissions.md` describe approvals per workspace throughout, with nothing left that
      describes a request per page as the way it works.
- [ ] Tests on both databases for each of the four; release notes, with what an integration
      reading approval webhooks must change.
