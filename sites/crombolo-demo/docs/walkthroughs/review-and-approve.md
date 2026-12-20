---
title: Review and approve
summary: Look at a workspace sent for approval, and approve it or send it back.
order: 7
start: send-for-approval
feature: publishing-and-approvals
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

**Approve** when everything is accepted. When the last stage approves, the workspace merges and its pages go live, or wait for their publish time.

> You'll see the home page's new title on the site.

### Or send it back

**Send back** returns it to its owner with your marks and notes.

### From the command line

Sign in as Maya here too. Maya decides both stages, so approve once for each.

```sh
bunx crombolo login
bunx crombolo approvals list --waiting-for-me
bunx crombolo approvals show "Spring update"
bunx crombolo approvals mark "Spring update" Home --accept
bunx crombolo approvals approve "Spring update"
bunx crombolo approvals approve "Spring update"
```

> You'll see the workspace, each change and its mark, then the approval.
