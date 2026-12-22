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

Batch 2, approved 2026-12-22: the four approval pairs below. The opening of *When the usual way won't do* is kept as it is in both halves.

### set-up-approvals.md

````markdown
---
title: Set up approvals
summary: Have the site's editors approve changes before they go live.
order: 5
start: your-first-site
feature: approval-workflows, publishing-and-approvals
way: command-line
pair: set-up-approvals-in-the-back-office
---

You will make a group of editors, then a workflow that has them approve every change to the site's pages.

## Set it up

### Add an editors' group

Make a group for the people who approve the site's content, and join it yourself.

```sh
bunx crombolo users groups new editors --name Editors --section site --section pages \
  --section approvals --start-at root --permission pages:read --permission pages:publish --language all
bunx crombolo users update <your username> --group editors
```

> You'll see the group added, then you in it.

### Make a workflow

Write a workflow that has the editors approve every page, with one command.

```sh
bunx crombolo workflows new signOff --name "Sign off" --content-type contentPage --approver editors
```

> You'll see the workflow added.

### Add a second stage

Have a legal check after the editors, where every member of the group must approve.

```sh
bunx crombolo users groups new legal --name Legal --section site --section pages \
  --section approvals --start-at root --permission pages:read --language all
bunx crombolo workflows stage add signOff legal --approver legal --required all
bunx crombolo workflows check
```

> You'll see the stage added. `workflows check` names any stage whose group holds nobody who could approve.

### Invite an approver

Nobody approves a change they sent, so invite someone to approve with you.

```sh
bunx crombolo users invite maya@example.com --name "Maya Ortiz" --group editors --group legal
```

> You'll see the link Maya sets a password with. Open it in a private window and set one: `bunx crombolo workflows check` then finds someone for every stage.

### What changes

From now on, a change to a page is made in a workspace and sent for approval. A change made in Main is refused. [check: the words `content update` prints]

### Where next

[Send a workspace for approval](/docs/walkthroughs/send-for-approval/) makes the first change.
````

### set-up-approvals-in-the-back-office.md

````markdown
---
title: Set up approvals in the back office
summary: Have the site's editors approve changes before they go live.
order: 5
start: your-first-site
feature: approval-workflows, publishing-and-approvals
way: back-office
pair: set-up-approvals
---

You will make a group of editors, then a workflow that has them approve every change to the site's pages. Everything here is done in the back office, at <http://localhost:8080/crombolo>.

## Set it up

### Add an editors' group

Open **Users**, then **User groups**, and choose **Create**. Name it *Editors*. Under **Access**, give it **Site**, **Pages** and **Approvals**, **Everywhere**. Under **Permissions**, let it read and publish pages, in **All languages**. [check: the group editor's words for giving a section, and for read and publish] Add yourself under **People**, and choose **Save**.

> You'll see *Editors* in the list of groups, with you in it.

### Make a workflow

Open **Settings**, then **Workflows**, and choose **Create workflow**. Name it *Sign off*, and under **Covers** choose the page type **Page**. Its first stage has **Editors** as approvers, and one of them must approve. Choose **Save** [check: the designer's footer button].

> You'll see *Sign off* in the list, with its switch on.

### Add a second stage

Make a *Legal* group as you made *Editors*, letting it read pages only. Open *Sign off*, then **Stages**, and choose **Add a stage**. Name it *Legal*, choose **Legal** as its approvers, and under **How many** choose all of them [check: the option's words]. Choose **Save**.

> You'll see the legal stage after the editors'.

### Add an approver

Nobody approves a change they sent, so add someone to approve with you. Open **Users**, choose **Create**, then **Create user**. Name the user *Maya Ortiz*, with the e-mail maya@example.com and the groups **Editors** and **Legal**, and choose **Create user**.

> You'll see the password made for Maya [check: whether Maya must change it at the first sign-in]. Note it: you sign in as Maya in [Review and approve](/docs/walkthroughs/review-and-approve-in-the-back-office/).

### What changes

From now on, a change to a page is made in a workspace and sent for approval. On a page the workflow covers, **Save** holds **Save as new workspace** and **Save into workspace**.

### Where next

[Send a workspace for approval](/docs/walkthroughs/send-for-approval-in-the-back-office/) makes the first change.
````

### send-for-approval.md

````markdown
---
title: Send a workspace for approval
summary: Make a change, send it to the approvers, and act on what they say.
order: 6
start: set-up-approvals
feature: publishing-and-approvals
way: command-line
pair: send-for-approval-in-the-back-office
---

You will change a page in a workspace, send it for approval, take it back, and send it again.

## Ask for approval

### Change a page

Open a workspace, and change the home page's title in it.

```sh
bunx crombolo workspace open "Spring update"
bunx crombolo content update /Home --workspace "Spring update" --set title="Spring at the bakery" --publish
```

> You'll see `opened "Spring update"`, then `saved /Home` and `published`. The site stays as it was until the change is approved.

### Send it

Send the workspace to the approvers, with a note for them.

```sh
bunx crombolo workspace send "Spring update" --note "Ready for spring"
```

> You'll see the workspace sent to *Sign off* [check: the lines `workspace send` prints]. Its pages are read only until it is approved or sent back.

> **Shouldn't it go live at once?** `--at 2027-03-01T09:00:00Z` publishes it at that time once approved.

### Take it back

Changed your mind? Withdraw it, and the workspace is yours to change again.

```sh
bunx crombolo workspace withdraw "Spring update"
```

> You'll see the request withdrawn. [check: the lines `workspace withdraw` prints]

### Send it again

Send it once more, so the approvers have it to review.

```sh
bunx crombolo workspace send "Spring update" --note "Ready for spring"
```

> You'll see the workspace sent to *Sign off* again.

### When it is sent back

The approvers mark each change accepted or rejected, with a note. `bunx crombolo approvals show "Spring update"` lists them [check: whether it needs `crombolo login` first]. Fix what was rejected, or put a page back as Main has it with `bunx crombolo workspace undo "Spring update" /Home`, then send it again.

### Where next

[Review and approve](/docs/walkthroughs/review-and-approve/) is the other side.
````

### send-for-approval-in-the-back-office.md

````markdown
---
title: Send a workspace for approval in the back office
summary: Make a change, send it to the approvers, and act on what they say.
order: 6
start: set-up-approvals-in-the-back-office
feature: publishing-and-approvals
way: back-office
pair: send-for-approval
---

You will change a page, send it for approval, and see it come back with a note.

## Ask for approval

### Change a page

Open the home page and change its title to *Spring at the bakery*. Open the arrow beside **Save** [check: an administrator's Save is a split button] and choose **Save as new workspace**. Name the workspace *Spring update* and choose **Save**.

> You'll see the change saved in *Spring update*, and the tab in it.

### Publish it there

Choose **Save and publish**, so the change goes live once it is approved.

> You'll see the page published in *Spring update*. The site stays as it was. [check: Save and publish on a covered page inside a workspace]

### Send it

Choose **Send for approval**. Add a note for the approvers. Under **Publish**, leave **When approved**, or choose **At a time** [check: shown only where the workflow lets requests say when]. Choose **Send**.

> You'll see *Spring update · Waiting for approval*. Its pages are read only until it is approved or sent back.

### Take it back

Changed your mind? **Withdraw** ends the request, and the workspace is yours to change again. Send it once more, so the approvers have it to review.

### When it is sent back

The approvers mark each change **Accepted** or **Rejected**, with a note. Open **Changes** to see them. Fix what was rejected, or **Undo change** to put an item back as Main has it, then send it again.

### Where next

[Review and approve](/docs/walkthroughs/review-and-approve-in-the-back-office/) is the other side.
````

### review-and-approve.md

````markdown
---
title: Review and approve
summary: Look at a workspace sent for approval, and approve it or send it back.
order: 7
start: send-for-approval
feature: publishing-and-approvals
way: command-line
pair: review-and-approve-in-the-back-office
---

You will review a workspace waiting for you, mark its changes, and approve it.

## Review it

### Sign in as Maya

Nobody approves a change they sent, and approvals act as you, so sign in as Maya.

```sh
bunx crombolo login
```

> You'll see where to approve the sign-in. Approve it in the back office, signed in as maya@example.com, and the command says `signed in to` the site as Maya. [check: what `login` prints before the sign-in is approved]

### Find it

List what is waiting for you, then look at *Spring update*.

```sh
bunx crombolo approvals list --waiting-for-me
bunx crombolo approvals show "Spring update"
```

> You'll see *Spring update* waiting for *Sign off*, who sent it, their note, and each change it makes.

### Mark each change

Accept the home page. A rejection takes `--reject --note` with why.

```sh
bunx crombolo approvals mark "Spring update" Home --accept
```

> You'll see the change marked accepted.

### Approve it

Maya decides both stages, so approve once for each. When the last stage approves, the workspace merges and its pages go live, or wait for their publish time.

```sh
bunx crombolo approvals approve "Spring update"
bunx crombolo approvals approve "Spring update"
```

> You'll see each approval. The home page at <http://localhost:8080/> reads *Spring at the bakery*.

### Or send it back

`bunx crombolo approvals send-back "Spring update" --note "…"` returns it to its owner with your marks and notes.
````

### review-and-approve-in-the-back-office.md

````markdown
---
title: Review and approve in the back office
summary: Look at a workspace sent for approval, and approve it or send it back.
order: 7
start: send-for-approval-in-the-back-office
feature: publishing-and-approvals
way: back-office
pair: review-and-approve
---

You will review a workspace waiting for you, mark its changes, and approve it.

## Review it

### Sign in as Maya

Nobody approves a change they sent, so review as Maya: sign out of the back office, and sign in as maya@example.com.

### Find it

Open the **Inbox**. *Spring update* is waiting for **Sign off**.

> You'll see who sent it, their note, and each change it makes.

### Look at each change

**Compare** shows a change beside Main's. **Look round its site** shows the workspace as it will be, read only. Mark each change **Accept** or **Reject**; a rejection asks why.

### Talk it over

Comments on the workspace reach its owner and the other approvers.

### Approve it

**Approve** when everything is accepted. Maya decides both stages, so approve once for each. When the last stage approves, the workspace merges and its pages go live, or wait for their publish time.

> You'll see the home page's new title on the site.

### Or send it back

**Send back** returns it to its owner with your marks and notes.
````

### when-the-usual-way-wont-do.md

````markdown
---
title: When the usual way won't do
summary: Publish without approval, import a site, hand work over, or turn approvals off.
order: 8
start: send-for-approval
feature: approval-workflows
way: command-line
pair: when-the-usual-way-wont-do-in-the-back-office
---

Approvals hold for everyone. These are the ways past them, each recorded in the audit log.

## The ways past

### Publish without approval

An administrator can always merge a workspace that waits for approval, giving a reason. The approvers are told.

```sh
bunx crombolo workspace merge "Spring update" --without-approval --reason "The spring menu starts today" --yes
```

> You'll see the workspace merged without approval [check: the lines it prints, and that a command line signed in as nobody counts as an administrator]. The home page reads *Spring at the bakery*.

### Skip a workflow

Let the workflow's publishers skip it, then send a change past it.

```sh
bunx crombolo workflows update signOff --publishers-may-skip
bunx crombolo workspace open "Opening hours"
bunx crombolo content update /Home --workspace "Opening hours" --set title="Open from seven" --publish
bunx crombolo workspace send "Opening hours" --without-approval signOff
```

> You'll see the workflow changed, then *Sign off* skipped and the workspace merged. [check: the lines `workspace send --without-approval` prints]

### Import a site

An import carrying pages a workflow covers goes into a workspace and is sent for approval. To write it straight to Main:

```sh
bunx crombolo site apply site.tgz --skip-workflows
```

> You'll see the pages a workflow covers, then `Everything is written to Main without approval.`

### Hand work over

Taking someone's rights away asks who gets their workspaces. Name a new owner as you take them.

```sh
bunx crombolo users update ada@example.com --remove-group editors --new-owner jonas@example.com
```

> You'll see the change saved, and Ada's workspaces are Jonas's.

### Turn a workflow off

Turn the workflow off. A workspace still waiting on it is named with `--accept` or `--reject` first.

```sh
bunx crombolo workflows off signOff
```

> You'll see `turned off signOff`. The site works as if approvals were never set up. [check: `workflows off` with nothing waiting]
````

### when-the-usual-way-wont-do-in-the-back-office.md

````markdown
---
title: When the usual way won't do in the back office
summary: Publish without approval, hand work over, or turn approvals off.
order: 8
start: set-up-approvals-in-the-back-office
feature: approval-workflows
way: back-office
pair: when-the-usual-way-wont-do
---

Approvals hold for everyone. These are the ways past them, each recorded in the audit log.

## The ways past

### Skip a workflow

A workflow can let its publishers skip it: open it in **Settings**, **Workflows**, then **Settings**, and switch on **Publishers may skip it**. They see **Publish without approval** in place of **Save and publish**.

### Publish without approval

An administrator can always publish without approval, giving a **Reason**. The approvers are told.

### Hand work over

Taking someone's rights away asks who gets their workspaces. Choose a **New owner** and **Reassign workspaces**.

### Turn a workflow off

In **Settings**, **Workflows**, switch a workflow off. Each workspace waiting on it is **Accept**ed or **Reject**ed first. Turn them all off at the top; choose to **Keep it** or **Remove it** under **Workflow configuration**.

> You'll see the site work as if approvals were never set up.
````
