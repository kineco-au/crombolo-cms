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

## Approved copy

Batch 1, approved 2026-12-22: the two below, and the index: every walkthrough says `way: command-line` or `way: back-office`, a pair names its other half with `pair:`, the index groups them under *For developers* and *In the back office*, and each half links to the other ("Prefer the back office?" / "Prefer the command line?"). A `[check: …]` is settled against the running site when it is written, quoting the screen or output exactly.

### work-in-a-workspace.md

````markdown
---
title: Work in a workspace
summary: Change the site apart from everyone else, keep up with Main, and bring it in when it is ready.
order: 4
start: your-first-site
feature: workspaces
way: command-line
pair: work-in-a-workspace-in-the-back-office
---

A workspace is your own copy of the site to change. Visitors and other editors see none of it until it is merged.

## Make a change

### Open a workspace

Open a workspace, named for the work.

```sh
bunx crombolo workspace open "Visit us"
```

> You'll see `opened "Visit us"` and its key. Nothing on the site has changed.

### Change something in it

Change the home page's title in the workspace, and publish it there.

```sh
bunx crombolo content update /Home --workspace "Visit us" --set title="Fresh every morning" --publish
```

> You'll see `saved /Home`, then `published`. The site at <http://localhost:8080/> stays as it was.

### Look at it

Get the address that shows the site as the workspace has it.

```sh
bunx crombolo workspace address "Visit us"
```

> You'll see an address. Open it, and the home page reads *Fresh every morning*. [check: `workspace address` from a command line signed in as nobody]

## Keep up with Main

### Change Main too

Someone else changes the same title in Main while you work. Play them: change it without `--workspace`.

```sh
bunx crombolo content update /Home --set title="Baked every morning" --publish
```

> You'll see `saved /Home`, then `published`. The site now reads *Baked every morning*.

### Find the conflict

List what you and Main both changed.

```sh
bunx crombolo workspace conflicts "Visit us"
```

> You'll see the home page's title, by the page's key and `#title||`, and who changed it in Main. [check: whom it names for a change made from the command line]

### Settle it

Keep your title. Give the item as `conflicts` named it.

```sh
bunx crombolo workspace resolve "Visit us" "<the item it named>" --mine
```

> You'll see `resolved`, then the item. `bunx crombolo workspace conflicts "Visit us"` now says `No conflicts.`

> **Rather take Main's changes in as you go?** `bunx crombolo workspace update "Visit us" /Home --keep mine` brings them into the page, keeping yours where you both changed it.

## Bring it in

### See what it changes

List what the workspace changes, and check that every changed page still renders.

```sh
bunx crombolo workspace diff "Visit us"
bunx crombolo workspace check "Visit us"
```

> You'll see the home page, and what changed on it.

### Merge it

Try the merge first, then bring the change into the site everyone works from.

```sh
bunx crombolo workspace merge "Visit us" --dry-run
bunx crombolo workspace merge "Visit us" --yes
```

> You'll see what the merge would do, then that it is done. The site reads *Fresh every morning* again.

## Let one go

### Discard a workspace

Open another workspace, then throw it away with everything in it.

```sh
bunx crombolo workspace open "Try a banner"
bunx crombolo workspace discard "Try a banner" --yes
```

> You'll see `opened "Try a banner"`, then `discarded "Try a banner"`. Without `--yes` nothing goes.

### Where next

[The workspace commands](/docs/reference/command-line/workspaces/) also share a workspace and send it to another copy of the site.
````

### work-in-a-workspace-in-the-back-office.md

````markdown
---
title: Work in a workspace in the back office
summary: Change the site apart from everyone else, keep up with Main, and bring it in when it is ready.
order: 4
start: your-first-site
feature: workspaces
way: back-office
pair: work-in-a-workspace
---

A workspace is your own copy of the site to change. Visitors and other editors see none of it until it is merged. Everything here is done in the back office, at <http://localhost:8080/crombolo>.

## Make a change

### Open a workspace

Open **Site**. At the end of the menu under it, choose **New workspace** [check: an icon, its name shown as a tip]. Name it *Visit us* and choose **Create**.

> You'll see *Visit us* at the end of the menu, in its own colour. This tab is in the workspace now.

### Find it among the others

Choose **Workspaces** in the menu under **Site**.

> You'll see every open workspace and its status: *Visit us* is *Ready to merge*. Choose it to see who made it, who it is shared with and what it changes.

### Change the home page

Choose **Content** in the same menu, open **Home**, change its title to *Fresh every morning*, and choose **Save and publish**.

> You'll see the page saved and published in *Visit us*. The site at <http://localhost:8080/> stays as it was.

### Look at it

Choose **Save and preview** to see the page as the workspace has it. To look round the whole site that way, open the menu with the workspace's name and choose **Open at its address**.

> You'll see the home page read *Fresh every morning*.

### Share it

Choose **Share this workspace**, then pick the **Groups** or **People** who may look at it and change it with you.

> You'll see each one you pick under **Shared with**.

## Keep up with Main

### Change Main too

Someone else changes the same title in Main while you work. Play them: open the menu with the workspace's name and choose **Main**. Change the home page's title to *Baked every morning*, and choose **Save and publish**.

> You'll see the site read *Baked every morning*.

### See what Main changed

Switch back to *Visit us* from the same menu, and open **Home**.

> You'll see **Changed in Main** at the top of the page, with **Update from Main**.

### Settle it

Choose **Update from Main**. You both changed the title, so it shows yours and Main's side by side [check: side by side is the first view shown]. Choose **Keep mine**, then **Update**.

> You'll see the page with your title, and Main's changes in it. [check: the merge then names no conflict]

## Bring it in

### See what it changes

Open the menu with the workspace's name and choose **Changes (1)**.

> You'll see *Visit us · Changes*: each change on the left, and the one you choose beside Main's. **Undo change** puts one back as Main has it.

### Merge it

Choose **Merge into Main** at the end of the menu, then **Merge into Main** again.

> You'll see *Merged into Main*. The site reads *Fresh every morning*, and the tab is back in Main.

## Let one go

### Delete a workspace

Make another workspace, *Try a banner*. Choose **Delete this workspace**, then **Delete**.

> You'll see *Delete Try a banner*, and that the workspace will be lost. Once it is deleted, the tab is back in Main.
````
