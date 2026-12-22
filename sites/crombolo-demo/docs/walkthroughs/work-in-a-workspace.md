---
title: Work in a workspace
summary: Change the site apart from everyone else, keep up with Main, and bring it in when it is ready.
order: 4
start: your-first-site
feature: workspaces
way: command-line
pair: work-in-a-workspace-in-the-back-office
---

A workspace is your own copy of the site to change. Visitors and other editors see none of it until it is merged.

## Make a change

### Open a workspace

Open a workspace, named for the work.

```sh
bunx crombolo workspace open "Visit us"
```

> You'll see `opened "Visit us"` and its key. Nothing on the site has changed.

### Change something in it

Change the home page's title in the workspace, and publish it there.

```sh
bunx crombolo content update /Home --workspace "Visit us" --set title="Fresh every morning" --publish
```

> You'll see `saved /Home`, then `published`. The site at <http://localhost:8080/> stays as it was.

### Look at it

Get the address that shows the site as the workspace has it.

```sh
bunx crombolo workspace address "Visit us"
```

> You'll see an address. Add *:8080* after *localhost* in it and open it, and the home page reads *Fresh every morning*.

## Keep up with Main

### Change Main too

Someone else changes the same title in Main while you work. Play them: change it without `--workspace`.

```sh
bunx crombolo content update /Home --set title="Baked every morning" --publish
```

> You'll see `saved /Home`, then `published`. The site now reads *Baked every morning*.

### Find the conflict

List what you and Main both changed.

```sh
bunx crombolo workspace conflicts "Visit us"
```

> You'll see the home page's title, by the page's key and `#title||`, then the page's name, `(Home)`.

### Settle it

Keep your title. Give the item as `conflicts` named it.

```sh
bunx crombolo workspace resolve "Visit us" "<the item it named>" --mine
```

> You'll see `resolved`, then the item. `bunx crombolo workspace conflicts "Visit us"` now says `No conflicts.`

> **Rather take Main's changes in as you go?** `bunx crombolo workspace update "Visit us" /Home --keep mine` brings them into the page, keeping yours where you both changed it.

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

> You'll see what the merge would do, then that it is done. The site reads *Fresh every morning* again.

## Let one go

### Discard a workspace

Open another workspace, then throw it away with everything in it.

```sh
bunx crombolo workspace open "Try a banner"
bunx crombolo workspace discard "Try a banner" --yes
```

> You'll see `opened "Try a banner"`, then `discarded "Try a banner"`. Without `--yes` nothing goes.

### Where next

[The workspace commands](/docs/reference/command-line/workspaces/) also share a workspace and send it to another copy of the site.
