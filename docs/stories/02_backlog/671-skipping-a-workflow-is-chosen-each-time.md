# 671 — Skipping a workflow is chosen each time

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 668, 669

## Story

As a publisher a workflow trusts, I want to skip its approval only when I say so, so that my work
is reviewed unless I decide otherwise.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 2, 3 and 10.

Today `publishersMaySkip` is `true` unless a workflow's file says otherwise, and a person with
Publish then publishes directly without being asked.

## Decisions

- **Off unless written.** `publishersMaySkip` defaults to `false`. A breaking change, with no
  fix that keeps the old value: a workflow whose file does not state it stops being skippable.
- **Per workflow.** Where it is on, a sender holding Publish on every page that workflow covers in
  the workspace may skip that workflow alone; every other covering workflow still runs.
- **Chosen, never assumed.** *Skip this approval* on the send dialog, unticked; *Publish without
  approval* in Main's prompt; `--without-approval` on the command line.
- **Not for kinds.** A workflow covering something that is not pages has no publisher's skip.
- **Words, approved:** "Skip this approval", "Skipped", "Publish without approval".

## Acceptance criteria

- [ ] The default is `false` in the schema, the built-in pattern and `crombolo workflows new`;
      `crombolo upgrade check` lists each workflow that does not state it, and changes nothing.
- [ ] The send dialog offers the skip only for a workflow that allows it and whose pages the
      sender may all publish; the server refuses a skip anyone else asks for.
- [ ] A workspace whose workflows are all skipped merges at once, by the sender's own permissions,
      Publish included.
- [ ] Main's prompt offers *Publish without approval* to the same people, and it saves or
      publishes onto Main.
- [ ] Each skip is recorded on the change and in the audit log, with who chose it, and shown as
      Skipped on the request and the waiting panel.
- [ ] `crombolo workspace send --without-approval <workflow>…` and `--without-approval` on the
      commands that change content; refused, naming why, where the skip is not allowed.
- [ ] Tests on both databases: the default; one workflow skipped beside one that runs; a skip
      refused; the record.
- [ ] `docs/workflows.md`; release notes, under breaking changes, with the upgrade note.
