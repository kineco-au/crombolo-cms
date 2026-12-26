# 873 — Walkthroughs for what the guides leave out

**Epic:** O — Building a site · **Priority:** should · **Size:** L · **Release:** 0.116.0
**Depends on:** —

## Story

As someone learning Crombolo, I want steps to follow for what the last releases added, so that I don't have to work them out from the
command reference.

## Context

Asked for by the maintainer, 2026-12-26. The command reference is made from the commands and lists all 381. The guides and
walkthroughs in `sites/crombolo-demo/docs` are written by hand, and none shows finding, copying or checking a page, a menu, bringing a
page back, a comment from the command line, media brought in or taken out, media history or a change to the dictionary. Undoing a
published workspace is a line in *Deploying*.

## The walkthroughs

| Walkthrough | Ways | What it holds |
|---|---|---|
| Work on pages from the command line | command line | find a page, change it, copy and move it, check it, a menu, take one down and bring it back, and which of `bring-back`, `rollback`, `revert` and `recycle-bin restore` to use |
| Move media in and out | command line | import a folder, export it, an earlier version of a file, put it back |
| Undo a published workspace | both | see what it changed, undo it, what happens to later changes |
| Review and approve, added to | both | what a workspace takes away, and accepting or rejecting it; from the command line, a comment and an answer |
| A site in several languages, added to | command line | a dictionary entry made, translated and renamed |

## Acceptance criteria

- [x] The text of each is shown to the maintainer and agreed before it goes in. (The English, 2026-12-26.)
- [x] Each step is run as written, and its result is what the text says (`docs/testing.md`, "The walkthroughs").
- [x] Each has its Spanish, as every walkthrough has.
- [x] They say *publish*, never *merge*.
- [x] Each is reached from the walkthroughs page and from the feature it belongs to.
- [x] No new command: these show the ones there are.

## Implementation

- New, `order` 27 to 29: `work-on-pages-from-the-command-line`, `move-media-in-and-out`, and the pair `undo-a-published-workspace`. Added to:
  `review-and-approve` both ways, and `a-site-in-several-languages` from the command line. Each has its Spanish.
- In *Review and approve* the new steps come before *Mark each change*, so the reader rejects, answers, then accepts.
- Thirteen of the agreed steps are a command with no sentence before it, which the build refused. It now takes one, and still refuses a
  step with neither.
- `tests/integration/cli-site.integration.ts` follows the command-line ones. A placeholder is now filled within a step, as *Go back to
  an earlier version* needs. *Accept what it takes away* is run on a workspace that removes a field, as *Spring update* takes nothing away.
- The back-office steps were done by hand on a throwaway site. No browser test covers them.
- Three places in the agreed text were corrected: the workspace is chosen under **Published**, which is open already; **Undo now** stands
  beside **Undo in a workspace** for someone who can publish without approval; the media commands are linked on the page they are on.
- Left out until `874` adds the page it leads to: the last step of *Undo a published workspace in the back office*, which links to
  *Go back, and plan ahead*.
