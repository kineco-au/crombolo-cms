# 703 — Where Main takes changes only by a merge, a publish no workflow covers can go to Main in one step

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** next
**Depends on:** 669, 696, 702

## Story

As an editor on a site whose Main takes changes only by a merge, I want to publish a page that no
workflow covers straight into Main from the prompt that asks for a workspace, so that a one-page
fix takes one step, not a name, a save into a workspace, then finding the workspace and merging it.

## Context

With `mainMergeOnly` (the merge-only setting), Save or Publish in Main opens 669's prompt ("Main
takes changes only by a merge"). Its only way forward is *Create workspace*: the change is held in
a new named workspace, and the tab switches to it. Getting it into Main then takes a separate
merge. For one page no workflow covers, the person could merge it themselves at once (650), so the
extra steps add nothing. The change still goes through a workspace and a merge, and is recorded as
one.

Asked for by another session. Still to settle with the maintainer before it is built:

- **A design board** for the prompt with the second action and the merge choices in it, and the
  words (*Publish to Main* is the asking session's suggestion).
- **What "sends the request there" means** for a change nothing covers: as written it reads as the
  merge alone (nothing is sent for approval).

## Proposed

- **A second action in the prompt, *Publish to Main*,** shown only where the person may merge and
  no workflow covers anything in the change (the same test as a direct merge). It opens a
  workspace named as *Create workspace* would name it, saves the change there, and merges it at
  once as that person. The tab stays in Main.
- **Merge choices asked there:** where any are declared (696, 702), the prompt shows them as the
  merge view does, at their defaults, and the merge records them.
- **Covered, or not theirs to merge:** the prompt is as today. *Create workspace* stays, and a
  covered change still goes for approval.
- The workspace and merge are recorded exactly as if made by hand: the change, the audit log's
  merge entry, `Crombolo.WorkspaceMerged`.
- A merge that fails (a conflict, a refusal) leaves the change in its workspace and switches the
  tab there, saying why.
- The command line already does this in two steps (`workspace open`, `workspace merge`); a
  one-step command is to be decided with the maintainer, or the reason it needs none stated.

## Acceptance criteria

- [ ] On a merge-only Main, publishing an uncovered page from the prompt's *Publish to Main* puts
      it in Main as a merge, by that person, with any declared choices recorded.
- [ ] The action isn't offered where a workflow covers the change or the person may not merge it.
- [ ] A failed merge leaves the change in its workspace, the tab switched there, with the reason
      shown.
- [ ] Nothing changes on a site whose Main is not merge-only.
- [ ] Tests (the prompt's model and a browser journey), docs (`docs/workspaces.md`, "Main takes
      changes only by a merge"), release notes.
