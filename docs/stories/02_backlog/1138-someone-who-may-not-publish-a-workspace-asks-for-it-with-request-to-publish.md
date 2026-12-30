# 1138 — Someone who may not publish a workspace asks for it with Request to publish

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1116

## Story

As an editor who may not publish, I want to ask the people who may to publish my workspace, and to choose who is told, so that my work goes live without my hunting for someone, and without everyone being told every time.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), decided by the maintainer on 2026-12-30 with its design: artboards 13 to 16 of <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>.

Today someone who may save and not publish leaves a draft in Main, and whoever may publish it finds it there and publishes it. With no drafts in Main the work is in that person's workspace, where nobody else looks. A workflow answers it where a site has set one up; this is for the site that hasn't.

- **Where:** on the workspace's own screen. Where the person may not publish all the workspace holds, a section *Notifications* stands below *Scheduling*, and the button, at the foot of *Notifications*, reads *Request to publish*. No dialog and no other screen.
- **Scheduling** is as for anyone: *Publish*, *Now* or at a time; *Unpublish*, *No time* or at a time (`1116`, `1117`). The person asking sets them, and whoever publishes may change them first.
- **Notifications** has *Groups*, a tick box for every user group whose rights let its people publish all the workspace holds, all ticked to start, and *Note*. The person unticks groups to tell fewer people; one must stay.
- **What is remembered:** the groups a person took out, for that person, so that a group that may publish only later starts ticked.
- **Once requested** the workspace is read only and says *Requested*, as one sent for approval is, until it is published, sent back or withdrawn. The person who asked may *Withdraw*.
- **Who is told:** each person in a chosen group gets it in their inbox, *Request to publish*, with who asked and what it changes. Opened, it is the workspace: the request and its note, what it changes, *Scheduling*, a note, and *Publish* or *Send back*.
- **Who may publish it:** *Notifications* limits who is told, not who may. Anyone who may publish all of it and can open the workspace still can, by the rules of story `650`.
- **Under a workflow:** where a workflow covers anything in the workspace, *Send for approval* takes its place, as today.

## Acceptance criteria

- [ ] Where the person may not publish all the workspace holds and no workflow covers it, the workspace's screen has *Notifications* below *Scheduling*, with *Groups* and *Note*, and its button reads *Request to publish*. Where they may publish it there is no such section.
- [ ] *Groups* lists every group that may publish all of it and no other, each ticked, less those this person took out last time. With none ticked the request can't be sent.
- [ ] A request puts the workspace in the inbox of each person in a chosen group and of nobody else, and makes the workspace read only, saying *Requested*, with who was told, when, and the note.
- [ ] Someone who may publish it opens it from the inbox, may change the times, and publishes it: it is published or scheduled as theirs, and the person who asked is told. *Send back* with a note makes it editable again and tells them, note included.
- [ ] *Withdraw* by the person who asked makes it editable again and takes it out of every inbox.
- [ ] A change in the workspace's rights while it waits is kept to: someone who no longer may publish all of it can't, and the request says so in place of *Publish*.
- [ ] Where a workflow covers anything in the workspace the button is *Send for approval*, and nothing of this shows.
- [ ] From the command line: `crombolo workspace request <name>` with `--notify <group>` any number of times and `--note`, `workspace withdraw`, and the publisher's `workspace publish` and a way to send it back, each saying what the screen says. With no `--notify` it takes the person's remembered groups.
- [ ] Requesting, withdrawing and sending back join the pairs and sequences of operations (`938`), beside publish, delete and a second request.
- [ ] `docs/workspaces.md` and `docs/permissions.md` say it, a walkthrough covers it (its text approved first), and the release notes.
