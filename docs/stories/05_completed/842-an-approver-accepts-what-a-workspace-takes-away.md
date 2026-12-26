# 842 — An approver accepts what a workspace takes away

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.114.0
**Depends on:** 832

## Story

As an editor whose workspace removes a field, I want to send it for approval, and as its approver I want to see what
would be lost and accept it, so that the person who decides is the one who knows the cost.

## Context

*Send for approval* checks the workspace first and is disabled while anything must be accepted. It names those things and
has nowhere to accept them, so a workspace that removes a field, a type or a language can't be sent from the back office
at all. `crombolo workspace send --accept` is the only way.

**Decided** (2026-12-26): sending doesn't ask. The approver ticks each one before approving. With several stages or
workflows, the first to approve ticks; later ones see who accepted it and can still reject it.

An approver already accepts or rejects each item, by stage (story `666`); this builds on that.

**The design** was approved on 2026-12-26, with this wording:

- A loss says what the pages lose, then what else the workspace does to them: "12 pages lose their subtitle, 2 edited,
  2 deleted", "31 pages lose Italian, 2 edited, 2 deleted", "6 pages lose their type, 1 deleted", "No pages". It replaces
  "12 pages, 9 live" everywhere: the send, request and publish screens and the command line.
- The number opens the list of those pages, those the workspace changes first, tagged *New*, *Edited*, *Deleted*, *Moved* or
  *Taken down*. A page visitors couldn't see before is tagged *Already down*, *Never published* or *In the recycle bin*.
  A long list starts short, with *Show more*. Each page links to itself.
- An approver's count includes pages they may not open. The list says how many, and names none.
- What each approval covers is said the same way, "5 pages, 1 new, 2 edited, 2 deleted", and so are the changes under it.

What an approver writes as they reject becomes a thread in story `849`, built next and in the same release.

A page counts for its latest saved value, so one whose draft in Main has cleared the subtitle isn't counted, though its live
page still shows it and loses it.

## Acceptance criteria

- [x] The design is approved: the list on the send screen, and the ticks on the request.
- [x] A workspace with something to accept can be sent. The send screen lists it, saying that an approver will be asked.
      Conflicts and refusals still stop it.
- [x] The request lists what must be accepted, worded as above, and *Approve* waits until each is accepted.
- [x] The number opens the pages it counts, with the tags above; the command line lists them too, and in `-o json`.
- [x] A page whose live version loses something is counted, whatever its draft in Main holds.
- [x] Ticked once, later stages and workflows see who accepted it and when, and need not tick it again.
- [x] Rejecting it is as rejecting an item: *Approve* is blocked, and nothing goes back until *Send back*. A note is optional.
- [x] Sent back, the sender sees each loss, rejected or accepted, by whom and when. *Undo change* on a rejected one undoes
      every change to that type, or to the languages, and says so first.
- [x] What is lost is worked out again at each approval: a count that has grown, or something new, must be ticked again.
- [x] Any approver of the request may tick what no workflow covers.
- [x] A workspace whose every workflow is skipped asks the sender, since nobody else will be asked.
- [x] A request accepted by its sender from the command line stands, and shows approvers what was accepted.
- [x] Publishing at a set time uses what was accepted, and stops if more would be lost by then.
- [x] `crombolo workspace send` no longer needs `--accept`; `crombolo approvals approve` takes `--accept` and says what is
      left to accept; both here and with `--profile`, with `-o json`, each run by a test.
- [ ] `docs/workflows.md` says so, with tests on SQLite and Postgres and release notes. (Postgres and the browser
      tests run in CI only.)

## Implementation

How it works is in [`workflows.md`](../../workflows.md#what-a-workspace-takes-away-story-842).

- **Built:** `workspace-losses.ts` words what is lost, `workspace-acceptance.ts` weighs it and says who accepted it, and
  `workspace-loss-pages.ts` lists its pages, all in `packages/server/src`. The back office's list is `crombolo-losing-pages`,
  on the send, request, sent-back and publish screens and the *Publish without approval* dialog. The remote capability is
  `workspace-losses`.
- **No migration.** An approver's mark is a `workspace_mark` of kind `loss`; its version is the numbers accepted. What the
  sender accepted is on the request, with its numbers.
- **An acceptance stands while no number has grown,** and a rejection until one falls. Both carry to the next round, as an
  item's mark does.
- **Everything accepted by name is an approver's,** not only properties, types and languages: a draft in Main published
  over, a schedule changed and an address removed too. A page the workspace deletes is decided with its own row where a
  workflow asked covers it.
- **The sender is asked** also where sending would publish at once because they approve it themselves.
- **A page has one tag for what is done to it:** deleted, else new, taken down, edited, then moved.
- **Only pages are listed.** Media items, members and Library items are counted in the words.
- **The sent-back view keeps its stages and table** (story `697`) below *To accept*; the board drew plain rows.
- **Left for story `849`:** a rejection's note is on its mark, where the thread will start.
