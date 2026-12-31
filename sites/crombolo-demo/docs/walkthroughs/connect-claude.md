---
title: Make a page with Claude
summary: Connect Claude Code to your site, have it write a page, and publish it.
order: 20
start: your-first-site
way: command-line
---

Claude can work on your site as you: it reads and changes pages through the same commands you run, with your permissions, and asks before anything it can't undo.

## Connect Claude

### Sign in as yourself

With the site running, sign in on the command line, so what Claude changes is recorded as yours.

```sh
bunx crombolo login
```

> You'll see a code, and the back office open to approve it. Once you allow it, `signed in to` and your name.

### Add your site to Claude Code

In the site's folder, tell Claude Code how to reach it.

```sh
claude mcp add crombolo -- bunx crombolo mcp
```

> You'll see Claude Code say it added the crombolo server.

### Check it's connected

List the servers Claude Code reaches.

```sh
claude mcp list
```

> You'll see crombolo, marked as connected.

## Make a page

### Let pages go under Home

Let a page sit beneath another. Claude changes pages, not their types, unless you allow it more.

```sh
bunx crombolo types update contentPage --allow-child contentPage --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see that it allows page beneath it.

### Ask for it

Start Claude in the site's folder, and ask for a page.

```sh
claude
```

Then type:

```text
Make a page called "Opening hours" under Home, in a new workspace called "Opening hours".
```

> You'll see Claude ask to use Crombolo's tools to make the page. Allow each one, and it says when the page is ready in the workspace.

### Publish it

Nothing is live until you publish it.

```sh
bunx crombolo workspace publish "Opening hours" --yes
```

> You'll see `published`.

### See it

Open the page, and check it on the command line.

> You'll see the page at <http://localhost:8080/opening-hours>. `bunx crombolo content show "/Home/Opening hours"` shows it published, and `bunx crombolo audit list` lists the change as yours, made through Claude.

### Where next

[Agents](/docs/guides/agents/) covers what Claude can do and choosing less or more, and connecting a site that's online from claude.ai.
