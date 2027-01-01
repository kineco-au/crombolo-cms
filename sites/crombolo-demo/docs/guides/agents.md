---
title: Agents
summary: Let Claude, or another agent you use, read and change your site as you, with only what you allow.
order: 12
---

An agent you already use, such as Claude Code or claude.ai, can work on your site as you. It reads and changes pages, media and translations through the same commands you run, with your permissions, and its app asks you before anything that can't be undone. Crombolo holds no model of its own: it offers the site's commands to your agent over the Model Context Protocol (MCP), and what the agent changes is recorded as yours, "through Claude, over MCP".

There are two ways in:

| | On your machine | On the web |
|---|---|---|
| For | Claude Code, desktop apps, editors | claude.ai, and other agents that connect to an address |
| Connect with | `crombolo mcp` | `https://<your site>/crombolo/mcp` |
| Signed in by | `crombolo login` | allowing the agent in the back office |

## On your machine

In the site's folder, with the site running, sign in and add the site to Claude Code:

```sh
bunx crombolo login
claude mcp add crombolo -- bunx crombolo mcp
```

Any agent that starts a program takes the same command, `bunx crombolo mcp`, run in the site's folder. [Make a page with Claude](/docs/walkthroughs/connect-claude/) walks through it.

For a site that's online, add `--profile` with the name you gave it, after `crombolo login --profile <name>`:

```sh
claude mcp add crombolo-live -- bunx crombolo mcp --profile production
```

## On the web

A site that allows the remote (`CROMBOLO_REMOTE_ACCESS` at `read`, `content` or `all`, see [Remotes](/docs/guides/remotes/)) also answers agents at `/crombolo/mcp`. In claude.ai, add a custom connector with that address, such as `https://example.com/crombolo/mcp`.

The first time it connects, claude.ai sends you to the site's back office, signing you in if you aren't, which asks **Allow Claude to act as you?**. It shows where Claude will return to and what it can do; choose, then **Allow** or **Decline**.

An agent you allowed is listed in your profile under **Signed in as you**, beside your terminals. **Sign out** there ends its access at once. To give it less or more, sign it out and allow it again.

Nothing is offered over the web that reads or writes a file on the site's own machine, such as importing media from a folder.

## Choosing less or more

| Choice | What the agent can do |
|---|---|
| **Pages and media** (the default) | read anything you can, and change pages, media, translations, the inbox, approvals, the recycle bin, the dictionary and SEO |
| **Look only** | read what you can see, change nothing |
| **Everything you can do** | also content types, settings, users and workspaces |

An agent changes things in a workspace, and nothing it does is live until that is published. With *Pages and media* it can send the workspace for approval or ask for it to be published; publishing it is in *Everything you can do*.

On your machine, choose with `--tools`: `read`, `content` or `all`.

```sh
claude mcp add crombolo -- bunx crombolo mcp --tools read
```

On the web you choose when you allow it, from what the site allows: a site at `read` offers only Look only, and at `content`, Look only and Pages and media.

Whatever you choose, the agent does no more than you can: your groups, sections and languages apply to it as they do to you. Commands for the machine itself, such as backing up, restoring and starting the site, are never offered.

## What the agent sees

Each tool is one command, named after it: `content publish` is `content_publish`. Its inputs are the command's arguments and flags, and its answer is the command's JSON, so [the command line reference](/docs/reference/command-line/content/) describes every tool too. A tool that only reads is marked so, and one that deletes, reverts or otherwise can't be undone is marked so your agent's app asks you first.
