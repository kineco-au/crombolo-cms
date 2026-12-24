# 794 — The back office says publish, where it said merge

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 793

## Story

As an editor, I want the back office to say *Publish* for making a workspace live, so that I am not asked
to learn what a merge is.

## Context

Asked for by the maintainer, 2026-12-24: "avoid *Merge into Main* and *merge* generally for users in
workspaces. Does this publish the changes? If so use *Publish*."

It does once story `793` is built: everything in a workspace goes live when it is published. Until then a
merge can leave pages as drafts, and *Publish* would not be true.

About a hundred pieces of text in 34 of the plugin's files say merge: *Merge into Main*, "Merge <name>
into Main?", "Merging…", "Merged into Main.", the *Merged* workspaces, "Main takes changes only by a
merge". Stories `787` to `792` are drawn with the new word already.

## Proposed

- **Every word a person reads in the back office** says publish where it said merge: buttons, dialogs,
  what a screen says while it works and after, the lists, the Inbox, the notifications and e-mails.
- **The walkthroughs and the demo site** say the same.
- **What a developer types and reads stays:** `crombolo workspace merge`, the API's routes and fields,
  `Crombolo.WorkspaceMerged`, and the docs of those.
- **Each replacement is approved** before it is written.

Suggested, to be approved with the rest:

| Now | Then |
|---|---|
| *Merge into Main* | *Publish* |
| "Merge Spring sale into Main?" | "Publish Spring sale?" |
| "Merging…" · "Merged into Main." | "Publishing…" · "Published." |
| *Merged*, of workspaces | *Published* |
| "Not published to Main: <reason> Your change is kept here." | as it is |
| "Main takes changes only by a merge, so this change needs a new workspace." | "Main takes changes only from a workspace, so this change needs a new one." |

## Open decisions

1. **The audit log,** which people read in the back office. Recommended: its entries say published from
   here on, and earlier ones are left as written.
2. **The command line.** Recommended: `workspace merge` alone, with no `workspace publish` beside it, as
   two names for one thing is worse than one a developer already knows.
3. **The docs for editors** against the docs for developers. Recommended: the walkthroughs and the pages
   for editors say publish; `docs/workspaces.md` and the reference say merge, and say once that the back
   office calls it publishing.
4. **A page's own *Publish to Main*** (story `703`), where Main takes changes only from a workspace.
   Recommended: as it is.
5. **"Main".** Recommended: kept, as the name of what is live.

## Acceptance criteria

- [ ] No text a person reads in the back office says merge, and `tests/backoffice-text.test.ts`, or one
      like it, holds that for the plugin's files.
- [ ] Every replacement is on the list the maintainer approved.
- [ ] The command line, the API, the events and their docs are unchanged, and a test holds the names.
- [ ] The walkthroughs and the demo site say publish, in both languages, as approved, and
      `cli-site.integration.ts` still follows them.
- [ ] Nothing a screen reader is told still says merge.
- [ ] No operation is added, so there is no command.
- [ ] Browser tests that look for the old words look for the new, and nothing else of them changes.
- [ ] Release notes.

## Notes

- `grep -il merge packages/backoffice-host/plugin/*.js` lists the files. Some of what it finds is code
  and comments, which stay.
- E-mails are in the server (`workspace-requests.ts` and the notifications).
- No unit test is wanted for a colour or a spacing; the words are the change here, and they are tested.
