---
title: Editors and approvals
summary: Make a group for the site's editors, and have one of them approve each page before it is published.
order: 5
start: your-first-site
feature: publishing-and-approvals
---

You will make a group of editors, then a workflow that holds each page until one of them approves it.

## Set it up

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Add an editors' group

Make a group for the people who write the site's content.

```sh
bunx crombolo users groups new editors --name Editors --section content \
  --permission content:read --permission content:publish --language all
```

> You'll see `The user group "Editors" (editors) is added.` `bunx crombolo users groups permissions` lists the other permissions a group can hold.

### Ask for approval

Have an editor approve each page before it's published.

```sh
bunx crombolo workflows new signOff --content-type contentPage --approver editors
```

> You'll see `added the workflow "Sign Off"`. From now on, publishing a page waits for an editor to approve it.

### Where next

Start the site again with `bun start`. [Users and groups](/docs/guides/users-and-groups/) covers inviting people, and workflows with several stages.
