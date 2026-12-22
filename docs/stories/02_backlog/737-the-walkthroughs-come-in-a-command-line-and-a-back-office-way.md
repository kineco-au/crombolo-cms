# 737 — The walkthroughs come in a command-line and a back-office way

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L
**Depends on:** 736

## Story

As a developer I want walkthroughs that do things from the command line, and as an administrator or
editor I want walkthroughs that do the same in the back office, so that each of us follows the way we
work and reaches the same result.

## Context

Asked 2026-12-22, before the release that carries stories `722`–`736`. A review of the demo's 19
walkthroughs (`sites/crombolo-demo/docs/walkthroughs/`, built into pages by `bun run build:template`)
found them written for developers on the command line, five mixing in back-office steps, and only the
three approval ones (story `688`) written with both in mind. None is written for an administrator
working in the back office. *Work in a workspace* covers neither updating from Main nor the back
office. Its Spanish page is the English text under a Spanish title.

## Decisions

Taken 2026-12-22:

1. **Developer only, as they are:** *Your first site*, *Harbourstone*, *Harbourstone with Next.js*,
   *Run on Postgres*, *Back up and restore*, *Ship the site*, *Deploy from CI*, *Make a page with
   Claude*, *Connect Shopify*, and story `736`'s actions walkthroughs. They make, host or code a
   site, which the back office does not do.
2. **A pair for the same result,** the command line's and the back office's:
   - *Work in a workspace*: the command line's gains updating from Main, a conflict settled with
     `workspace resolve`, and discarding; the back office's is new: the Workspaces page and the
     switcher, *Save into workspace* and *Save as new workspace*, previewing and a share link,
     *Changed in Main* and the side-by-side conflict view, *Undo change*, and *Merge into Main*.
   - *Set up approvals*, *Send a workspace for approval*, *Review and approve* and *When the usual
     way won't do*: each split along its existing "From the command line" line.
   - *A contact form*: built with commands; built in the Forms tree, placed on a page, its entries
     read in the back office.
   - *Members-only pages*: by command; groups, a member and Public access in the back office, the
     member type staying code.
   - *A site in several languages*: by command; languages in Settings, writing in French, sending
     for translation and taking it back in the back office.
   - *Webhooks*: by command; the back office's Webhooks screen.
3. **Pages and blocks stays one walkthrough,** the block and its view being code, with adding a
   block and a page beneath it done in the back office as a step of its own.
4. **The index has two groups,** *For developers* and *In the back office*, and each of a pair
   links to the other.

## Acceptance criteria

- [ ] The walkthroughs as decision 2 lists, nine new for the back office and the existing ones
      rewritten so each keeps to its way; decision 3's step; the order and the `start` and
      `feature` of each set so the index and the feature pages lead to both.
- [ ] The walkthrough page type and the index carry the way each is done, grouped per decision 4,
      and each of a pair links to the other. A test of the index's two groups and of the links.
- [ ] Every walkthrough's other-language pages checked: one whose text is still English is
      translated or its language left out, as the maintainer chooses with the copy.
- [ ] Each step checked against the built back office and commands, against
      `bun run site demo/crombolo`; "You'll see" lines quote screens and output exactly; back-office
      steps name what is on the screen, in its words.
- [ ] The drafted copy is shown to the maintainer and approved before it is written, a batch at a
      time.
- [ ] `bun run build:template` after; the demo's tests pass; `docs/development.md` or the demo's
      README says how a walkthrough says its way.
