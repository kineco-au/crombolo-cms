# 632 — The Inbox is one list, with filters and the chosen item beside it

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L
**Depends on:** 542, 583, 592, 595

## Story

As someone who approves pages, reviews form entries and answers comments, I want one list I can
narrow, with the chosen item open beside it, so that I can work through what waits without leaving
the Inbox.

## Context

Read in the code 2026-12-17, for 0.103.0. Drawn as option C of
https://claude.ai/artifact/4HfmMi5ZAbYsEc3NMKBCNE.

- Each thing in the Inbox's tree (`approvals-tree.js`) acts differently. *For you* is a list.
  *Changes to approve* is a folder whose pages open in Content. *Entries to review* covers every form,
  and each form below it counts all its entries, not those waiting.
- *For you* and the list of requests are two boxes on one screen, and form entries are another screen.
- `inbox.ts` answers only what waits on the reader, with no filter, and an entry there has its form and
  time but not what was sent. Requests pending or decided come from `approvals/requests`, and a form's
  entries from `form-entries`.
- An entry is decided in the Inbox already; an approval only in its page's Workflow tab
  (`workflow-tab.js`), through `decide()`.
- The live side's Inbox has that site's form entries (story `547`) and received files (story `548`).

## Decisions

Taken 2026-12-17:

1. **Option C:** pills above a list, the chosen item open beside it, and no tree. The others were one list
   alone, and drop-down filters over a table.
2. **An approver sees what changed beside the list:** each changed field before and after, with Approve and
   Send back below. Today nothing shows them, the page's Workflow tab included. A link to the page made it
   easy to approve without looking; a preview hides small edits and fields that do not show.
3. **The choices are *For you*, *Everything* and *Done*.** *Everything* holds every item in any state, since
   an entry of a form that needs no review is never waiting and never done.
4. **Comments are the reader's own,** the mentions and replies meant for them: unread in *For you*, read in
   *Done*, both in *Everything*. Everyone's threads would be another feature.

## Plan

1. **The server** answers the Inbox filtered by kind, by whose (*For you*, *Everything*, *Done*) and by
   form, with a count for each kind, a page at a time. Each kind only for who may read it, as now.
2. **The list:** pills for All, Approvals, Form entries and Comments, each counting what it would show,
   and *For you*, *Everything*, *Done* beside them. A pill for a kind the reader may not open is not there.
3. **Form entries chosen** brings the form, search, language, spam and Export CSV that a form's list has.
4. **Beside the list,** the chosen item: an entry's answers and files with Approve, Reject and Delete; an
   approval's note and its changes against what is published, with Approve and Send back; a comment with its thread and a way to its page. Deciding one
   opens the next. The changes are drawn by the page History tab's comparison (story `592`), in the
   language the request is for. A page never published says it is new and lists its fields; taking one
   down says so, with no comparison.
5. **The address holds what is chosen,** so it can be linked to and Back works. The old ones
   (`view/approvals`, `view/entries?review=1`, `view/entries?form=<key>`) open the same things.
6. **The live side** has the same screen, with Form entries and Received files for its pills.
7. **On a narrow screen** the chosen item takes the list's place, with a way back.
8. **The command line:** `crombolo inbox` takes `--kind`, `--show you|everything|done` and `--form`, here and
   with `--profile`.

## Acceptance criteria

- [x] The Inbox has no tree: one list, its pills and the chosen item beside it, on both sides.
- [x] Every pill's count is the number of items choosing it lists, and changes without a reload as one
      arrives or is decided.
- [x] *For you*, *Everything* and *Done* each list approvals, form entries and comments as far as the reader
      may read them; someone with one of them sees no pill for the others.
- [x] A form's entries can be searched, narrowed by state and language, and exported as before.
- [x] An entry and an approval are each decided beside the list, with the same rules and audit as today,
      and the next one opens.
- [x] An approval shows each field its request changes, before and after, blocks included; a new page and one
      being taken down say so; a page changed while it waits shows what would be published now.
- [x] Someone who may read an approval but not decide it sees no Approve or Send back.
- [x] Old addresses, under `section/inbox` and `section/approvals`, open the same thing, chosen.
- [x] The list, its pills and the chosen item work from the keyboard, and a screen reader is told what is
      chosen and what was decided.
- [x] `crombolo inbox` has the same filters, here and with `--profile`, with `-o json`; its refusals and
      exit codes are tested, and it is in the CLI reference.
- [x] Unit tests on SQLite and Postgres, and browser tests for choosing, deciding and old addresses.
- [x] `docs/workflows.md`, `docs/forms.md` and `docs/comments.md` describe the screen, and the release
      notes say what moved.

## Built

- **The list** is read by `inbox-query.ts` behind `inbox.ts`, one query over approvals, form entries and
  comments, with the pills' counts. The screen is `inbox-view.js` with the chosen item in `inbox-item.js`
  and what a page changes in `comparison.js`; the address holds what is chosen (`inbox-model.js`).
- **`crombolo inbox`** takes `--show`, `--kind` and `--form`. A site without `inbox-filters` says it needs
  upgrading.
- **After trying it:** the pills are All, Comments, Form entries and Approvals; with no workflow set up,
  Approvals says so in a box above the list; an empty list says "No items to review".
