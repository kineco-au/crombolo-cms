# 1124 — The pairs and sequences of operations do their work in workspaces

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119, 1120, 1126

## Story

As a developer, I want the tests that try operations one after another to work the way a site now does, so that the clear runs before the release try what people can do and nothing they can't.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

The pairs and sequences of `938`, with the second site of `1049`, do many of their operations straight in Main (`Main: bin About`, `Main: sort Newer`). After `1119` Main refuses them.

## Acceptance criteria

- [ ] Each operation that was done in Main is done in a workspace that is then published, by the same commands and requests a person would use.
- [ ] Two workspaces that change the same thing and are published one after the other take the place of Main and a workspace changing it, so that nothing that was tried goes untried. The story says what, if anything, can no longer happen and is dropped.
- [ ] Each kept sequence in `tests/support/operation-sequences-kept.ts` is rewritten the same way and still fails without its fix, shown for five of them, or is dropped with why.
- [ ] The number of pairs and of sequences tried is said before and after, in `docs/testing.md`.
- [ ] A random run of ten minutes on SQLite and five on Postgres, with the second site, finds nothing or each thing found is in a story.
- [ ] `1100` is run on these.
- [ ] No new `crombolo` command and no operation added: it moves those there are.
