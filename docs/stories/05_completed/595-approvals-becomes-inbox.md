# 595 — Approvals becomes Inbox

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As someone who works in the back office, I want one place that lists what is waiting for
me, with its count in view from every screen, so that I do not have to remember to look.

## Context

Read in the code 2026-12-15, while planning story `583`.

- The header's tabs are Site, Approvals, Members and Data. Approvals already opens on
  "For you to review", with a count, and holds form entries (story `542`) and, on the live
  side, received files (story `548`): more than its name says.
- It always shows to whoever holds it, and nothing outside it says that something waits.
- Nothing in the back office keeps a notice for a person: there are passing messages and
  e-mails. Story `583`'s mentions need a place, and this is it.

## Decisions

Taken 2026-12-15:

1. **Approvals is renamed Inbox,** and is the place for what waits on a person. A bell in
   the header was the alternative: a drop-down cannot hold an approval's comparison or the
   form entries, so there would have been both.
2. **It is a story of its own, built before `583`,** which adds comments to it.

## Plan

1. **The tab** is labelled Inbox, at `section/inbox`. The section keeps its alias,
   `Crombolo.Section.Workflow`, so no user group's access changes.
2. **Every old address forwards:** `section/approvals/...`, on both sides, its query kept.
3. **A count on the tab:** the requests and the form entries waiting on the reader, what
   "For you" counts now. It is brought up to date as one arrives or is decided, on every
   node. The header needs a place for it in the fork.
4. **For you** has a row for each approval and entry, as drawn
   (https://claude.ai/artifact/QMDQoCzvLPHQWAYHv3zMki), where it was a list of page names and one
   link for every entry. The tree is as it is now.
5. Who sees the Inbox does not change; `583` shows it to everyone with Content.

## Acceptance criteria

- [x] The header says Inbox where it said Approvals, on this side and the live side, and
      each group sees what it saw before.
- [x] The tab shows how many requests and form entries wait on the reader, and nothing at
      none; it changes without a reload when one arrives or is decided.
- [x] For you lists each approval and form entry with what is asked, by whom and when.
- [x] Every address under `section/approvals` opens the same screen in the Inbox, its query
      kept.
- [x] `crombolo inbox` lists what waits on the signed-in person, here and with `--profile`,
      with `-o json`; `crombolo approvals` is as it was. It is in the CLI reference, and a
      test runs it against a running site.
- [x] The docs and the user group editor say Inbox for the place, and approval for the
      thing.
- [x] Unit tests, and the browser tests that open Approvals brought up to date.

## Implementation

- **`packages/server/src/inbox.ts`** answers the count, the list and `crombolo inbox`, here
  and over the remote protocol (`inbox`). Each step of a request or an entry appends an
  `inbox` cache instruction, so every node tells its open back offices.
- **The tab's count** comes through a hook in the fork, `umbCromboloHooks.sectionCount`,
  answered by `inbox-count.js`.
- **The section keeps its alias,** `Crombolo.Section.Workflow`; `section/approvals` forwards
  on both sides. [`workflows.md`](../../workflows.md), "In the backoffice", describes it.
- **Tests:** `tests/inbox.test.ts`, `tests/live-side.test.ts` and
  `tests/browser/workflow-section.browser.ts`.
