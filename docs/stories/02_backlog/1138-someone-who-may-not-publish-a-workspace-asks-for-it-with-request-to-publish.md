# 1138 — Someone who may not publish a workspace asks for it with Request to publish

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1116, 1117, 1148, 1149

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

## Plan

**What is so today.** Only someone in a workspace, or an administrator, may publish it (`mayMerge`, `workspaces.ts`), and each change needs its right (`ownRefusals`). Sending is refused a workspace no workflow covers.

**What is used again from approvals, and what isn't** (`workspace-requests.ts`, `docs/workflows.md`):

| As it is | Not |
|---|---|
| The row in `workspace_request`: who asked, note, times, state, and the workspace read only while it waits | Parts, stages and approvers (`approval_request`): a request has none |
| *Withdraw*, and the lock two people finishing it at once wait for (`underLock`) | Publishing as the sender: here it is as whoever presses the button |
| Notices in the inbox (`approval_notice`) | The inbox's own list, which is read from the parts |

1. **Kept.** A migration of `0.118.0` adds to `workspace_request` that it asks for a publish, and the groups told. The groups a person took out are a row of their own for that person, deleted with them.
2. **Which groups.** One function: the workspace's preview is read once, and `ownRefusals` asked with a person who has only that group (`loadGroupAuthorization`, as *View as* does). A group with no refusal is listed, Administrators among them. A group added to the site later is ticked.
3. **`request`, beside `send`:** refused where a workflow covers the workspace, where the person may publish it themselves, and with no group. The server checks the groups again.
4. **Opening it.** People in a group told may open the workspace and read it while the request waits, as an approver may (`looksRound`), and no longer after.
5. **Publishing.** The publish route ends the request and publishes or schedules, on one transaction, as the person pressing it, with their own rights checked then. *Send back* takes a note. Both tell the person who asked.
6. **The screens:** *Notifications* in `workspace-notifications.js` under `crombolo-scheduling`; the kind *Request to publish* in the inbox.
7. **Commands:** `workspace request`, and `workspace send-back <name> --note`.
8. **A change with no workspace** (`1148`), such as an import by someone who may not publish it, is asked for the same way: *Notifications* is on its page (`1149`), and the inbox leads there. Its commands are `changes request`, `changes withdraw` and `changes send-back <change> --note`. `changes send-back` exists, for a change from another site, and wants `--out`: it keeps that meaning there, and a change from another site can't be requested, so the two don't meet. The route `workspaces/<key>/send-back` is that one's, so this one's has another name.

**Settled here.** Someone who may publish only by two groups together isn't found by a list of groups, and may still publish it. If no group may publish all of it, the section says so and there is no button. Someone in two told groups gets one row. A person who joins a told group while it waits gets it too, and one who leaves loses it.

**Tests,** the first failing first, on both databases: `workspace-publish-request.test.ts` (who is listed, told and may open; rights taken away while it waits; two publishers at once; publish against withdraw); `inbox.test.ts`; the command line; the pairs and sequences; a browser test of two people.

**What may break.** A server of 0.117.0 beside one of 0.118.0 shows a request as waiting for approval with nobody asked. It doesn't publish it or end it, and its sender can withdraw it.

**Order and size.** L, not M. After `1116` and `1117`, whose times it carries, after `1149`, whose page it adds to, and after `1115`, whose button it changes.

**Design board approved by the maintainer, 2026-12-30** (version `1798644139-da0b`, https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW): artboards 23 to 25, *Request to publish* on a change's page. The board's files are its record: build from them.

## Acceptance criteria

- [ ] Where the person may not publish all the workspace holds and no workflow covers it, the workspace's screen has *Notifications* below *Scheduling*, with *Groups* and *Note*, and its button reads *Request to publish*. Where they may publish it there is no such section.
- [ ] *Groups* lists every group that may publish all of it and no other, each ticked, less those this person took out last time. With none ticked the request can't be sent.
- [ ] A request puts the workspace in the inbox of each person in a chosen group and of nobody else, and makes the workspace read only, saying *Requested*, with who was told, when, and the note.
- [ ] Someone who may publish it opens it from the inbox, may change the times, and publishes it: it is published or scheduled as theirs, and the person who asked is told. *Send back* with a note makes it editable again and tells them, note included.
- [ ] *Withdraw* by the person who asked makes it editable again and takes it out of every inbox.
- [ ] A change in the workspace's rights while it waits is kept to: someone who no longer may publish all of it can't, and the request says so in place of *Publish*.
- [ ] Where a workflow covers anything in the workspace the button is *Send for approval*, and nothing of this shows.
- [ ] From the command line: `crombolo workspace request <name>` with `--notify <group>` any number of times and `--note`, `workspace withdraw`, and the publisher's `workspace publish` and `workspace send-back <name> --note`, each saying what the screen says. With no `--notify` it takes the person's remembered groups.
- [ ] A change with no workspace is requested, withdrawn, sent back and published the same way, from its page and with `crombolo changes request`, `withdraw`, `send-back --note` and `publish`. `changes send-back --out` does what it did.
- [ ] Requesting, withdrawing and sending back join the pairs and sequences of operations (`938`), beside publish, delete and a second request.
- [ ] `docs/workspaces.md` and `docs/permissions.md` say it, a walkthrough covers it (its text approved first), and the release notes.
