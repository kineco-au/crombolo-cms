# 643 — An MCP server for a person's own agent

**Epic:** P — The command line · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As someone who works through an AI agent, I want to connect it to my site as myself, so that it can
read and change pages, media and translations with my permissions, ask me before anything it cannot
undo, and leave the same audit trail I would.

## Context

From the proposal [`mcp-server.md`](../../proposals/mcp-server.md), accepted 2026-12-18.

Story `179` took the assistant, its MCP endpoint and its model provider out of the CMS. This keeps
that rule: the server holds no model, and nothing is added to the CMS's own server. It offers the
site's operations to whatever agent the person already runs.

**What it builds on:**
- **Every operation is a `crombolo` command,** with `-o json`, and `--profile` reaches a hosted site.
- **The CLI describes itself:** `docs/cli/clispec.json` names each of its 336 commands with its
  arguments, output fields and errors, and its effect: 99 read only, 155 idempotent, 82 not.
- **Commands know who may run them** (`access`: `none`, `site` or `person`), and a hosted site is
  reached as the person through the device sign-in (`remote-protocol.md`, "Signing in"), with their
  permissions and the audit log as they are.

**The shape, from the proposal:**
- A package of its own, `@crombolo/mcp`, run by `crombolo mcp` over stdio.
- A tool per command, generated from the CLI's own command list: its input schema from its flags,
  its output schema from its output fields, run in-process as `-o json`. A new command is a new
  tool with no work.
- Effects become MCP's hints: read-only commands are marked so, and commands that delete, revert or
  restore are marked destructive, so the agent's app asks the person first.
- `--tools read|content|all` narrows what is offered; machine commands with `access: none`
  (`backup`, `restore`, `database move`, `admin reset-password`) are never offered.

## Decisions

Open, to be asked one at a time before building (the proposal's open decisions):

1. **In 1.0 or after:** built now with its tools held to the CLI's promise in `618`, or after 1.0
   as an addition that changes nothing promised.
2. **Promise:** the tools promised as the commands are, or marked experimental until a later release.
3. **Default set:** `read`, `content` (content, media, translation, inbox, comments) or `all`.
4. **HTTP as well as stdio,** for an agent that cannot start a local process; if so, through the
   remote protocol's sign-in, and inside `622`'s scope.
5. **Resources:** pages and media as MCP resources (`crombolo://page/<key>`) from the start, or tools
   only.

## Acceptance criteria

- [ ] `crombolo mcp` starts an MCP server over stdio on the site in the folder, or with
      `--profile` on a hosted site signed in as the person; it holds no model and calls none.
- [ ] Every command the chosen set covers is a tool, named from the command (`content_publish`),
      with its description, an input schema from its flags and arguments, and an output schema
      from its output fields; a command added later is a tool with no other change.
- [ ] Read-only commands carry `readOnlyHint`, idempotent ones `idempotentHint`, and those that
      delete, revert or restore `destructiveHint`.
- [ ] A tool runs its command as `-o json` and returns its JSON, or its error kind and message, as
      the command line would.
- [ ] `--tools read|content|all` offers that set, the default per decision 3; `access: none`
      commands are in none.
- [ ] Permissions, language permissions and the audit log apply as for the person; the audit
      records a change made through the server as such.
- [ ] Per decisions 4 and 5: HTTP and resources, or neither.
- [ ] `crombolo mcp` is in the CLI reference (`bun run cli:spec`).
- [ ] Tests: every command has a tool whose schema is valid; hints follow effects; a read, a
      change and a refusal run through a real MCP client against a running site, local and with
      `--profile`; machine commands are absent from every set.
- [ ] `docs/mcp.md` says how to connect an agent, what each set offers and what is confirmed
      first; `docs/features.md` and the release notes name it; `618` per decision 2.
