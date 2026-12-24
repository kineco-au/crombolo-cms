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

Drawn 2026-12-24, waiting for approval: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 39.

## Acceptance criteria

- [ ] The design is approved on the board.
- [ ] Opening a page in Main that workspaces of the person's own change says so, naming each, latest
      first, with when it last changed the page, and opens the page there in one click. The same for media
      and Library items.
- [ ] It names each other person changing the page and when they last did, with a link where the reader
      may open the workspace, and without what was changed.
- [ ] A workspace the reader may not open is never named or linked, and its owner is named, in the back
      office, the API and the command line alike.
- [ ] *Save as new workspace* says when the person already has one that changes the page, and still lets
      them go on.
- [ ] No workspace is opened, renamed or merged by any of this.
- [ ] A workspace merged or discarded is no longer said.
- [ ] `crombolo workspace list --page <page>` lists the same: the person's own workspaces that change it
      and who else is changing it, here and with `--profile`, with `-o json`. In the CLI reference, and run
      by a test. Opening one is `--workspace <name>` on the content commands, as today.
- [ ] Opening an item costs one request for this and no more.
- [ ] A test holds that the second of two drafts to merge is still shown the conflict.
- [ ] `docs/workspaces.md` and the release notes.
- [ ] Tests on SQLite and Postgres, and a browser test of the way back to one's own.

## Notes for the build

- `GET /workspaces/touched/{page}` answers other people's; `touching` (`repositories/workspaces.ts`)
  leaves out each workspace the person is in and applies the seven days. It gains the person's own, and
  when each last changed the item. The fields it answers today stay.
- `GET /workspaces/save-choices` already works out which workspaces change an item, for *Open it there*.
- The line goes in `screen-banner.js`, which draws those of stories `668` and `703`.

## Implementation

_Not started._
