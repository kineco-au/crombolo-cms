# 1123 — The rules for a draft in Main are taken out

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119, 1121, 1122

## Story

As a developer, I want the code and the tests that ask what a draft in Main means to be gone, so that the rules of where an item is are written once, without a state the site no longer has.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Stories 899, 926, 969, 981, 1044, 1061 and 1075 each mended a meeting of a draft in Main with a workspace. With `1119` and `1121` Main has no draft, and what was built for one has nothing to do:

- `publishes-shared-draft`, and what is agreed to at a publish because of it.
- The draft's part of what is in the way of a scheduled workspace (story 817).
- Two of the four states of a page that story 926 set out.

## Acceptance criteria

- [ ] The story lists, before anything is removed, each rule, answer and test that exists for a draft in Main, from the code and not from this context.
- [ ] Each is taken out, with the texts people saw for it. `tests/answers*.test.ts` and `tests/kept-texts*.test.ts` pass, and say why a text went.
- [ ] `expectUndamaged` fails where Main holds a draft, so that every operations test holds the site to it.
- [ ] A test removed is listed with why. One that tried something still true is rewritten for a workspace, not removed.
- [ ] `docs/workspaces.md` and `docs/changes.md` say what holds now, and no longer what a draft in Main does.
- [ ] `1087` is written after this, from the rules that are left.
- [ ] Tested on SQLite and Postgres.
- [ ] No new `crombolo` command: it takes rules away. No operation added, so nothing joins the pairs and sequences of `938` beyond what `1124` moves.
- [ ] Release notes.
