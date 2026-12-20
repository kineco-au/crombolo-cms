# 688 — Walkthroughs for approvals per workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.106
**Depends on:** 683, 684, 685, 686, 687

## Story

As someone trying crombolo, I want the demo site to walk me through setting up workflows and working
with them, so that I can use approvals per workspace without reading the reference docs first.

## Context

Asked 2026-12-20, for after stories `664`–`687` and before the release. The demo site's walkthroughs
are pages under `sites/crombolo-demo/content/pages/home/walkthroughs/`. Two describe what these
stories changed and are now out of date: `editors-and-approvals.ts` (per-page requests, Publish in
Main) and `work-in-a-workspace.ts` (the workspace of one's own, removed by `670`).

## Acceptance criteria

- [ ] **Set up a workflow:** the Workflows card in Settings, creating one, what it covers (pages under
      a branch, page types, *Everything in* a kind), stages, approvers, how many must approve, where
      a send-back goes, the publisher's skip; the same with `crombolo workflows new` and
      `workflows stage add`; `workflows check`.
- [ ] **Send a workspace for approval:** a covered change in Main asking for a workspace; the
      workspace; *Send for approval* with a note and a publish time; waiting and read only;
      withdrawing; sent back, the marks and notes, Undo change, sending again; on the command line.
- [ ] **Review and approve:** the request in the Inbox, Compare and Open, marking each item, comments
      with the owner, looking round the workspace, approving or sending back; on the command line.
- [ ] **When the usual way won't do:** a publisher's skip, an administrator's publish without
      approval with a reason, imports and `--skip-workflows`, someone's rights taken away and their
      workspaces reassigned, and turning workflows off.
- [ ] `editors-and-approvals.ts` and `work-in-a-workspace.ts` rewritten or replaced so nothing
      describes per-page requests or a workspace of one's own; the walkthroughs index lists the new
      pages.
- [ ] Each step checked against the built back office and commands (the CLI steps run against a
      demo site); `bun run build:template` after; the demo's tests pass.
- [x] The drafted copy is shown to the maintainer and approved before it is written to the site
      (2026-12-20, below). Its "You'll see" lines are checked against the built screens and
      commands and quoted exactly; `workflows off` follows 687 as built; if a workflow refuses
      self-approval by default, walkthrough 3 adds a second user.

## Approved copy (2026-12-20)

Replaces `editors-and-approvals.md` with 1; adds 2, 3 and 4; `work-in-a-workspace.md` stays.


### 1. Set up approvals  (replaces "Editors and approvals")

summary: Have the site's editors approve changes before they go live.

You will make a group of editors, then a workflow that has them approve every change to the site's pages.

#### Add an editors' group

Make a group for the people who approve the site's content, and join it yourself.

```sh
bunx crombolo users groups new editors --name Editors --section site \
  --permission pages:read --permission pages:publish --language all
bunx crombolo users update <your username> --group editors
```

> You'll see the group added, then you in it.

#### Make a workflow

In the back office, open **Settings**, then **Workflows**, and choose **Create workflow**. Name it *Sign off*, and under **Covers** choose the page type **Page**. Its first stage has **Editors** as approvers, and one of them must approve.

> You'll see *Sign off* in the list, with its switch on.

#### Or from the command line

The same workflow, written with one command:

```sh
bunx crombolo workflows new signOff --name "Sign off" --content-type contentPage --approver editors
```

> You'll see the workflow added.

#### Add a second stage

Have a legal check after the editors, where every member of the group must approve.

```sh
bunx crombolo workflows stage add signOff legal --approver legal --required all
bunx crombolo workflows check
```

> You'll see the stage added. `workflows check` names any stage whose group holds nobody who could approve.

#### What changes

From now on, a change to a page is made in a workspace and sent for approval. Saving or publishing a page in Main asks for a workspace instead.

#### Where next

[Send a workspace for approval](/docs/walkthroughs/send-for-approval/) makes the first change.

---

### 2. Send a workspace for approval

summary: Make a change, send it to the approvers, and act on what they say.

start: set-up-approvals

You will change a page, send it for approval, and see it come back with a note.

#### Change a page

In the back office, open the home page, change its title and choose **Save**.

> You'll see *Sign off covers this page*. Name the workspace *Spring update* and choose **Create workspace**: your change is saved there, and you're switched to it.

#### Send it

Choose **Send for approval**. Add a note for the approvers, and a time to publish if it shouldn't go live at once.

> You'll see the workspace waiting. Its pages are read only until it is approved or sent back.

#### Take it back

Changed your mind? **Withdraw** ends the request, and the workspace is yours to change again.

#### When it is sent back

The approvers mark each change **Accepted** or **Rejected**, with a note. Open **Changes** to see them. Fix what was rejected, or **Undo change** to put an item back as Main has it, then send it again.

#### From the command line

```sh
bunx crombolo workspace open "Summer menu"
bunx crombolo content update /Home --workspace "Summer menu" --set title="Summer at the bakery"
bunx crombolo workspace send "Summer menu" --note "Ready for June"
bunx crombolo workspace withdraw "Summer menu"
```

> You'll see the workspace sent, then withdrawn.

#### Where next

[Review and approve](/docs/walkthroughs/review-and-approve/) is the other side.

---

### 3. Review and approve

summary: Look at a workspace sent for approval, and approve it or send it back.

start: send-for-approval

You will review a workspace waiting for you, mark its changes, and approve it.

#### Find it

Open the **Inbox**. *Spring update* is waiting for **Sign off**.

> You'll see who sent it, their note, and each change it makes.

#### Look at each change

**Compare** shows a change beside Main's. **Open** shows the workspace as it will be, read only. Mark each change **Accept** or **Reject**; a rejection asks why.

#### Talk it over

Comments on the workspace reach its owner and the other approvers.

#### Approve it

**Approve** when everything is accepted. When the last stage approves, the workspace merges and its pages go live, or wait for their publish time.

> You'll see the home page's new title on the site.

#### Or send it back

**Send back** returns it to its owner with your marks and notes.

#### From the command line

```sh
bunx crombolo approvals list --waiting-for-me
bunx crombolo approvals show "Summer menu"
bunx crombolo approvals mark "Summer menu" /Home --accept
bunx crombolo approvals approve "Summer menu"
```

> You'll see the workspace, each change and its mark, then the approval.

---

### 4. When the usual way won't do

summary: Publish without approval, import a site, hand work over, or turn approvals off.

start: set-up-approvals

Approvals hold for everyone. These are the ways past them, each recorded in the audit log.

#### Skip a workflow

A workflow can let its publishers skip it. They see **Publish without approval** beside **Create workspace**.

#### Publish without approval

An administrator can always publish without approval, giving a reason. The approvers are told.

#### Import a site

An import leaves out the pages a workflow covers. To write them too:

```sh
bunx crombolo site apply site.tgz --skip-workflows
```

#### Hand work over

Taking someone's rights away asks who gets their workspaces. Choose a new owner and **Reassign workspaces**.

```sh
bunx crombolo users update ada@example.com --remove-group editors --new-owner jonas@example.com
```

#### Turn a workflow off

In **Settings**, **Workflows**, switch a workflow off. Each workspace waiting on it is **Accept**ed or **Reject**ed first. Turn them all off at the top; choose to **Keep it** or **Remove it** under **Workflow configuration**.

```sh
bunx crombolo workflows off signOff --accept "Spring update"
```

> You'll see the site work as if approvals were never set up.
