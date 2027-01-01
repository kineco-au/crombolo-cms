---
title: Work on pages from the command line
summary: Find pages, change, copy and move them, keep a menu, and put a page back the way it was.
order: 27
start: your-first-site
feature: workspaces
way: command-line
---

Everything an editor does to a page has a command. You will add a page to the bakery, change it, and put it back.

## Make some pages

### Add a second page

Let pages sit beneath a page, then add one below the home page.

```sh
bunx crombolo types update contentPage --allow-child contentPage --workspace "My changes" --new
bunx crombolo content new "/Home/Visit us" --type contentPage --set title="Visit us" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `made  /Home/Visit us  (Page)`, then `published`.

### Find it again

Look for pages by name, by type, or by whether they are live.

```sh
bunx crombolo content find --name visit
bunx crombolo content find --state draft
```

> You'll see *Home / Visit us*, then `No pages match.`, as nothing is waiting to be published.

### Copy a page

Try the copy first, then make it, and give it a name of its own.

```sh
bunx crombolo content copy "/Home/Visit us" --to /Home --dry-run --workspace "My changes" --new
bunx crombolo content copy "/Home/Visit us" --to /Home --workspace "My changes" --new
bunx crombolo content update "/Home/Visit us (1)" --name Parking --set title="Where to park" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `would copy`, then `copied`, then `named "Parking"`.

### Move it

Move the new page below *Visit us*.

```sh
bunx crombolo content move /Home/Parking --to "/Home/Visit us" --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see the page moved. Its address changes too, and visitors using the old one are sent to the new one.

## Keep a menu

### Make a menu

A menu is kept in the Library. Templates ask for it by its alias, *main*.

```sh
bunx crombolo content new library:/Main --type menu --set alias=main --workspace "My changes" --new
bunx crombolo content menu add main "/Home/Visit us" --workspace "My changes" --new
bunx crombolo content menu add main /Home --label "The bakery" --first \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `added "Visit us"`, then `added "The bakery"`.

### Look at it

```sh
bunx crombolo content menu show main
```

> You'll see *The bakery*, then *Visit us*, each with the page it opens.

## Put things back

### Go back to an earlier version

Change the title, list the page's versions, then go back to the one before the change. Use the number the list gives.

```sh
bunx crombolo content update "/Home/Visit us" --set title="Find us by the river" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
bunx crombolo content history "/Home/Visit us"
bunx crombolo content rollback "/Home/Visit us" --workspace "My changes" --new \
  <the version's number>
bunx crombolo workspace publish "My changes" --yes
```

> You'll see each version with who saved it and what changed, then `restored`, and the page reads *Visit us* again.

### Take a page down, and bring it back

Take the page down. Then change it in a workspace and ask for it to come back.

```sh
bunx crombolo content unpublish "/Home/Visit us" --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
bunx crombolo content update "/Home/Visit us" --workspace "Reopening" --new --set title="Open again"
bunx crombolo content bring-back "/Home/Visit us" --workspace "Reopening"
bunx crombolo workspace publish "Reopening" --yes
```

> You'll see `brought back Visit us`, then `goes live   Visit us`. Without `bring-back` the page would stay down, even with its workspace published.

### Which one do I want?

- **`content bring-back`** makes a page you took down live again.
- **`content rollback`** returns a page to an earlier version.
- **`workspace undo`** drops one change from a workspace you haven't published.
- **`revert`** takes back a workspace you have published.
- **`recycle-bin restore`** returns a page you deleted.

### Where next

[Revert a published workspace](/docs/walkthroughs/undo-a-published-workspace/) takes a whole set of changes back at once.
