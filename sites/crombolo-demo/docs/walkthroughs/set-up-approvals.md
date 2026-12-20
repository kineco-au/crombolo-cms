---
title: Set up approvals
summary: Have the site's editors approve changes before they go live.
order: 5
start: your-first-site
feature: approval-workflows, publishing-and-approvals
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

In the back office, open **Settings**, then **Workflows**, and choose **Create workflow**. Name it *Sign off*, and under **Covers** choose the page type **Page**. Its first stage has **Editors** as approvers, and one of them must approve.

> You'll see *Sign off* in the list, with its switch on.

### Or from the command line

The same workflow, written with one command:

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

From now on, a change to a page is made in a workspace and sent for approval. Saving or publishing a page in Main asks for a workspace instead.

### Where next

[Send a workspace for approval](/docs/walkthroughs/send-for-approval/) makes the first change.
