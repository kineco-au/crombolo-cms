---
title: Work in a workspace
summary: Change the site apart from everyone else, look at it, and bring it in when it is ready.
order: 4
start: your-first-site
feature: workspaces
---

A workspace is your own copy of the site to change. Visitors and other editors see none of it until it is merged.

## Make a change

### Open a workspace

Open a workspace, named for the work.

```sh
bunx crombolo workspace open "Visit us"
```

> You'll see the workspace's name. Nothing on the site has changed.

### Change something in it

Change the home page's title in the workspace, and publish it there.

```sh
bunx crombolo content update /Home --workspace "Visit us" --set title="Fresh every morning" --publish
```

> You'll see `saved /Home`, then `published`. The site at <http://localhost:8080/> stays as it was.

## Bring it in

### See what it changes

List what the workspace changes, and check that every changed page still renders.

```sh
bunx crombolo workspace diff "Visit us"
bunx crombolo workspace check "Visit us"
```

> You'll see the home page, and what changed on it.

### Merge it

Try the merge first, then bring the change into the site everyone works from.

```sh
bunx crombolo workspace merge "Visit us" --dry-run
bunx crombolo workspace merge "Visit us" --yes
```

> You'll see what the merge would do, then that it is done. The site now shows the new title.

> **Did the dry run name a conflict?** Someone else changed the same thing. `bunx crombolo workspace conflicts "Visit us"` shows both versions, and `workspace resolve` settles each one.

### Where next

[The workspace commands](/docs/reference/command-line/workspaces/) also share a workspace and send it to another copy of the site.
