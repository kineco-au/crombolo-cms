# 1325 — Taking back a published change is called Revert

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.118.0 (provisional)
**Depends on:** 1119

## Story

As an editor, I want undoing my last step in a workspace and taking back something that is live to have different names, so that I know which of the two I am about to do.

## Context

Asked for by the maintainer, 2027-01-01: "maybe we need to rename the publish undo so it doesn't collide" with the undo of `1324`.

**In the code today,** by reading:

- The back office says *Undo*, *Undo now*, *Undone* and *Undone by* of a published change. In a workspace it says *Undo change* of something else: one item put back as Main has it.
- The command line already has it: `crombolo revert` takes back a published change, and `crombolo workspace undo` is the workspace's.
- Since `1119` a revert is itself a change that is published, as git's is.

## Plan

1. In the back office, the emails and the notices: *Revert*, *Revert now*, *Reverted*, *Reverted by*, "Revert of …". *Undo change* in a workspace stays until `1324` renames it.
2. In the guides, the walkthroughs in both languages, and the docs.
3. **What programs read stays:** field names and states such as `undone`, `undoes` and `undoneBy`, and webhook names.
4. Names already kept with a change ("Undo of …") stay as they were written.

**Why 0.118.0 is proposed:** `1125`'s release notes, guides and walkthroughs speak of undoing a published change and wait for approval now. Renamed later, they are written and translated twice.

## To decide

1. The release: 0.118.0 with `1125` (recommended), or 0.119.0 with `1324`.

## Acceptance criteria

- [ ] No screen, email or notice says *Undo* of a published change. A test reads the back office's words for it.
- [ ] `crombolo revert` and its help say *revert* throughout. The commands, their flags, their exit codes and their JSON are as they were.
- [ ] The API, the webhooks and what an extension reads are as they were.
- [ ] The guides, the walkthroughs in both languages and the docs say *revert* of a published change, in words approved by the maintainer.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
- [ ] The release notes say that *Undo* is now *Revert*.
