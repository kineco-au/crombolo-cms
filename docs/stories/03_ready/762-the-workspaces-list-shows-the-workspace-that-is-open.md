# 762 — The workspaces list shows the workspace that is open

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S
**Depends on:** none

## Story

As someone with many workspaces, I want the list beside a workspace to be at the one I have open, so
that I can see where I am.

## Context

Found fixing a browser test for 0.108.0, 2026-12-23. The list on the Workspaces page shows ten at a
time. A workspace opened by a link, or from an approval, may be on a later page of it: the list stays
at its first page and nothing in it is marked.

## Acceptance criteria

- [ ] Opening a workspace by its address shows the page of the list it is on, with it marked, in *Mine*
      or *All* as it needs.
- [ ] Turning the list's pages leaves the workspace open.
- [ ] No command: it is where a list is.
- [ ] A browser test with more workspaces than a page; the release notes.
