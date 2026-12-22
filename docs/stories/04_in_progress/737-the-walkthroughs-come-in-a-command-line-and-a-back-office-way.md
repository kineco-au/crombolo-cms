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

- [x] The walkthroughs as decision 2 lists, nine new for the back office and the existing ones
      rewritten so each keeps to its way; decision 3's step; the order and the `start` and
      `feature` of each set so the index and the feature pages lead to both.
- [x] The walkthrough page type and the index carry the way each is done, grouped per decision 4,
      and each of a pair links to the other. A test of the index's two groups and of the links.
- [x] Every walkthrough, the new ones included, has its Spanish page translated: title, summary,
      intro, stages and steps, with commands, code, labels quoted from the back office and output
      left as they are; the index's Spanish summaries too. Today all 19 Spanish pages are the
      English text under a Spanish title (decided 2026-12-22: translate, not drop). The build
      takes the Spanish from a source of its own rather than rendering the English twice.
- [x] Each step checked against the built back office and commands, against
      `bun run site demo/crombolo`; "You'll see" lines quote screens and output exactly; back-office
      steps name what is on the screen, in its words.
- [x] The drafted copy is shown to the maintainer and approved before it is written, a batch at a
      time.
- [x] `bun run build:template` after; the demo's tests pass; `docs/development.md` or the demo's
      README says how a walkthrough says its way.

## Implementation

- Each file in `sites/crombolo-demo/docs/walkthroughs` says its `way`, and a pair its `pair`; the build
  (`scripts/docs-site.ts`) refuses one with no way, or a pair that does not name each other, one each
  way. Nine are new, and the 19 there were are the command line's.
- The page type has *Way* and *The other way*, both set by the build. The page asks "Prefer the back
  office?" or "Prefer the command line?" above the steps, linking to the other half. The Walkthroughs
  page has the two groups, and under each the sites they start from, as before (story `613`).
- The Spanish is `docs/walkthroughs/es/<name>.md`, 28 files, each a title, a summary and the steps.
  The build refuses one missing, or with other steps, code, links or inline code. The view's own words
  (*Next*, *Copy*, *step 1 of 3*) come from the dictionary, so a Spanish page has them in Spanish.
- The steps were followed on new Riverside Bakery sites, as the walkthroughs make them, rather than on
  the demo: by command, and in the back office with a browser. The demo ran to look at the pages. Not
  opened on screen: *Compare*, *Look round its site* and a comment on a waiting workspace. The nine
  that keep their steps (*Your first site*, *Harbourstone* and the rest) were not followed again by
  hand; the integration test follows them.
- Story `736`'s three walkthroughs are not here: their copy awaits approval. The approved copy links
  to none of them.
- `tests/integration/cli-site.integration.ts` follows the command-line ones, and the stage of code
  three of the back-office ones begin with.

### Changes to the approved copy

Each makes true what was not, or settles a `[check: …]`. A check settled by only taking it out is
not listed. Two are outside the approved files: the Walkthroughs page's introduction said "a command
at a time" and says "a step at a time", as nine have few or no commands; its Spanish likewise.

#### work-in-a-workspace.md

The address a local site prints has no port, so it does not open as printed. `conflicts` names who changed it only for a change merged from a workspace.

Before:

````markdown
> You'll see an address. Open it, and the home page reads *Fresh every morning*. [check: `workspace address` from a command line signed in as nobody]
````

After:

````markdown
> You'll see an address. Add *:8080* after *localhost* in it and open it, and the home page reads *Fresh every morning*.
````

Before:

````markdown
> You'll see the home page's title, by the page's key and `#title||`, and who changed it in Main. [check: whom it names for a change made from the command line]
````

After:

````markdown
> You'll see the home page's title, by the page's key and `#title||`, then the page's name, `(Home)`.
````

#### work-in-a-workspace-in-the-back-office.md

New workspace is a plus with its name as a tip. In a workspace, Workspaces opens on that workspace; the list with statuses is Main’s.

Before:

````markdown
choose **New workspace** [check: an icon, its name shown as a tip].
````

After:

````markdown
choose the plus, **New workspace**.
````

Before:

````markdown
Choose **Workspaces** in the menu under **Site**.
````

After:

````markdown
Choose **Workspaces** in the menu under **Site**, then **Main** in its list.
````

#### set-up-approvals.md

The refusal, as printed.

Before:

````markdown
A change made in Main is refused. [check: the words `content update` prints]
````

After:

````markdown
A change made in Main is refused, with `Nothing was changed: Sign off covers "Home": make the change in a workspace.`
````

#### set-up-approvals-in-the-back-office.md

Users is under Settings. A new site has a group called Editors, so two would be listed alike. The group list shows no people. A new stage is not connected, and saving is refused until it is. Maya need not change the password. Save into workspace is there only once a workspace is open.

Before:

````markdown
Open **Users**, then **User groups**, and choose **Create**. Name it *Editors*. Under **Access**, give it **Site**, **Pages** and **Approvals**, **Everywhere**. Under **Permissions**, let it read and publish pages, in **All languages**. [check: the group editor's words for giving a section, and for read and publish] Add yourself under **People**, and choose **Save**.

> You'll see *Editors* in the list of groups, with you in it.
````

After:

````markdown
Open **Settings**, then **Users and groups**, then **User Groups**, and choose **Create**. Name it *Page editors*, as the site has an *Editors* group already. Under **Access**, switch on **Site**, **Pages** and **Approvals**, and under **Pages**, **Everywhere** and **All languages**. Under **Permissions**, choose **Edit and publish** for pages. Add yourself under **People**, and choose **Save**.

> You'll see *Page editors* in the list of groups. Open it, and you are under **People**.
````

Before:

````markdown
choose the page type **Page**. Its first stage has **Editors** as approvers, and one of them must approve. Choose **Save** [check: the designer's footer button].
````

After:

````markdown
choose the page type **Page**. Under **Stages**, choose **Page editors** as the first stage's **Approvers**: any one of them approves. Choose **Save**.
````

Before:

````markdown
Make a *Legal* group as you made *Editors*, letting it read pages only. Open *Sign off*, then **Stages**, and choose **Add a stage**. Name it *Legal*, choose **Legal** as its approvers, and under **How many** choose all of them [check: the option's words]. Choose **Save**.
````

After:

````markdown
Make a *Legal* group as you made *Page editors*, choosing **See** for pages. Back in **Workflows**, choose **Edit** beside *Sign off*, then **Stages**, and choose **Add a stage**. Name it *Legal*, choose **Legal** as its approvers, and under **How many** choose **All of them**. Choose **Connect stages**, then the first stage, then *Legal*. Choose **Save**.
````

Before:

````markdown
Open **Users**, choose **Create**, then **Create user**. Name the user *Maya Ortiz*, with the e-mail maya@example.com and the groups **Editors** and **Legal**, and choose **Create user**.
````

After:

````markdown
Open **Settings**, then **Users and groups**, choose **Create**, then **User...**. Name the user *Maya Ortiz*, with the e-mail maya@example.com and the groups **Page editors** and **Legal**, and choose **Create user**.
````

Before:

````markdown
**Save** holds **Save as new workspace** and **Save into workspace**.
````

After:

````markdown
**Save** holds **Save as new workspace** and, once there is one to save into, **Save into workspace**.
````

#### send-for-approval.md

A workflow refuses `--at` until `--scheduling` is on. `approvals show` needs a sign-in.

Before:

````markdown
> You'll see the workspace sent to *Sign off* [check: the lines `workspace send` prints]. Its pages
````

After:

````markdown
> You'll see `Spring update waiting for approval`, then the stage it waits at, `Sign off › Approval (0/1) waiting`. Its pages
````

Before:

````markdown
> **Shouldn't it go live at once?** `--at 2027-03-01T09:00:00Z` publishes it at that time once approved.
````

After:

````markdown
> **Shouldn't it go live at once?** Let requests say when with `bunx crombolo workflows update signOff --scheduling`. Then `--at 2027-03-01T09:00:00Z` publishes it at that time once approved.
````

Before:

````markdown
> You'll see the request withdrawn. [check: the lines `workspace withdraw` prints]
````

After:

````markdown
> You'll see `Spring update withdrawn`, then `Sign off withdrawn`.
````

Before:

````markdown
with a note. `bunx crombolo approvals show "Spring update"` lists them [check: whether it needs `crombolo login` first]. Fix
````

After:

````markdown
with a note. Sign in with `bunx crombolo login`, and `bunx crombolo approvals show "Spring update"` lists them. Fix
````

#### send-for-approval-in-the-back-office.md

At a time is always shown, and refused until the workflow lets a request say when.

Before:

````markdown
leave **When approved**, or choose **At a time** [check: shown only where the workflow lets requests say when]. Choose **Send**.
````

After:

````markdown
leave **When approved**. **At a time** works once **Requests can say when to publish** is on in the workflow's **Settings**. Choose **Send**.
````

#### review-and-approve.md

What `login` prints.

Before:

````markdown
> You'll see where to approve the sign-in. Approve it in the back office, signed in as maya@example.com, and the command says `signed in to` the site as Maya. [check: what `login` prints before the sign-in is approved]
````

After:

````markdown
> You'll see `Approve this sign-in at` an address, and a code to check. Approve it in the back office, signed in as maya@example.com, and the command says `signed in to` the site as Maya.
````

#### when-the-usual-way-wont-do.md

What each prints. Signed in as nobody, the command line acts as an administrator.

Before:

````markdown
> You'll see the workspace merged without approval [check: the lines it prints, and that a command line signed in as nobody counts as an administrator]. The home page
````

After:

````markdown
> You'll see `merged without the approval of "Sign off"`. The home page
````

Before:

````markdown
> You'll see the workflow changed, then *Sign off* skipped and the workspace merged. [check: the lines `workspace send --without-approval` prints]
````

After:

````markdown
> You'll see the workflow changed, then `Opening hours merged` and `Sign off skipped`.
````

#### a-contact-form.md

`forms entries` needs a sign-in.

Before:

````markdown
In another terminal, list what people sent through the form.

```sh
bunx crombolo forms entries contact
```

> You'll see the entry you sent, with its message [check: `forms entries` while the site runs, and the line it prints]. `--csv entries.csv` writes them all to a file.
````

After:

````markdown
In another terminal, sign in, as entries are read as you, then list what people sent through the form.

```sh
bunx crombolo login
bunx crombolo forms entries contact
```

> You'll see where to approve the sign-in: approve it in the back office. Then you'll see the entry you sent, with its `message=`. `--csv entries.csv` writes them all to a file.
````

#### a-contact-form-in-the-back-office.md

The Library’s and the Inbox’s own words. For you, the Inbox’s first view, does not list the entry.

Before:

````markdown
Open **Library** and create a *Contact us* form there [check: the Library's Create menu, and the type's name]. Write its heading and the thank-you people see once they send it [check: the Library form's field names], and choose **Save and publish**.
````

After:

````markdown
Open **Library**, choose the plus beside **Elements**, then **Contact us...**. Name it *Contact us*, write its **Heading** and the **Thank-you message** people see once they send it, and choose **Save and publish**.
````

Before:

````markdown
Open the **Inbox**, then **Form entries**.
````

After:

````markdown
Open the **Inbox**, choose **Everything**, then **Form entries**.
````

#### members-only-pages-in-the-back-office.md

The back office makes a member only of a type allowed at the root, which `types new` does not make. The dialog has Next and Setup. A member has a username too.

Before:

````markdown
bunx crombolo types new member-type member --name Member
````

After:

````markdown
bunx crombolo types new member-type member --name Member
bunx crombolo types update member --at-root
````

Before:

````markdown
Choose **Group based protection** and the group **Customers**. Under **Login Page** choose *Sign in*, under **Error Page** choose *Home*, and save. [check: the Public Access dialog as built; the words are Umbraco's own]

> You'll see that *Members* is now protected. Anyone
````

After:

````markdown
Choose **Group based protection**, then **Next**, and choose the group **Customers**. Under **Login Page** choose *Sign in*, under **Error Page** choose *Home*, and choose **Setup**.

> You'll see *Public access setting created*. Anyone
````

Before:

````markdown
Open **Members** and choose **Create**, then **Member** [check: the member type's name in the Create menu, and where the password is set]. Name the member *Ana Lee*, with the e-mail ana@example.com, a password you note, and the group **Customers**.
````

After:

````markdown
Open **Members**, then **Members** in its menu, and choose **Create Member**. Name the member *Ana Lee*, with ana@example.com as **Username** and **Email**, a password you note, and the **Member Group** **Customers**.
````

#### a-site-in-several-languages-in-the-back-office.md

Languages are under Site, Translation. The buttons, the file’s name and the two Merge into Main as built.

Before:

````markdown
In the back office, open **Settings**, then **Languages**, and choose **Create** [check: the Languages list's button]. Choose *French (France)*, and under **Fall back language** choose
````

After:

````markdown
In the back office, open **Site**, then **Translation**, and choose the plus beside **Languages**. Choose *French (France)*, and under **Fallback language** choose
````

Before:

````markdown
beside English in the list.
````

After:

````markdown
beside English in the list of **Languages**.
````

Before:

````markdown
Switch the page to French at the top [check: the language switch's words], name it *Accueil*, give it the title *Accueil*, and choose **Save and publish**, with French ticked.
````

After:

````markdown
Switch the page to French in the menu at the end of its name, name it *Accueil*, give it the title *Accueil*, and choose **Save and publish…**, then **Save and publish** with French chosen.
````

Before:

````markdown
> You'll see `translation.xlf` downloaded.
````

After:

````markdown
> You'll see `Home-German-Germany.xlf` downloaded.
````

Before:

````markdown
Open the job's workspace from its state [check: *In review* opens it], look at what the translation changes, and choose **Merge into Main**.
````

After:

````markdown
Choose **In review** to open the job's workspace, then **Merge into Main**. Look at what the translation changes, and choose **Merge into Main** again.
````

Before:

````markdown
switch it to German, and choose **Save and publish**, with German ticked.
````

After:

````markdown
switch it to German, and choose **Save and publish…**, then **Save and publish** with German chosen.
````

#### webhooks-in-the-back-office.md

The button is Create, and a name is required.

Before:

````markdown
and choose **Create webhook** [check: the list's button]. Under **URL**
````

After:

````markdown
and choose **Create**. Name it *Published*. Under **URL**
````

#### pages-and-blocks.md

With one block allowed, the button is Add Highlight, which opens the list of blocks.

Before:

````markdown
choose **Add content** [check: or *Add Highlight*, with one block allowed], pick **Highlight**, write the heading *Sourdough, baked daily* and choose **Create** [check: the block's own button].
````

After:

````markdown
choose **Add Highlight**, then **Highlight**, write the heading *Sourdough, baked daily* and choose **Create**.
````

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

Batch 3, approved 2026-12-22: the files below, each back-office half opening with its short command-line stage for what is code. The Spanish pages are translated (above).

### a-contact-form.md

````markdown
---
title: A contact form
summary: Build a form, put it on a page, and read what people send.
order: 3
start: your-first-site
feature: forms-and-workflows
way: command-line
pair: a-contact-form-in-the-back-office
---

A form is built with commands and picked on a page, and what people send is kept for you to read.

## Build the form

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Add a contact form

Make a form and pick it on the home page.

```sh
bunx crombolo forms new contact --name "Contact us"
bunx crombolo forms field add contact message --type long-answer --caption Message --mandatory
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form"
bunx crombolo content update /Home --set contactForm=contact --publish
```

> You'll see `added the form "Contact us"`, the field it gains, then `saved /Home` and `published`.

## Show it

### Show the form

Change the page's view so it draws the form.

```tsx components/content-types/contentPage.tsx
import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, submission }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Form form={model.value('contactForm')} submission={submission} />
      </body>
    </html>
  )
}
```

> You'll see nothing yet: the view is checked when the site starts.

> **Does your page show blocks already?** Keep its `<Blocks>` line, and add the `<Form>` line below it.

### Start the site

Start the site again, with a new password to note.

```sh
bun start
```

> You'll see the form at <http://localhost:8080/>. Fill it in and send it.

## Read what comes in

### List the entries

In another terminal, list what people sent through the form.

```sh
bunx crombolo forms entries contact
```

> You'll see the entry you sent, with its message [check: `forms entries` while the site runs, and the line it prints]. `--csv entries.csv` writes them all to a file.

### Where next

[Forms](/docs/guides/forms/) covers every field type, pages, conditions, and sending an e-mail when a form comes in.
````

### a-contact-form-in-the-back-office.md

````markdown
---
title: A contact form in the back office
summary: Build a form, put it on a page, and read what people send.
order: 3
start: your-first-site
feature: forms-and-workflows
way: back-office
pair: a-contact-form
---

You will build a form in the back office, put it on the home page, and read what people send.

## Get the page ready

### Let the page show a form

A page shows a form through its view, which is code. Stop the site with Ctrl+C, give the page a field that picks a form, and start it again.

```sh
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form"
```

```tsx components/content-types/contentPage.tsx
import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, submission }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Form form={model.value('contactForm')} submission={submission} />
      </body>
    </html>
  )
}
```

```sh
bun start
```

> You'll see the site start, with a new password to note. Sign in to the back office with it.

## Build the form

### Make the form

Open **Site**, then **Components**, then **Forms** [check: Forms is a row of Components], and choose **Create**. Name it *Contact us*. Choose **Add a field** [check: a new form starts with a page and a group to add it to], give it the caption *Message*, choose the type **Long answer** and switch on **Required**. Choose **Save**.

> You'll see *Contact us* in the list of forms, with one field.

### Give it its words

Open **Library** and create a *Contact us* form there [check: the Library's Create menu, and the type's name]. Write its heading and the thank-you people see once they send it [check: the Library form's field names], and choose **Save and publish**.

> You'll see it in the Library, published.

## Show it

### Put it on the page

Open **Content**, then **Home**. Under **Contact form**, choose the form you made in the Library, and choose **Save and publish**.

> You'll see the form at <http://localhost:8080/>. Fill it in and send it.

## Read what comes in

### Find the entry

Open the **Inbox**, then **Form entries**.

> You'll see the entry you sent, with its message. The form's own **Entries** tab, in **Forms**, opens the same list.

### Where next

[Forms](/docs/guides/forms/) covers every field type, pages, conditions, and sending an e-mail when a form comes in.
````

### members-only-pages.md

````markdown
---
title: Members-only pages
summary: Keep a page for signed-in members of a group, with a sign-in page for everyone else.
order: 12
start: your-first-site
feature: private-pages
way: command-line
pair: members-only-pages-in-the-back-office
---

Members are the people who sign in to your site, not its back office. You will make a group of them, a page only they can see, and a sign-in page for everyone else.

## Set it up

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Add a kind of member, and a group

Say what a member holds, and make a group for the bakery's customers.

```sh
bunx crombolo types new member-type member --name Member
bunx crombolo members groups new Customers
```

> You'll see `added the member type "Member"`, then `made the member group Customers`.

### Add the pages

Make a type for the sign-in page, then put a sign-in page and a members' page beneath the home page.

```sh
bunx crombolo types new content-type signInPage --name "Sign-in page"
bunx crombolo types update contentPage --allow-child contentPage --allow-child signInPage
bunx crombolo content new "/Home/Sign in" --type signInPage --set title="Sign in" --publish
bunx crombolo content new /Home/Members --type contentPage --set title=Members --publish
```

> You'll see `created components/content-types/signInPage.tsx`, then `made /Home/Sign in (Sign-in page)` and `made /Home/Members (Page)`, each followed by `published`.

### Keep the page for members

Let only the Customers group see the members' page. Anyone not signed in gets the sign-in page, and a member outside the group the home page.

```sh
bunx crombolo content access set /Home/Members --group Customers --login-page "/Home/Sign in" --no-access-page /Home
```

> You'll see `/Home/Members is now for Customers.` `bunx crombolo content access show /Home/Members` shows who may see it.

### Add a member

Add a customer, with a password made for them.

```sh
bunx crombolo members new ana@example.com --type member --name "Ana Lee" --group Customers --password
```

> You'll see `made Ana Lee <ana@example.com>, a member`, then their password and `(shown once)`. Note it: it isn't shown again.

## Show it

### Show the sign-in form

Change the sign-in page's view to draw the sign-in form. Once in, a member is taken back to the page they asked for.

```tsx components/content-types/signInPage.tsx
import { type PageProps, SignInForm } from '@crombolo/crombolo'
import type { signInPage } from './signInPage.type.ts'

export default function SignInPage({ model, culture }: PageProps<typeof signInPage>) {
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <h1>{model.text('title')}</h1>
        <SignInForm />
      </body>
    </html>
  )
}
```

> You'll see nothing yet: the view is checked when the site starts.

### See it served

Start the site again, with a new password to note.

```sh
bun start
```

> You'll see the sign-in form at <http://localhost:8080/members>, at the members' own address. Sign in as ana@example.com with the password you noted for Ana, and the same address shows the members' page.

### Where next

[Content types](/docs/guides/schema-as-code/) covers giving members fields of their own, and [Configuration](/docs/guides/configuration/) signing them in through Entra or another identity provider.
````

### members-only-pages-in-the-back-office.md

````markdown
---
title: Members-only pages in the back office
summary: Keep a page for signed-in members of a group, with a sign-in page for everyone else.
order: 12
start: your-first-site
feature: private-pages
way: back-office
pair: members-only-pages
---

Members are the people who sign in to your site, not its back office. You will make a group of them, a page only they can see, and a sign-in page for everyone else.

## Get the site ready

### Add a kind of member, and a sign-in page

What a member holds, and the page that signs them in, are code. Stop the site with Ctrl+C, add both, and let pages sit beneath the home page.

```sh
bunx crombolo types new member-type member --name Member
bunx crombolo types new content-type signInPage --name "Sign-in page"
bunx crombolo types update contentPage --allow-child contentPage --allow-child signInPage
```

> You'll see `added the member type "Member"`, then `created components/content-types/signInPage.tsx`.

### Show the sign-in form

Change the sign-in page's view to draw the sign-in form. Once in, a member is taken back to the page they asked for.

```tsx components/content-types/signInPage.tsx
import { type PageProps, SignInForm } from '@crombolo/crombolo'
import type { signInPage } from './signInPage.type.ts'

export default function SignInPage({ model, culture }: PageProps<typeof signInPage>) {
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <h1>{model.text('title')}</h1>
        <SignInForm />
      </body>
    </html>
  )
}
```

```sh
bun start
```

> You'll see the site start, with a new password to note. Sign in to the back office with it.

## Set it up

### Make a group

Open **Members**, then **Member Groups**, and choose **Create** [check: the Members section and its tree's words]. Name it *Customers* and choose **Save**.

> You'll see *Customers* among the member groups.

### Add the pages

Open **Site**, then **Content**. Beneath **Home**, create a **Sign-in page** named *Sign in*, and a **Page** named *Members*, each with its title, and choose **Save and publish** on each.

> You'll see *Sign in* and *Members* beneath **Home**.

### Keep the page for members

Open *Members*, and from its actions choose **Public Access**. Choose **Group based protection** and the group **Customers**. Under **Login Page** choose *Sign in*, under **Error Page** choose *Home*, and save. [check: the Public Access dialog as built; the words are Umbraco's own]

> You'll see that *Members* is now protected. Anyone not signed in gets the sign-in page, and a member outside the group the home page.

### Add a member

Open **Members** and choose **Create**, then **Member** [check: the member type's name in the Create menu, and where the password is set]. Name the member *Ana Lee*, with the e-mail ana@example.com, a password you note, and the group **Customers**. Choose **Save**.

> You'll see *Ana Lee* among the members.

## See it served

### Sign in as a member

Open <http://localhost:8080/members>.

> You'll see the sign-in form, at the members' own address. Sign in as ana@example.com with the password you gave Ana, and the same address shows the members' page.

### Where next

[Content types](/docs/guides/schema-as-code/) covers giving members fields of their own, and [Configuration](/docs/guides/configuration/) signing them in through Entra or another identity provider.
````

### a-site-in-several-languages.md

````markdown
---
title: A site in several languages
summary: Add French and German, write one yourself, send the other to a translator, and let visitors switch.
order: 11
start: your-first-site
feature: languages, sending-for-translation
way: command-line
pair: a-site-in-several-languages-in-the-back-office
---

You will add French and German to the site, each at its own address. You write the French yourself; the German goes to a translator as a file, and comes back for review before it is published. A switcher on each page links to the others.

## Add the languages

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Add French and German

Add both languages, each showing English where a page has nothing in it yet.

```sh
bunx crombolo languages add fr-FR --fallback en-US
bunx crombolo languages add de-DE --fallback en-US
```

> You'll see `French (France) (fr-FR)`, then `German (Germany) (de-DE)`, each added to the site's languages.

### Let pages vary by language

Let a page, and its title, be written once for each language.

```sh
bunx crombolo types update contentPage --vary-by-culture
bunx crombolo types property update contentPage title --vary-by-culture
```

> You'll see `varies by language`, first for the page, then for its title.

### Give each language its address

Serve French under `/fr/` and German under `/de/`, leaving English at `/`.

```sh
bunx crombolo domains set /Home --host /fr=fr-FR --host /de=de-DE
```

> You'll see `wrote    domains.ts`, the file that keeps the site's addresses, and the home page bound to `/fr` and `/de`.

## Write the French yourself

### Write the home page in French

Give the home page a French name and title, and publish them.

```sh
bunx crombolo content update /Home --culture fr-FR --name Accueil --set title=Accueil --publish
```

> You'll see `saved  /Home`, `named "Accueil"`, then `published`. The English page is left as it was.

## Send the German to a translator

### See what is behind

Ask which languages of the home page still need translating.

```sh
bunx crombolo translation status /Home
```

> You'll see `de-DE  not translated`.

### Send the home page

Send the page to be translated into German, as a job.

```sh
bunx crombolo translation send /Home --to de-DE
```

> You'll see the job's id, then `Home, German (Germany)` and `waiting for its translation`.

### Write it out for the translator

Write the job as an XLIFF file, the format translators' tools read, naming it by its page and language.

```sh
bunx crombolo translation export /Home --to de-DE --out home-de.xlf
```

> You'll see `wrote    home-de.xlf`. Send that file to your translator.

### Add the translation

The translator adds the German after each English text, as a `<target>`. Do as they would: add the two `<target>`s to `home-de.xlf`. Your file has the job's id where this one shows `JOB-ID`.

```xml home-de.xlf
<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="en-US" trgLang="de-DE">
  <file id="f1" original="crombolo:JOB-ID/11cf175e-b870-5d86-ba03-2a5cc57a3c52">
    <notes><note>Home</note></notes>
    <unit id="u1" name="Name">
      <segment id="s1"><source xml:space="preserve">Home</source><target xml:space="preserve">Startseite</target></segment>
    </unit>
    <unit id="u2" name="Title">
      <segment id="s1"><source xml:space="preserve">Home</source><target xml:space="preserve">Willkommen</target></segment>
    </unit>
  </file>
</xliff>
```

> You'll see nothing yet: the file is checked when it is taken back.

### Take it back

Take the translation back into a workspace of its own, where it waits for review. The file says which job it is for.

```sh
bunx crombolo translation import home-de.xlf
```

> You'll see `Home: 2 text(s), 2 taken`, and the job `in review in the workspace "Translation: Home, German (Germany)"`. Nothing on the site has changed yet.

### Look it over

See what the translation changes.

```sh
bunx crombolo workspace diff "Translation: Home, German (Germany)"
```

> You'll see the home page's `title` and its German name, `@name:de-DE`.

### Merge and publish it

Bring the translation into the site, and publish the German.

```sh
bunx crombolo translation merge /Home --to de-DE --yes
bunx crombolo content publish /Home --culture de-DE
```

> You'll see `merged`, then `1 page(s) published in de-DE.`

### Check it is up to date

Ask again which languages are behind.

```sh
bunx crombolo translation status /Home
```

> You'll see `de-DE  up to date`. Change the English later, and German shows as behind, ready to send again.

## Let visitors switch

### Add a language switcher

Change the page's view so each page links to itself in the other languages.

```tsx components/content-types/contentPage.tsx
import type { PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

const NAMES: Record<string, string> = { 'en-US': 'English', 'fr-FR': 'Français', 'de-DE': 'Deutsch' }

export default function ContentPage({ model, culture, urls }: PageProps<typeof contentPage>) {
  const languages = urls.alternates(model).filter((version) => version.culture)
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <nav aria-label="Languages">
          {languages.map((version) => (
            <a href={version.url} hreflang={version.culture} lang={version.culture}>
              {NAMES[version.culture as string] ?? version.culture}
            </a>
          ))}
        </nav>
        <h1>{model.text('title')}</h1>
      </body>
    </html>
  )
}
```

> You'll see nothing yet: the view is checked when the site starts.

> **Does your page show blocks or a form already?** Keep those lines, and add the `languages` line and the `<nav>`.

### See it served

Start the site again, with a new password to note.

```sh
bun start
```

> You'll see the home page in English at <http://localhost:8080/>, in French at <http://localhost:8080/fr/> and in German at <http://localhost:8080/de/>, each with links to the other two.

### Where next

[Content types](/docs/guides/schema-as-code/#languages-and-addresses) covers changing, ordering and removing languages, and making one the default.
````

### a-site-in-several-languages-in-the-back-office.md

````markdown
---
title: A site in several languages in the back office
summary: Add French and German, write one yourself, send the other to a translator, and let visitors switch.
order: 11
start: your-first-site
feature: languages, sending-for-translation
way: back-office
pair: a-site-in-several-languages
---

You will add French and German to the site, each at its own address. You write the French yourself; the German goes to a translator as a file, and comes back for review before it is published. A switcher on each page links to the others.

## Add the languages

### Add French and German

In the back office, open **Settings**, then **Languages**, and choose **Create** [check: the Languages list's button]. Choose *French (France)*, and under **Fall back language** choose *English (United States)*. Choose **Save**. Do the same for *German (Germany)*.

> You'll see French and German beside English in the list.

## Get the site ready

### Let pages vary by language

Which fields vary by language, each language's address, and the switcher on each page are code. Stop the site with Ctrl+C, and set them up for the new languages.

```sh
bunx crombolo types update contentPage --vary-by-culture
bunx crombolo types property update contentPage title --vary-by-culture
bunx crombolo domains set /Home --host /fr=fr-FR --host /de=de-DE
```

> You'll see `varies by language`, first for the page, then for its title, then `wrote    domains.ts`.

### Add a language switcher

Change the page's view so each page links to itself in the other languages.

```tsx components/content-types/contentPage.tsx
import type { PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

const NAMES: Record<string, string> = { 'en-US': 'English', 'fr-FR': 'Français', 'de-DE': 'Deutsch' }

export default function ContentPage({ model, culture, urls }: PageProps<typeof contentPage>) {
  const languages = urls.alternates(model).filter((version) => version.culture)
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <nav aria-label="Languages">
          {languages.map((version) => (
            <a href={version.url} hreflang={version.culture} lang={version.culture}>
              {NAMES[version.culture as string] ?? version.culture}
            </a>
          ))}
        </nav>
        <h1>{model.text('title')}</h1>
      </body>
    </html>
  )
}
```

```sh
bun start
```

> You'll see the site start, with a new password to note. Sign in to the back office with it.

## Write the French yourself

### Write the home page in French

Open **Site**, then **Content**, then **Home**. Switch the page to French at the top [check: the language switch's words], name it *Accueil*, give it the title *Accueil*, and choose **Save and publish**, with French ticked.

> You'll see the French page published. The English page is left as it was.

## Send the German to a translator

### Send the home page

From the actions beside **Home**, choose **New translation job**. Under **Languages** tick German, and choose **Send**.

> You'll see the job in **Translations**, waiting for its translation.

### Write it out for the translator

Open the job and choose **Download file**.

> You'll see `translation.xlf` downloaded. Send that file to your translator.

### Add the translation

The translator adds the German after each English text, as a `<target>`. Do as they would: in the file [check: the downloaded file reads as `translation export` writes it], add `<target xml:space="preserve">Startseite</target>` after the name's `<source>`, and `<target xml:space="preserve">Willkommen</target>` after the title's.

> You'll see nothing yet: the file is checked when it is taken back.

### Take it back

Open the job again, choose **Upload translation**, and pick the file.

> You'll see the job *In review*, in a workspace of its own. Nothing on the site has changed yet.

### Look it over and merge it

Open the job's workspace from its state [check: *In review* opens it], look at what the translation changes, and choose **Merge into Main**.

> You'll see the home page's German name and title merged into Main.

### Publish the German

Open **Home**, switch it to German, and choose **Save and publish**, with German ticked.

> You'll see the German page published.

## Let visitors switch

### See it served

Open the site in each language.

> You'll see the home page in English at <http://localhost:8080/>, in French at <http://localhost:8080/fr/> and in German at <http://localhost:8080/de/>, each with links to the other two.

### Where next

[Content types](/docs/guides/schema-as-code/#languages-and-addresses) covers changing, ordering and removing languages, and making one the default.
````

### webhooks.md

````markdown
---
title: Webhooks
summary: Tell another service whenever a page is published.
order: 9
start: your-first-site
feature: webhooks
way: command-line
pair: webhooks-in-the-back-office
---

A webhook calls an address of yours when something changes on the site.

## Set it up

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Send a webhook

Tell another service whenever a page is published.

```sh
bunx crombolo webhooks new published --url https://example.test/hook --event content-published
```

> You'll see `added the webhook "published"`. `bunx crombolo webhooks events` lists the other events.

### Where next

Start the site again with `bun start`. [Users and groups](/docs/guides/users-and-groups/#webhooks) covers sending a secret with each call, and choosing which pages count.
````

### webhooks-in-the-back-office.md

````markdown
---
title: Webhooks in the back office
summary: Tell another service whenever a page is published.
order: 9
start: your-first-site
feature: webhooks
way: back-office
pair: webhooks
---

A webhook calls an address of yours when something changes on the site.

## Set it up

### Send a webhook

In the back office, open **Settings**, then **Webhooks**, and choose **Create webhook** [check: the list's button]. Under **URL** give `https://example.test/hook`, under **Events** choose **Content Published**, and choose **Save** [check: the editor's save button].

> You'll see the webhook in the list, **Enabled**. Its **Deliveries** list each call it makes.

### Where next

[Users and groups](/docs/guides/users-and-groups/#webhooks) covers sending a secret with each call, and choosing which pages count.
````

### pages-and-blocks.md

````markdown
---
title: Pages and blocks
summary: Give a page a list of blocks editors can add to, and put a second page beneath the first.
order: 2
start: your-first-site
feature: blocks
way: command-line
---

Blocks are the pieces a page is built from. You will make one, let a page hold a list of them, and write the views that show it.

## Set it up

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Make a block

Add a highlight block with a heading, as a piece that can go on any page.

```sh
bunx crombolo types new data-type shortText --editor textstring --max-chars 80
bunx crombolo types new content-type highlight --element --name Highlight --no-view
bunx crombolo types property add highlight heading --type shortText --name Heading
```

> You'll see each command say what it added: a data type, then the element type "Highlight", which gains "heading".

### Put blocks on the page

Give the page a list of blocks, and let pages sit beneath it.

```sh
bunx crombolo types new data-type pageBlocks --editor block-list --block highlight
bunx crombolo types property add contentPage blocks --type pageBlocks --name Blocks
bunx crombolo types update contentPage --allow-child contentPage
```

> You'll see `The content type "Page" gains "blocks"`, then that it allows page beneath it.

## Show it

### Make the views

Write a view for the block.

```sh
bunx crombolo components new --block highlight
```

> You'll see `created components/content-types/highlight.tsx`.

### Show the blocks

Change the two views so the page shows its blocks, and the block its heading.

```tsx components/content-types/contentPage.tsx
import { Blocks, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Blocks items={model.value('blocks')} />
      </body>
    </html>
  )
}
```

```tsx components/content-types/highlight.tsx
import type { BlockProps } from '@crombolo/crombolo'
import type { highlight } from './highlight.type.ts'

export default function HighlightBlock({ content }: BlockProps<typeof highlight>) {
  return <h2 class="highlight">{content.text('heading')}</h2>
}
```

> You'll see nothing yet: the views are checked when the site starts.

### Start the site

Start the site again, with a new password to note.

```sh
bun start
```

> You'll see `Crombolo is running`. The home page at <http://localhost:8080/> has no blocks yet.

## Fill it in

### Add a block and a page

In the back office, open **Home**. Under **Blocks**, choose **Add content** [check: or *Add Highlight*, with one block allowed], pick **Highlight**, write the heading *Sourdough, baked daily* and choose **Create** [check: the block's own button]. Choose **Save and publish**. Then open the actions beside **Home** in the tree, choose **Create**, then **Page**. Name it *Visit us*, give it the title *Visit us*, and choose **Save and publish**.

> You'll see the home page at <http://localhost:8080/> with its highlight, and the new page at <http://localhost:8080/visit-us>. `bunx crombolo site show` lists everything the site holds.

### Where next

[Content types](/docs/guides/schema-as-code/) covers every kind of field, and [Content files](/docs/guides/content-files/) keeps pages as files in your repository.
````
