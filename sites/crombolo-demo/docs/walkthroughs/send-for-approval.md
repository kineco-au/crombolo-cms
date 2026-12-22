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

> You'll see `Spring update waiting for approval`, then the stage it waits at, `Sign off › Approval (0/1) waiting`. Its pages are read only until it is approved or sent back.

> **Shouldn't it go live at once?** Let requests say when with `bunx crombolo workflows update signOff --scheduling`. Then `--at 2027-03-01T09:00:00Z` publishes it at that time once approved.

### Take it back

Changed your mind? Withdraw it, and the workspace is yours to change again.

```sh
bunx crombolo workspace withdraw "Spring update"
```

> You'll see `Spring update withdrawn`, then `Sign off withdrawn`.

### Send it again

Send it once more, so the approvers have it to review.

```sh
bunx crombolo workspace send "Spring update" --note "Ready for spring"
```

> You'll see the workspace sent to *Sign off* again.

### When it is sent back

The approvers mark each change accepted or rejected, with a note. Sign in with `bunx crombolo login`, and `bunx crombolo approvals show "Spring update"` lists them. Fix what was rejected, or put a page back as Main has it with `bunx crombolo workspace undo "Spring update" /Home`, then send it again.

### Where next

[Review and approve](/docs/walkthroughs/review-and-approve/) is the other side.
