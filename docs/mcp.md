# MCP: your own agent on your site

Story `643`. An agent you already use, such as Claude Code or claude.ai, works on a site as you:
it reads and changes pages, media and translations through the same commands you run, with your
permissions, and its app asks you before anything that can't be undone. The CMS holds no model and
calls none (story `179` took the built-in assistant out); it offers the site's commands to the agent
over [MCP](https://modelcontextprotocol.io).

There are two ways in:

| | On your machine | On the web |
|---|---|---|
| For | Claude Code, desktop apps, editors: any agent that starts a program | claude.ai and other agents that connect to an address |
| Connect with | `crombolo mcp` (stdio) | `https://<your site>/crombolo/mcp` (streamable HTTP) |
| Signed in by | `crombolo login` for a site in the folder, `crombolo login --profile` for a hosted one | the site's own sign-in: you allow the agent in the back office |
| Where | a site folder, or a hosted site with `--profile` | any site that allows the remote |

## On your machine: `crombolo mcp`

In the site's folder, with the site running and you signed in (`crombolo login`):

```sh
claude mcp add crombolo -- bunx crombolo mcp
```

Any agent that takes a command to start does the same: the command is `bunx crombolo mcp`, run in the
site's folder. `--tools read|content|all` chooses what it offers (below); `--profile <name>` works on a
hosted site instead, signed in with `crombolo login --profile <name>`, and offers only the commands
that reach a hosted site (those that take `--profile`).

Each call runs its command as its own `crombolo <command> -o json` process, signed in as you; the
audit log names you, "through <agent>, over MCP", by the name the agent gives itself.

## On the web: `/crombolo/mcp`

Where the site allows the remote (`CROMBOLO_REMOTE_ACCESS` is `read`, `content` or `all`,
[`remote-protocol.md`](remote-protocol.md)), it answers MCP at `/crombolo/mcp`. In claude.ai, add a
custom connector with that address. The agent finds how to sign in by itself:

1. Its first call is refused with a 401 naming the site's protected-resource metadata
   (`/.well-known/oauth-protected-resource/crombolo/mcp`, RFC 9728), which names the site as its
   authorization server (`/.well-known/oauth-authorization-server`, RFC 8414).
2. It registers itself at `/crombolo/mcp/register` (RFC 7591), with its name and the addresses it
   returns to: https, or http on localhost only.
3. It sends you to `/crombolo/mcp/authorize`: OAuth 2.1's authorization code, with PKCE (S256 only).
   Signed in to the back office (or after signing in), you see **Allow Claude to act as you?**, the
   address it will return to, and what it can do. **Allow** sends it back with a code; **Decline**
   with `access_denied`.
4. It exchanges the code at `/crombolo/mcp/token` for an access token and a refresh token, issued to
   you with the set you chose.

Its token reaches `/crombolo/mcp` and nothing else: the Management API and the remote refuse it.
Each call runs `crombolo <command> -o json` as its own process in the site's folder, acting as you
through the agent's token, with a two-minute limit, 4 MB of output at most and two calls of yours
running at once. No command that reads or writes a file by name on the site's machine is offered over
HTTP: those that take a file, a folder, a bundle or `--out`, `media import` and `changes stage`; the
`--set-file`, `--file`, `--csv` and `--scratch` flags are left out of the tools that have them.

An allowed agent is listed in your profile under **Signed in as you**, beside your terminals, with
what it can do. **Sign out** there ends its access at once, refresh token included. To change what it
can do, sign it out and allow it again.

## What it can do

| Set | Offers |
|---|---|
| `read` — **Look only** | every command that changes nothing |
| `content` — **Pages and media**, the default | those, and what changes pages, media, translation, the inbox, approvals, the recycle bin, the dictionary and SEO, with sending a workspace for approval and withdrawing it (`workspace send`, `workspace withdraw`, story 676), since a page is changed in a workspace |
| `all` — **Everything you can do** | every command, types, settings, users and workspaces included |

Commands for the machine the site runs on are in no set: those that declare `access: none`
(`backup`, `restore`, `admin reset-password`, `start`, `login` and the like) and `database move`.
Over HTTP the sets offered are capped by the remote's access: a site at `read` offers Look only; at
`content`, Look only and Pages and media. An agent allowed more than the site now allows is given
what it allows.

Within a set, a tool does no more than its command would for you: your groups, sections and
language permissions apply, and a command for administrators is refused to anyone else.

Main is read only for an agent as for anyone: a tool that changes what a workspace can hold takes `workspace`, and `new` to make
it first, and is refused without one ([`workspaces.md`](workspaces.md)). Nothing it does is live until the workspace is published.
`workspace_publish` and `changes_publish` are in `all` alone: with `content` an agent sends the workspace for approval, or asks for it to be published with `workspace_request`.

## The tools

Each tool is one command, made from the command line's own description of itself
(`crombolo schema`), so a new command is a new tool with nothing else to do:

- **Name:** the command with `_` for spaces and dashes: `content publish` → `content_publish`,
  `recycle-bin empty` → `recycle_bin_empty`.
- **Input:** its arguments and flags, `--without-approval` as `without_approval`; `--profile`, `--env`,
  `--stdin` and the output flags are never inputs.
- **Output:** its `-o json` output, as text and as structured content, with a schema from its output
  fields; a failure is the command line's error, `{ "error": { "kind", "message", "hint" } }`, with
  `isError` set.
- **Hints:** `readOnlyHint` for a command that changes nothing, `idempotentHint` for one that can be
  run again to the same end, and `destructiveHint` for one that deletes, removes, purges, reverts,
  restores, rolls back, discards, empties, revokes or the like, so the agent's app asks you first.
  `DESTRUCTIVE_VERBS` and `UNDOABLE_VERBS` in `@crombolo/mcp` decide by a command's last word, and
  `tests/mcp-tools.test.ts` fails on a command whose word is in neither; the approvals commands
  of stories 664–676 decided theirs: `send`, `approve`, `send-back` and `mark` can be undone, a
  request withdrawn or sent again, `withdraw` is destructive, and `workflows check` changes
  nothing. `CONTENT_COMMANDS` names the commands of another topic Pages and media offers.
  `DESTRUCTIVE_COMMANDS`
  names the commands destructive whatever their word: `workspace undo`, which deletes what a
  workspace made where `domains undo` deletes nothing, `workspace copy`, which replaces the
  other workspace's change and, with `--move`, undoes it in the first (story 678), and
  `workspace update`, which replaces the workspace's copy of an item with Main's changes in it
  and, with `--keep main`, its own edits (story 679), where `content update` does not, and
  `workspace records`, whose `--clear` destroys your temporary records (story 734).

The tools are promised as the commands are (story `618`): a tool's name, inputs and outputs change
only when its command's do.

## Where it is

- `@crombolo/mcp`: the tools from the commands, the sets and hints, running a call as a process, and
  the MCP server over stdio and HTTP (on `@modelcontextprotocol/sdk`). It loads neither the command
  line nor the server: each describes its commands to it.
- `crombolo mcp` and the hidden `crombolo mcp tools --tools <set> [--remote] -o json`, which the
  site's endpoint asks for its tools once per set.
- `packages/auth`: `agents.ts` (registered agents and sign-ins, migration 138) and
  `agent-routes.ts` (metadata, registration, authorize, token); the approval page's
  `agent/pending` and `agent/decide` beside the device sign-in's.
- `packages/server/src/mcp-endpoint.ts`: the endpoint, mounted where the back office is served. It
  loads `@crombolo/mcp` at the first signed-in agent's request (story `821`); `@crombolo/mcp/tools`,
  the sets and the tools without the MCP server, is what the server loads as it starts.
- `packages/backoffice-host/assets/agent.js`: the page an agent is allowed on, `/crombolo/agent`.
- Tests: `tests/mcp-tools.test.ts`, `mcp-stdio.test.ts`, `mcp-cli.test.ts`, `mcp-endpoint.test.ts`,
  the walkthrough "Make a page with Claude" in `tests/integration/cli-site.integration.ts`, and
  `tests/browser/agent-sign-in.browser.ts`.
