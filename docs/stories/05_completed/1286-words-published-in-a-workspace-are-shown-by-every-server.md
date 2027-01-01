# 1286 — Words published in a workspace are shown by every server

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who hosts a site on more than one server, I want dictionary words published in a workspace to be shown by all of them, so that visitors read the same words whichever server answers.

## Context

Found 2027-01-01 while `1119` was built. Publishing a workspace that changes only dictionary words told no other server. The one that published showed the new words at once, and the others kept the old ones.

On 0.117.1, with two servers, the second still showed the old words 45 seconds after the publish. It showed the new ones once any page was published, as did a server started afterwards. Words saved in Main reached every server. From 0.118.0 words are published from a workspace (`1119`), so each such publish would have done it.

## Plan

1. A failing test with two servers: words alone published in a workspace, then undone.
2. The publish tells every server that content changed, as saving a word in Main does.

**Commands.** None is added: `crombolo workspace publish` goes through the same route. **Operations.** None is added, and what a publish writes is unchanged. The pairs and sequences of `938` run one server, so they can't show it.

## Acceptance criteria

- [x] Words published in a workspace, with nothing else in it, are shown by every server.
- [x] So is the undo of that publish.
- [x] The checkpoint of published content moves with the publish, and not with a save in the workspace.
- [x] The test fails before the change.

## Implementation

**The failing test first,** `tests/dictionary-on-every-server.test.ts`: the second server read *Hello* after *Good morning* was published.

A publish writes the dictionary's rows in `packages/server/src/workspace-schema.ts`, and now adds the instruction in the same transaction, so no server hears of words that were not published.

**The other settings kept in the database need none.** The search settings are read again after a short time, and a change to them has its own instruction. Synonyms and rows are read from the database each time. Only the dictionary's words are in the pages that each server holds.
