# Workspaces: several combined into one

**Status:** proposed · **Date:** 2026-12-24

Let several open workspaces become one, so that work begun apart is reviewed, approved and merged as a
single piece. Asked for by people who host Crombolo. Builds on *Copy to workspace…* (story `678`) and on
merging several workspaces at once (`POST /workspaces/merge`). What is said of today is from the docs
and the code, not tried.

## The problem

Three people each prepare part of a launch in a workspace of their own. What they can do with the three:

| Way | What it gives | What it lacks |
|---|---|---|
| Merge them together | All are merged or none, as one change. A field two of them changed differently is a conflict | No review as one. Where a workflow covers any of them, each is sent and approved apart, and the first approved is merged first |
| Copy or move each change into one workspace (story `678`) | One workspace, reviewed and approved whole | One item at a time. An item both changed is replaced, not settled. No record that the work was joined |
| Share one workspace from the start | One workspace | It has to be thought of first |

So "published together, or not at all" is there already where no workflow applies. What is missing is
**reviewed together**, and joining without moving item by item.

## The proposal

**Combining moves everything the chosen workspaces hold into one of them.**

- **One is kept.** The person picks which workspace the others go into. It keeps its name, its owner,
  its address and its comments. The others are closed.
- **Everything comes:** pages, media, Library items, types and code, moves, deletes, orders, schedules
  and comments.
- **Nothing half done.** It is worked out first and written in one transaction. Until it is confirmed,
  nothing has changed.

**Clashes are settled first.**

- Two workspaces that changed the same field differently clash, as they would if merged together.
- Each clash is named with both values and whose they are, and the person picks, as in settling a
  conflict with Main. Changes to different fields of a page are both kept.
- Clashes with Main are left as they are, to be settled at the merge.

**Who may see it.**

- Everyone with access to any of them has access to the result, people and groups.
- That can show a person work they could not see before, so the confirmation lists who gains access, and
  to whose work.

**What is recorded.**

- A closed workspace says "Combined into <name>", with who did it and when. It is not discarded, and is
  listed with the merged ones.
- The history still says who made each change.

**Workflows.** The result is an ordinary workspace. Each workflow that covers any of it applies when it
is sent.

**Refused, saying why:**

- one waiting for approval, which has to be withdrawn first;
- one holding a change staged from another site, or linked to one there;
- one the person is not in, or may not change;
- a workspace already merged or discarded.

**From the command line.**

```
crombolo workspace combine "Launch copy" "Launch images" --into "Launch"
crombolo workspace combine "Launch copy" --into "Launch" --dry-run
```

`--dry-run` lists what would move, each clash and who gains access. A clash is settled with a flag for
all of them, or one by one, as `workspace resolve` does. With `--profile` and `-o json`.

## How it would work

- **`workspace-copy.ts` is most of the way.** It copies a page, a file and what they need from one
  workspace to another as the person's own edits, and keeps a file's base so that its merge with Main
  still goes three ways.
- **What it does not do:** a new order, a schedule, and an item both changed, which it replaces. Each has
  to be added.
- **Who made each change** is the part to try first. An item is copied as the copier's own edit today,
  so authorship would be lost without carrying the versions over.
- **A page made in both** has a key in each, and its place may be taken. The merge of several together
  meets the same, and answers it (`broughtTogether`).
- **An event.** Listeners hear that a workspace was opened, merged or discarded (story `400`). One
  combined is none of these, so it needs its own.

## Alternatives considered

- **Move all, in *Copy to workspace…*.** A *Move everything* beside each item's *Move*. Small, and gives
  one workspace to review. It replaces what clashes, and keeps no record. A sensible first cut if the
  whole is too large.
- **Send several for approval together,** leaving them apart. The request, the workflow and its reviews
  belong to one workspace (story `664` on), so this reopens a settled design. Declined.
- **A new workspace each time,** with all the originals closed. Cleaner to explain, but it loses the
  address people were given and the comments' home. See open decision 1.
- **Leave it.** Merge together where nothing is covered, and move items where something is.

## Pros and cons

**For.**
- A launch is approved once, by people who see all of it.
- Clashes between people come out before the review, not at the merge.
- It is built mostly from parts that exist.

**Against.**
- It shows people work they had not been shown, however plainly that is said.
- It cannot be undone: a combined workspace is not pulled apart again.
- Settling clashes between two workspaces is a new screen, near the one for Main and not the same.
- How often it is needed is not known. Sharing one workspace from the start does the same for a team
  that plans to.

## Recommendation

Worth doing, after 1.0, in two cuts:

1. **Move everything** from one workspace to another, refusing where they clash and naming each clash,
   on the command line and in the back office.
2. **Combining:** clashes settled as part of it, and the record that they were joined.

Before the first, ask those who asked for it whether merging several at once already serves them where no
workflow applies.

## Open decisions

1. **Into one of them, or into a new one.** Recommended: into one the person picks.
2. **Who may combine.** Recommended: the owner of each workspace, or an administrator, as access to it
   widens. The alternative is anyone in all of them.
3. **Access.** Recommended: everyone keeps theirs, as asked. The alternative is the kept workspace's
   people alone, with the others offered.
4. **Marks from an earlier review.** Recommended: they do not carry. The result is reviewed afresh.
5. **Whether it can be undone.** Recommended: no, saying so before it is done.
6. **Which release.** Recommended: after 1.0. Nothing a site has breaks without it.

## Outline of the work

- **The copy:** orders, schedules, comments and authorship carried; several items in one transaction.
- **Clashes:** found between workspaces, field by field, and settled.
- **Access:** members and groups joined, and who gains what worked out.
- **The record:** a state of its own, a migration, the audit log, and an event with its row in
  `webhooks.md`.
- **The API and the command,** with a dry run, local and by `--profile`, in the reference, tested.
- **The back office:** choosing them on the Workspaces page, the clashes, the confirmation; drawn on the
  board and approved first.
- **Docs:** `workspaces.md`, `webhooks.md`, the release notes and a walkthrough.
