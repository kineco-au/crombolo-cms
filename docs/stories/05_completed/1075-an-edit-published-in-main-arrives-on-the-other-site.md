# 1075 — An edit published in Main arrives on the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1049

## Story

As somebody who runs two copies of a site, I want each edit that went live on one to go live on the other, so that I don't find out from a visitor that it didn't.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **Saved as a draft, then published, on a page with languages:** the edit never arrives, and nothing says so.
- **A page with an unpublished edit both sites have**, then changed in a workspace: a conflict where nobody changed anything.
- **A page with an unpublished edit**, then moved to the bin, or changed by a second workspace: refused.
- **A page live with a newer draft, brought back by an undo:** it isn't live on the other site.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] What a publish makes live is carried whole, though it was saved as a draft by an earlier change, in each language and for what languages share.
- [x] A draft that is not live is left as the answer says (`793`), and is no conflict where the other site has the same.
- [x] A page brought back by an undo is live there as it is here, with its draft.
- [x] Each sequence kept for these passes and is off the list, and stays as a test.
- [x] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [x] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the tests showed

The six kept sequences of the undo and of languages failed before `1076`, and pass with it, as both read what is live the same way. With `1076` in, `tests/change-same-live.test.ts` and the kept sequences still showed two causes on SQLite:

- **A workspace's change went from what was live,** and the other site's draft, the same as here, was not that: a conflict.
- **A deletion, and an edit in the bin, went from the draft,** which the other site was never sent: a conflict too.

Random seeds then met four more behind them, each kept as a sequence and a test:

- **Down, then moved and published by one workspace:** it arrived not live. The fix itself caused this one: a workspace records a page's place once the page is live, and that was read over how the change had found it.
- **An edit left behind, then deleted in a workspace that is taken while open:** a conflict.
- **An edit left behind, then taken down, then binned, deleted or published:** a conflict, as nothing was live to compare with.
- **A draft both sites have, written over here:** the other site keeps the older one, which no change named: a conflict whatever is done to the page next.

## Implementation

- **From what was live to what is live** (`liveOf`, `liveBeside` and, for an open workspace, `fromLive` in `change-transfer.ts`): only in the languages the change publishes. Another language's draft is in neither, so it isn't carried unsaid.
- **`foundAs`,** a new list on the page, says how else a site that took every change before may have it. `stagePage` takes a field that is as any of them says, and a deletion asks the same (`asFound`). Who may see a page is never matched by it.
- **A page that is down** goes with how it was last published as `foundAs` (`leftBeside`, `standings`). One deleted for good has no versions left, so a deletion now keeps that too, as `wasLive` beside `live` in what it records of the item (`asRemoved`). One deleted for good before the upgrade has none, and is asked about as before.
- **The drafts another site may have been left with** are named too (`draftsLeft`): each that a change here found or left since the page was last published, the newest 10 at most, kept by a deletion as `drafts`. A draft older than those is asked about.
- **Read in sets:** what was published, and when, is read for all of a change's pages at once (`tests/large-change.test.ts`).
- **What an earlier change left behind is put right** by the next that goes live: a field that differs only as `foundAs` says is taken with it.
- **Edits since a time** go from what was live at that time too (`standingAt`), as a draft written before it and published after was lost in the same way.
- **An older change** has no `foundAs`, and is asked about as before: a test takes one without it.
- **Three sequences moved to `1079`:** a page brought back by an undo is live there with its draft now, and goes last among those beside it, which is that story's.
