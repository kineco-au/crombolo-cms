# 643 — An MCP server for a person's own agent

**Epic:** P — The command line · **Priority:** should · **Size:** L · **Release:** 1.0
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

Taken 2026-12-18, each asked on its own.

1. **In 1.0,** before `618` writes the promise and `622` tests what ships.
2. **Promised as the commands are:** a tool's name, inputs and outputs follow its command's promise
   for all of 1.x. Generated from the commands, a tool changes only when its command does.
3. **The default set is `content`:** content, media, translation, inbox, comments and the reads that
   go with them. `--tools read` and `--tools all` narrow or widen it. Commands that act on the
   machine (`access: none`: `backup`, `restore`, `database move`, `admin reset-password`) are in no
   set.
4. **Stdio and HTTP.** `crombolo mcp` over stdio, and an endpoint on the site, `/crombolo/mcp`
   (streamable HTTP), for agents that cannot start a local process. This puts an agent-facing
   endpoint on the server, which `179` had taken out; it still holds no model.
5. **On with the remote protocol:** the endpoint is there whenever `CROMBOLO_REMOTE_ACCESS` allows the
   remote, with no switch of its own. Agents sign in as the person with OAuth 2.1, an authorization
   code and PKCE, through the back office's own sign-in, approving the agent by name; agents
   register themselves (dynamic client registration), and the site publishes its OAuth metadata.
   The tokens act as the person and are listed and revoked where remote sign-ins are.
6. **The endpoint runs each call as a child `crombolo <command> -o json`,** pointed back at the site
   as the signed-in person, listing tools from the CLI's published spec read as data. The server
   never loads the CLI, so dependencies stay one-way; each call costs a process start. Stdio runs
   commands in-process.
7. **Tools only:** no MCP resources in 1.0; pages and media can be added as resources in a 1.x
   release without breaking anything.
8. **The design,** approved 2026-12-18 on the
   [design board](https://claude.ai/artifact/S4LvCDt4jY9NEpPSfcq1ki) (private to the maintainer):
   "Allow Claude to act as you?" names the address the agent returns to and offers what it can do,
   Pages and media first, then Look only and Everything you can do, with Allow and Decline; then
   "Claude is allowed" or "Declined". The profile's "Signed-in devices" becomes "Signed in as you",
   listing agents with what they can do beside terminals, each signed out from there. An agent
   over stdio is the terminal it runs in; what an agent can do is changed by signing it out and
   allowing it again.

## Acceptance criteria

- [x] `crombolo mcp` starts an MCP server over stdio on the site in the folder, or with
      `--profile` on a hosted site signed in as the person; it holds no model and calls none.
- [x] Where the remote is allowed, `/crombolo/mcp` answers MCP over streamable HTTP; where it is
      not, it answers 404 like the remote's routes.
- [x] An agent signs in to the endpoint with OAuth 2.1, an authorization code and PKCE (S256
      only), registering itself first; the site publishes its authorization server and protected
      resource metadata; the person approves the agent by name in the back office's sign-in; its
      tokens act as the person, refresh, and are listed and revoked where remote sign-ins are. A
      request without a valid token is 401 with the metadata's address.
- [x] Every command the chosen set covers is a tool, named from the command (`content_publish`),
      with its description, an input schema from its flags and arguments, and an output schema
      from its output fields; a command added later is a tool with no other change, over stdio and
      HTTP alike.
- [x] Read-only commands carry `readOnlyHint`, idempotent ones `idempotentHint`, and those that
      delete, revert or restore `destructiveHint`.
- [x] A tool runs its command as `-o json` and returns its JSON, or its error kind and message, as
      the command line would; over HTTP as a child `crombolo` acting on this site as the person.
- [x] `--tools read|content|all` offers that set, `content` by default; over HTTP the agent's
      sign-in carries the set, `content` unless the person chooses otherwise. `access: none`
      commands are in none.
- [x] The screens as the design board draws them, with a browser test of allowing and declining.
- [x] Permissions, language permissions and the audit log apply as for the person; the audit
      records a change made through MCP as such, with the agent's name.
- [x] The tools are in 1.0's promise (`618`), as the commands they come from.
- [x] `crombolo mcp` is in the CLI reference (`bun run cli:spec`).
- [x] Tests on SQLite and Postgres: every command has a tool whose schema is valid; hints follow
      effects; a read, a change and a refusal through a real MCP client over stdio (local and with
      `--profile`) and over HTTP; the OAuth flow, registration, refresh, revocation and every
      refusal; machine commands absent from every set; the endpoint absent where the remote is not
      allowed.
- [x] `docs/mcp.md` says how to connect an agent over stdio and HTTP, what each set offers and what
      is confirmed first; `remote-protocol.md` the sign-in; `docs/features.md` and the release notes
      name it.
- [x] The walkthrough "Make a page with Claude" (`sites/crombolo-demo/docs/walkthroughs/connect-claude.md`)
      connects Claude Code and has it make and publish a page, and is followed in
      `tests/integration/cli-site.integration.ts` on SQLite and Postgres, with `claude` itself not run.
- [x] An Agents guide on the product site, at `/docs/guides/agents/`, drawn from `docs/mcp.md`.

## Where it is

Built on `story-643`, not yet committed. `docs/mcp.md` has the whole of it.

**What was built**
- `@crombolo/mcp`: tools from the CLI's description of its commands, the sets, the hints, the
  destructive and undoable verb lists (a test fails on an unclassified verb), running a call as a
  child `crombolo`, and the MCP server over stdio and streamable HTTP.
- `crombolo mcp [--tools] [--profile] [--env]`, and the hidden `crombolo mcp tools`, which the
  endpoint reads its tool list from, once per set.
- Migration 138 `AddAgentSignIn` (`agent_client`, `agent_authorization`); OAuth metadata, registration,
  authorize and token at `/crombolo/mcp/*` and `/.well-known/*`; the approval page `/crombolo/agent`;
  agents listed under "Signed in as you" in the profile; the endpoint at `/crombolo/mcp`.
- The audit log notes "through <agent>, over MCP" on every change an agent makes.

**Where it differs from the decisions, and why**
- **Stdio also runs each call as a child `crombolo`,** not in-process (decision 6). Stdout is MCP's
  channel, and a command run in-process writes to it and sets process-wide state (who it acts as, the
  audit context).
- **The remote's level caps the sets over HTTP:** `read` offers Look only; `content` adds Pages and
  media; `all` offers all three. An agent allowed more than the site now allows gets what it allows.
- **Over HTTP, no command that names a file on the site's machine is offered** (files, folders, bundles,
  `--out`, `media import`, `changes stage`), and `--set-file`, `--file` and `--csv` are left out.
- **`database move` is in no set,** beside the `access: none` commands.
- **An agent's token works at the MCP endpoint and nowhere else:** the Management API and the remote
  refuse it. The endpoint's child process acts as the person with the agent's own token.
- **Declining** shows "Declined" and tells the agent in the background, so the page stays put. Its
  content security policy lets it reach that agent's own address and nothing else.
- **Two calls at once per person** over HTTP; a third is refused as a conflict. Each call has a
  two-minute limit and 4 MB of output.
- A user's agent sign-ins are deleted with the user.
- **The walkthrough gained "Let pages go under Home"** (`types update contentPage --allow-child
  contentPage`): on the first site Page is not allowed under Home, and Claude, with Pages and media,
  cannot change a type. "Check it's connected" and "See it" each gained a line, as a walkthrough step
  must say something. The prompt is a `text` block, since a quote would be read as the step's
  "You'll see". The sign-in line names `signed in to`, which is what `crombolo login` prints.

**Tests**
- `tests/mcp-tools.test.ts` (tools, hints, verbs, sets, file commands, argv), `mcp-stdio.test.ts` (a
  real client on stdio), `mcp-cli.test.ts` (stdio as the signed-in person with the audit note, an
  agent's token at the command line, and `--profile` on a hosted site), `mcp-endpoint.test.ts`
  (metadata, registration, PKCE, allow and decline, the code once, refresh, sign-out, the caps, the
  endpoint absent with the remote off, the page's policy, a real client over HTTP).
- `tests/browser/agent-sign-in.browser.ts`: allowing with Look only, and declining.
- The walkthrough in `cli-site.integration.ts`: `crombolo login` approved in the back office over
  HTTP with the password the site printed, then `content_new` and `content_publish` through a real
  MCP client on `bunx crombolo mcp`, the page served, `content show` published and the audit entries
  the administrator's through `claude-code`.
