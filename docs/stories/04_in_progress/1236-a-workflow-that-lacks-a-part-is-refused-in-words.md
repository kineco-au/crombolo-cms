# 1236 — A workflow that lacks a part is refused in words

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who saves an approval workflow through the back office’s address for it, I want to be told which part of it is missing, so that I can put it right, where today the site answers with a server error.

## Context

Found 2026-12-31 while the test of a workflow covering Types and code was put right. A workflow saved without `appliesTo.branches`, or with a stage that has no `next`, is answered with a server error: `Spread syntax requires ...iterable not be null or undefined`, from `packages/schema/src/setup-write.ts`, which writes a workflow as its file and takes every part to be there.

**Every way a workflow reaches it:**

| Way in | Can it lack a part? |
|---|---|
| `PUT` or `POST` of `approvals/workflows/{alias}`, and its `/preview` | Yes: the body is written as it came. The designer always sends every part, so it is a request written by hand or by a program. |
| `crombolo workflows new`, `workflows update`, `workflows stage add`, `update` and `remove` | No: each builds the workflow whole, or changes one read from its file. |
| `crombolo types export`, an upgrade that writes definitions, and the check of the types a site holds | No: they write workflows read from the database or from older files, which were checked on the way in. |

**What doesn’t reach it.** A workflow’s file, read as the site starts, saved in its Source tab, or brought by an import, is read by the strict reader. That gives a part left out its default (`next` and `appliesTo` are then empty) and names a missing alias, name or stage.

## Plan

1. A test that fails: each part left out, or given as something else, saved and previewed.
2. The parts are looked over before the file is written, by a function of what was sent, exported from its own file.

`1031` is the same question asked of every route.

**Commands.** None is added: `crombolo workflows new` and `workflows update` save a workflow already. **Operations.** None is added, and none does anything else than before.

## Acceptance criteria

- [ ] A workflow without its name, `appliesTo`, `branches`, `contentTypes` or `stages`, or with a stage without its alias, `approvers` or `next`, is answered 400 with a sentence naming what is missing. So is one that gives any of them as something else.
- [ ] Its preview answers the same, and neither writes a file.
- [ ] A part that has a default outside these may still be left out, as today.
- [ ] The tests fail before the change.

## Implementation

**The failing test first,** `tests/workflow-given.test.ts`, saves and previews each case through the site's own address. Before the change it stopped at the first workflow with no `appliesTo`: `undefined is not an object (evaluating 'w.appliesTo.branches')`, a server error. The two found first, without `branches` and without `next`, are among its cases.

- `workflowPartProblems` (`packages/schema/src/workflow-given.ts`) looks a workflow over and says what is missing. `designWorkflow` in `approvals-api.ts` asks it before the file is written, for a save and its preview.
- **What is asked for** is what the file writer needs to be there: the name, `appliesTo` with `branches` and `contentTypes`, `stages`, and a stage's alias, `approvers` and `next`. A list may be empty where it could be. `kinds` and a stage's `position` are asked about only where they are given.
- **The answer** is a 400 with `message`, a sentence for each part, and `problems` as the route's other refusals have.
- A request whose body is `null` was a server error too, and is the 400 for a workflow with no alias.

The commands and the other ways in are as the table says, by reading the code: no change was needed there.
