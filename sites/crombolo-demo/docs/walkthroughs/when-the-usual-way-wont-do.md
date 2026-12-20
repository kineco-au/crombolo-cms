---
title: When the usual way won't do
summary: Publish without approval, import a site, hand work over, or turn approvals off.
order: 8
start: set-up-approvals
feature: approval-workflows
---

Approvals hold for everyone. These are the ways past them, each recorded in the audit log.

## The ways past

### Skip a workflow

A workflow can let its publishers skip it. They see **Publish without approval** beside **Create workspace**.

### Publish without approval

An administrator can always publish without approval, giving a reason. The approvers are told.

### Import a site

An import carrying pages a workflow covers goes into a workspace and is sent for approval. To write it straight to Main:

```sh
bunx crombolo site apply site.tgz --skip-workflows
```

> You'll see the pages a workflow covers, then `Everything is written to Main without approval.`

### Hand work over

Taking someone's rights away asks who gets their workspaces. Choose a new owner and **Reassign workspaces**.

```sh
bunx crombolo users update ada@example.com --remove-group editors --new-owner jonas@example.com
```

> You'll see the change saved, and Ada's workspaces are Jonas's.

### Turn a workflow off

In **Settings**, **Workflows**, switch a workflow off. Each workspace waiting on it is **Accept**ed or **Reject**ed first. Turn them all off at the top; choose to **Keep it** or **Remove it** under **Workflow configuration**.

```sh
bunx crombolo workflows off signOff --accept "Spring update"
```

> You'll see the site work as if approvals were never set up.
