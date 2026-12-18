# An MCP server: the site's operations for a person's own agent

**Status:** accepted, story `643` · **Date:** 2026-12-18

Offer the `crombolo` command line's operations as a Model Context Protocol server, so that an agent a
person already runs (in their editor, their terminal or a desktop app) can read and change a site as
that person, with no model, provider or AI feature in the CMS itself.

## The problem

People increasingly work through an agent: "add a German version of the opening hours page", "which
pages have no description", "send the bakery pages for translation". Today such an agent can only
drive Crombolo by running `crombolo` commands in a shell and reading their `-o json`. That works where
the agent has a shell and the CLI installed, and nowhere else. It also leaves the agent to discover
336 commands from `--help`, with nothing telling it which only read, which change something, and
which cannot be undone.

The CMS had an MCP endpoint once, inside its own assistant. Story `179` removed the assistant whole in
v0.26.0, so that the open-source CMS holds no model provider and no AI feature of its own; an assistant
is something a host or extension provides (stories `177`, `178`). Any server proposed here has to keep
that rule.

## What there is to build on

- **Every operation is a command** (the rule since story `596`'s audit), with `-o json` output and
  `--profile` for a hosted site.
- **The CLI describes itself:** `docs/cli/clispec.json`, written by `bun run cli:spec`, names each
  command with its arguments and their types, its output fields, the errors it can give, and its
  effect: 99 read only, 155 idempotent, 82 not.
- **Commands already know who may run them:** `access` is `none`, `site` or `person`, and a hosted site
  is reached as the person through the device sign-in in `remote-protocol.md`, "Signing in", with
  that person's permissions and the audit log recording them.

## The proposal

A package of its own, `@crombolo/mcp`, run by `crombolo mcp` (stdio, for an agent on the same
machine), with no model in it and nothing added to the server.

1. **Tools generated from the CLI spec.** Each command becomes a tool: its name (`content_publish`),
   its description, an input schema from its arguments, an output schema from its output fields. A
   tool runs the command in-process, as `-o json`, and returns its JSON or its error kind and message.
   A new command is a new tool with no work, and `cli:spec`'s test keeps the two in step.
2. **Effects become MCP's hints.** Read only commands are marked `readOnlyHint`; non-idempotent ones
   that delete, revert or restore are marked `destructiveHint`, so the agent's client asks the person
   before running them. Idempotent ones are marked so.
3. **As the person, local or hosted.** `crombolo mcp` acts on the site in the folder it starts in, or
   with `--profile` on a hosted site, signed in as the person by the device flow they already use.
   Their permissions, language permissions and the audit log apply unchanged; the audit records the
   source as the MCP server.
4. **A narrower set by default.** `--tools read` (only read only commands), `--tools content`
   (content, media, translation, inbox, comments: what an editor does), `--tools all`. Commands with
   `access: none` that act on the machine (`backup`, `restore`, `database move`, `admin
   reset-password`) are left out of every set.
5. **Resources for reading.** Pages, media items and types as MCP resources (`crombolo://page/<key>`),
   read through the same commands, so an agent can attach a page to its context.

## Alternatives considered

- **No server; agents use the CLI in a shell.** Costs nothing. Works only where there is a shell, and
  gives the agent no schemas or effect hints, so nothing stops it publishing or deleting without
  asking.
- **An MCP endpoint in the server** (HTTP, at `/crombolo/mcp`), as the assistant had. Reaches agents
  with no local install, but adds an endpoint the security test (`622`) and the 1.0 promise must hold,
  and puts an AI-facing surface back in the CMS that `179` took out.
- **Hand-written tools,** a dozen chosen for editors. Easier for an agent to use well, but a second
  description of the operations to keep in step by hand, and always behind the CLI.

## Pros and cons

- **For:** no model or provider in the CMS; one source of truth (the CLI spec); the person's own
  permissions and audit; destructive operations confirmed by the client; small to build.
- **Against:** 336 tools is more than most agents choose among well, hence the narrower sets; the
  tool names and schemas become something 1.0 must promise or explicitly leave out; stdio only means
  no use from an agent that cannot start a local process.

## Recommendation

Build it as a separate package run by `crombolo mcp`, generated from the CLI spec, stdio only, with
`--tools content` as the default set. Decide before `618` writes the 1.0 promise, so that the tools
are either in it, following the CLI's own promise, or named as outside it.

## Open decisions

1. **In 1.0 or after:** build now and hold its tools to the CLI's promise, or after 1.0 as an
   addition that changes nothing promised.
2. **Promise:** the tools promised as the commands are, or marked experimental until a later release.
3. **Default set:** `read`, `content` or `all`.
4. **HTTP as well as stdio,** for agents that cannot start a local process; if so, through the remote
   protocol's sign-in, and inside `622`'s scope.
5. **Resources:** pages and media as resources from the start, or tools only.

## Outline of the work

- `@crombolo/mcp`: a tool per command from the CLI's own command list (not the JSON file), input and
  output schemas from its flags and output fields, hints from its effects, running the command
  in-process with `-o json`.
- `crombolo mcp [--profile] [--tools read|content|all]`, in the CLI reference, refusing `access: none`
  machine commands.
- The audit log's source for a change made through the server.
- Tests: every command has a tool with a valid schema; hints follow effects; a read, a change and a
  refusal run through a real MCP client against a running site, local and with `--profile`; machine
  commands absent.
- Docs: `docs/mcp.md` (connecting an agent, the sets, what is confirmed), the CLI reference, the
  release notes; the 1.0 promise in `618` per decision 2.
