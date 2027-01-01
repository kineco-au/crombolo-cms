---
title: Revert a published workspace
summary: Take back everything a workspace published, in one step.
order: 29
start: your-first-site
feature: workspaces
way: command-line
pair: undo-a-published-workspace-in-the-back-office
---

You will publish a workspace, then take it back.

## Publish something

### Change the title in a workspace

```sh
bunx crombolo content update /Home --workspace "Winter hours" --new --set title="Winter hours"
bunx crombolo workspace publish "Winter hours" --yes
```

> You'll see `goes live   Home`, then `published`. The home page at <http://localhost:8080/> reads *Winter hours*.

## Take it back

### Find the change

```sh
bunx crombolo changes
```

> You'll see what was published, newest first, each with its id. *Winter hours* is at the top.

### See what reverting it would do

```sh
bunx crombolo revert <the id>
```

> You'll see `Home  goes back`, then `Nothing was reverted: --yes reverts it.`

### Revert it

```sh
bunx crombolo revert <the id> --yes
```

> You'll see `made the change "Revert of Winter hours"`, and the command that publishes it. The home page is as it was until then.

### Publish the revert

```sh
bunx crombolo changes publish "Revert of Winter hours" --yes
```

> The home page reads as it did before.

> **Changed again since?** If someone has changed one of the same pages after the workspace was published, nothing is reverted and the page is named. Go back on that page alone with `content rollback`.

> **Want the work back?** Revert the revert, by its id: it is in `crombolo changes` too, as *Revert of Winter hours*. To carry on with it before it goes live, make that change a workspace with `crombolo changes edit`, and publish the workspace when it is ready.

### Where next

[Work on pages from the command line](/docs/walkthroughs/work-on-pages-from-the-command-line/) covers one page at a time.
