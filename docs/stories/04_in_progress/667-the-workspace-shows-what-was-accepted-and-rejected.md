# 667 — The workspace shows what was accepted and rejected

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 1.0
**Depends on:** 666

## Story

As a reviewer looking round a workspace, and as its owner once it comes back, I want every change
to carry its mark where I am working, so that neither of us works from a separate list.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 7, 8, 9 and 18.

## Decisions

- **The tree carries the marks:** accepted, rejected, and changed but not marked, told apart by
  shape as well as colour.
- **Reviewing inside the workspace:** a bar on each page the reviewer can decide, with Accept,
  Reject, Next and a count; a page under another workflow shows that workflow's state.
- **After it is sent back:** the workspace's list of changes filters by All, Rejected, Accepted and
  Not marked, each row with its workflow, mark and note; a rejected page shows who rejected it,
  when, and the note above its fields.
- **Marks carry to the next round.** An accepted item nobody touched stays accepted; one edited
  since shows *Changed since* beside its old mark.
Taken 2026-12-19, planning this story:

- **No *Keep it published*.** A rejected take-down is undone with 677's Undo change, as any
  rejected item is; `crombolo workspace undo` covers the command line.
- **Marks in `workspace status`,** not a new `workspace show`: each change with its mark, note,
  workflow and *Changed since*, in text and `-o json`.
- **The filters on 679's Changes list** are drawn as artboard 18, approved 2026-12-19: All,
  Rejected, Accepted and Not marked above the list, each row with its workflow, mark and *Changed
  since*, and a rejected item's box with who, when, the note and *Back to the request*. "None."
  shows when a filter matches nothing.

- **Words, approved:** "Not marked", "Changed since", "Back to the request", "Next", "Sent back", "Rejected", "Accepted", "None.".

## Acceptance criteria

- [ ] `workspace-marks` answers each item's review mark with its change mark, and every tree that
      marks changes shows it, with a label a screen reader says.
- [ ] "Look round its site" on a request opens the workspace with the review bar; marking there
      and in the request are the same marks.
- [ ] The workspace's changes list has the four filters and shows each row's workflow, mark, note
      and *Changed since*.
- [ ] A rejected page shows the rejection above its fields, to everyone in the workspace.
- [ ] Editing an item after it was marked sets *Changed since*; sending again keeps untouched
      accepted marks and shows the rest to the approver as changed.
- [ ] A rejected take-down offers Undo change (`677`).
- [ ] `crombolo workspace status <workspace>` lists each change with its mark, note and whether it
      changed since.
- [ ] Tests: marks across two rounds on both databases; the tree's marks; a browser test of
      reviewing inside the workspace and of the owner's list.
- [ ] `docs/workspaces.md`; release notes.
