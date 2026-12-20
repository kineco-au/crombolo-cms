---
title: Send a workspace for approval
summary: Make a change, send it to the approvers, and act on what they say.
order: 6
start: set-up-approvals
feature: publishing-and-approvals
---

You will change a page, send it for approval, and see it come back with a note.

## Ask for approval

### Change a page

In the back office, open the home page, change its title and choose **Save and publish**.

> You'll see *Sign off covers this page*. Name the workspace *Spring update* and choose **Create workspace**: your change is saved there, and you're switched to it.

### Send it

Choose **Send for approval**. Add a note for the approvers, and a time to publish if it shouldn't go live at once.

> You'll see the workspace waiting. Its pages are read only until it is approved or sent back.

### Take it back

Changed your mind? **Withdraw** ends the request, and the workspace is yours to change again.

### When it is sent back

The approvers mark each change **Accepted** or **Rejected**, with a note. Open **Changes** to see them. Fix what was rejected, or **Undo change** to put an item back as Main has it, then send it again.

### From the command line

The same with commands, in another workspace:

```sh
bunx crombolo workspace open "Summer menu"
bunx crombolo content update /Home --workspace "Summer menu" --set title="Summer at the bakery" --publish
bunx crombolo workspace send "Summer menu" --note "Ready for June"
bunx crombolo workspace withdraw "Summer menu"
```

> You'll see the workspace sent, then withdrawn.

### Where next

[Review and approve](/docs/walkthroughs/review-and-approve/) is the other side.
