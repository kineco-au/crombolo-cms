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

An administrator can always publish a workspace that waits for approval, giving a reason. The approvers are told.

```sh
bunx crombolo workspace publish "Spring update" --without-approval --reason "The spring menu starts today" --yes
```

> You'll see `published without the approval of "Sign off"`. The home page reads *Spring at the bakery*.

### Skip a workflow

Let the workflow's publishers skip it, then send a change past it.

```sh
bunx crombolo workflows update signOff --publishers-may-skip
bunx crombolo workspace open "Opening hours"
bunx crombolo content update /Home --workspace "Opening hours" --set title="Open from seven"
bunx crombolo workspace send "Opening hours" --without-approval signOff
```

> You'll see the workflow changed, then `Opening hours published` and `Sign off skipped`.

### Import a site

An import goes into a workspace, to be sent for approval where a workflow covers its pages. An administrator can publish it without waiting:

```sh
bunx crombolo site apply site.tgz --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --without-approval --reason "The spring menu starts today" --yes
```

> You'll see the pages a workflow covers, then `published without the approval of "Sign off"`.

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

> You'll see `turned off signOff`. The site works as if approvals were never set up.
