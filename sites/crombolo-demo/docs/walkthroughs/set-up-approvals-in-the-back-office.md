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

Open **Settings**, then **Users and groups**, then **User Groups**, and choose **Create**. Name it *Page editors*, as the site has an *Editors* group already. Under **Access**, switch on **Site**, **Pages** and **Approvals**, and under **Pages**, **Everywhere** and **All languages**. Under **Permissions**, choose **Edit and publish** for pages. Add yourself under **People**, and choose **Save**.

> You'll see *Page editors* in the list of groups. Open it, and you are under **People**.

### Make a workflow

Open **Settings**, then **Workflows**, and choose **Create workflow**. Name it *Sign off*, and under **Covers** choose the page type **Page**. Under **Stages**, choose **Page editors** as the first stage's **Approvers**: any one of them approves. Choose **Save**.

> You'll see *Sign off* in the list, with its switch on.

### Add a second stage

Make a *Legal* group as you made *Page editors*, choosing **See** for pages. Back in **Workflows**, choose **Edit** beside *Sign off*, then **Stages**, and choose **Add a stage**. Name it *Legal*, choose **Legal** as its approvers, and under **How many** choose **All of them**. Choose **Connect stages**, then the first stage, then *Legal*. Choose **Save**.

> You'll see the legal stage after the editors'.

### Add an approver

Nobody approves a change they sent, so add someone to approve with you. Open **Settings**, then **Users and groups**, choose **Create**, then **User...**. Name the user *Maya Ortiz*, with the e-mail maya@example.com and the groups **Page editors** and **Legal**, and choose **Create user**.

> You'll see the password made for Maya. Note it: you sign in as Maya in [Review and approve](/docs/walkthroughs/review-and-approve-in-the-back-office/).

### What changes

From now on, a change to a page is made in a workspace and sent for approval. On a page the workflow covers, **Save** holds **Save as new workspace** and, once there is one to save into, **Save into workspace**.

### Where next

[Send a workspace for approval](/docs/walkthroughs/send-for-approval-in-the-back-office/) makes the first change.
