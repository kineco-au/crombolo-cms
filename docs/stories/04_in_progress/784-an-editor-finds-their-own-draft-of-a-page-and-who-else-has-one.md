# 784 — An editor finds their own draft of a page, and who else has one

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** after 0.110.0
**Depends on:** 384, 670, 703, 777

## Story

As an editor, I want a page to lead me back to my own unfinished work on it, and to say who else is
changing it, so that I do not start again or make a second version without knowing.

## Context

Asked for by people who host Crombolo, 2026-12-24. Where Main takes changes only by a merge, a draft of
a page is a workspace that changes it.

Much of it is there, read in the code and docs and not tried:

| What | Today |
|---|---|
| Who else is changing a page | The page's *Info* says "Also changed in a workspace by <name>", for changes made in the last seven days (story `384`, `GET /workspaces/touched/{page}`) |
| Which workspace | Named beside it only where every editor may see it, or to an administrator. No link, and no time |
| A private workspace | Its owner is named and the workspace is not |
| My own | Left out: `touching` skips each workspace the person is in |
| Saving a second draft | *Save into workspace* refuses a workspace that already changes the page, with *Open it there* (stories `716` and `777`). *Save as new workspace* does not say that the person has one already |
| Two drafts merged | The second to merge is shown the conflict and settles it |

So what is missing is the way back to one's own, when it was last changed, and a link.

**Not the workspace of one's own again.** Story `670` removed an unnamed workspace for each person,
which people were in without having opened it. This finds the named workspaces a person has. It gives
nobody one they did not ask for.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **A person may have several drafts of a page, and they are listed,** latest first. They can start
   another, and are told that they have one. Holding them to one, and making each person a draft of their
   own for each page, were offered and not chosen: the first makes a small fix wait for a large change,
   and the second brings back much of what `670` removed.
2. **Someone else's draft in a workspace the reader may not open names the person, not the workspace,** as
   *Info* does today. Saying only that there is one, and saying nothing, were offered and not chosen.

Taken as defaults, not asked:

- **At the top of the page's screen,** where the other lines about it are, as well as in *Info*.
- **One's own always, however old; other people's for seven days,** as today.
- **Workspaces the person owns come first,** then those shared with them.
- **Pages, media and Library items alike,** as `touching` reads them.
- **In a workspace too,** where the line is about the others that change the item, and not the one the
  tab is in.

## Design

Approved 2026-12-24, with its wording: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 39.

## Acceptance criteria

- [x] The design is approved on the board.
- [x] Opening a page in Main that workspaces of the person's own change says so, naming each, latest
      first, with when it last changed the page, and opens the page there in one click. The same for media
      and Library items.
- [x] It names each other person changing the page and when they last did, with a link where the reader
      may open the workspace, and without what was changed.
- [x] A workspace the reader may not open is never named or linked, and its owner is named, in the back
      office, the API and the command line alike.
- [x] *Save as new workspace* says when the person already has one that changes the page, and still lets
      them go on.
- [x] No workspace is opened, renamed or merged by any of this.
- [x] A workspace merged or discarded is no longer said.
- [x] `crombolo workspace list --page <page>` lists the same: the person's own workspaces that change it
      and who else is changing it, here and with `--profile`, with `-o json`. In the CLI reference, and run
      by a test. Opening one is `--workspace <name>` on the content commands, as today.
- [x] Opening an item costs one request for this and no more.
- [x] A test holds that the second of two drafts to merge is still shown the conflict.
- [x] `docs/workspaces.md` and the release notes.
- [x] Tests on SQLite and Postgres, and a browser test of the way back to one's own.

## Notes for the build

- `GET /workspaces/touched/{page}` answers other people's; `touching` (`repositories/workspaces.ts`)
  leaves out each workspace the person is in and applies the seven days. It gains the person's own, and
  when each last changed the item. The fields it answers today stay.
- `GET /workspaces/save-choices` already works out which workspaces change an item, for *Open it there*.
- The line goes in `screen-banner.js`, which draws those of stories `668` and `703`.

## Implementation

Built 2026-12-24.

- **Server.** `WorkspaceRepository.drafts(nodeId, viewer)` reads each open workspace's versions of the
  item and its moves, reorders and deletes waiting, with the latest of each as `at`: the viewer's own
  however old, those they own first then those shared with them, each latest first; other people's
  for seven days, latest first. `touching` reads it. `GET /touched/{item}` answers `items` as before,
  each with `at`, and `mine`, `{ workspace, owned, at }`; a workspace of someone else's is named only
  where it is shown to every editor or the reader is an administrator. The route also takes a page's
  path, `touched/Home/Visit`, for the command line, and refuses one that is not there with 404.
- **Back office.** `workspace-drafts-line.js`, drawn last by `screen-banner.js`, for `document`,
  `media` and `element`, in Main and in a workspace, leaving out the tab's own; the words and rules
  are in `workspace-drafts-model.js`. *Open it there* on the line switches the tab in place
  (`switchWorkspace`), which asks first if there are unsaved changes; in *Save as new workspace* it
  opens a tab of its own (`openThereAddress`, as story 777's), so what was typed stays. Info reads
  through the same `draftsOf`, so an opening makes one request.
- **Command line.** `crombolo workspace list --page <page>`, by key or path, prints the person's own
  then other people's, and answers `mine` and `others` with `-o json`.
- **Not settled by the design, chosen here.** Time words: "just now", "a minute ago", "N minutes
  ago", "an hour ago", "N hours ago", "yesterday", "N days ago", "last week", "N weeks ago", "last
  month", "N months ago", "last year", "N years ago", capitalised starting a row. A workspace shared
  with the person is said as "You changed this in …" too. "N others" counts drafts, not people.
  The command line prints `yours` or `shared with you`, the owner for other people's, `a workspace`
  for one not named, and "No workspace changes this page." where none does.
- **Tests.** `tests/workspace-drafts.test.ts` (API and permissions, merged and discarded, the second
  draft's conflict, media and Library items; SQLite and Postgres), `tests/workspace-drafts-line.test.ts`
  (the model), `tests/workspace-drafts-cli.test.ts` (the command, here and by profile, text and
  JSON), `tests/browser/own-drafts.browser.ts` (the line, *Open it there*, and *Save as new
  workspace*).
