# 1243 — `workspace pull` and `workspace push` say without `--yes` what they would do

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As someone who moves a workspace between two sites, I want `crombolo workspace pull` and `crombolo workspace push` without `--yes` to say all that they would do, so that adding `--yes` doesn't surprise me.

## Context

Found 2026-12-31 while `1238` was built, by reading the two commands. Neither has been run to show it.

| Without `--yes` | What it leaves out |
|---|---|
| The first `workspace pull` of a workspace | It checks nothing here. It says "would bring …" even where the pull would be refused: a workspace of that name is open here already, say, or this site lacks a type that a page needs. |
| The first `workspace push` to a site | That site answers the check with the conflicts it would ask to have settled. The command doesn't print them, and its JSON has `conflicts: []`. With `--yes` they are listed, and the command ends with `conflicts_found` (22). |

A pull or a push after the first, to the workspace it is linked to, checks and says what it finds. `1238` made a first push that would be refused say so.

## Plan

1. Failing tests, between two sites in folders: a first pull that would be refused for a taken name and for a missing type, and a first push whose page has changed on the other site.
2. The first pull asks its own site to check the change, as the push asks the other one.
3. Both print the conflicts as a later push or pull does, and have them in the JSON.

To settle when it is started: whether a first push or pull that finds conflicts ends without `--yes` as success, as a later one does, or as `conflicts_found`.

**Commands.** `crombolo workspace pull` and `crombolo workspace push` are the ones changed. No operation is added.

## Acceptance criteria

- [ ] A first pull without `--yes` that would be refused says why and that nothing was brought, and ends as `refused` (8). It doesn't say what it would bring.
- [ ] A first push without `--yes` lists each conflict it would ask to have settled, and so does a first pull. `-o json` has them.
- [ ] Neither writes anything on either site.
- [ ] A first push or pull that nothing stands in the way of says what it says now.
- [ ] The tests fail before the change, and the release notes have it.
