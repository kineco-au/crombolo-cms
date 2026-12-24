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

Open, to be taken when it is planned:

1. **One draft for each person and page, or whatever they have.** The request asks for one. Suggested:
   list the workspaces of theirs that change the page, latest first, and make none by itself. Holding
   people to one would refuse a second piece of work on a page, which workspaces are for.
2. **What counts as theirs.** Suggested: a workspace they own, first, then those shared with them.
3. **A private workspace of someone else's.** Suggested: as today, its owner named and the workspace
   not, so that they can be asked. The alternatives are to say that there is one and not whose, or to
   say nothing; each hides more than Crombolo does now.
4. **How far back.** Suggested: one's own always; other people's for the seven days, as today.
5. **Where it shows.** *Info* is a tab few open before typing. Suggested: a line above the page's
   fields, and the same in *Save as new workspace*. It is drawn on the design board and approved first.
6. **Pages alone, or media and Library items too.** Suggested: all three, as `touching` reads them
   alike.

## Acceptance criteria

- [ ] The design is approved on the board.
- [ ] Opening a page in Main that a workspace of the person's own changes says so, naming the workspace
      and when it last changed the page, and opens the page there in one click.
- [ ] It names each other person changing the page and when they last did, with a link where the reader
      may open the workspace, and without what was changed.
- [ ] A workspace the reader may not open is never named or linked, and what is said of it is decision
      3's, in the back office, the API and the command line alike.
- [ ] *Save as new workspace* says when the person already has one that changes the page, and still lets
      them go on.
- [ ] No workspace is opened, renamed or merged by any of this.
- [ ] A workspace merged or discarded is no longer said.
- [ ] A command says the same of a page: its own drafts and other people's, here and with `--profile`,
      with `-o json`. In the CLI reference, and run by a test.
- [ ] A test holds that the second of two drafts to merge is still shown the conflict.
- [ ] `docs/workspaces.md` and the release notes.
- [ ] Tests on SQLite and Postgres, and a browser test of the way back to one's own.

## Implementation

_Not started._
