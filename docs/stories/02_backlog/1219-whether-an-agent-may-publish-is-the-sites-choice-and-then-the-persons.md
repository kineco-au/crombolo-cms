# 1219 — Whether an agent may publish is the site’s choice, and then the person’s

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1120

## Story

As an administrator, I want to say whether agents may publish on this site, and as somebody with an agent, I want to say whether mine may, so that nothing goes live by an agent unless we both chose it.

## Context

An agent works on a site as its person, over MCP (`docs/mcp.md`): on the web, allowed in the back office with one of three sets, *Look only*, *Pages and media* (the default) and *Everything you can do*; on a person's machine, by `crombolo mcp --tools read|content|all`.

Until 0.117.x a content command could publish as it saved. Since `1120` only publishing publishes, and `workspace publish` is in the last set alone. It publishes all a workspace holds, types and components included.

**Decided by the maintainer, 2026-12-31,** asked whether the default set should publish: "Let the admins decide whether agent publish is allowed at a site level and let the user decide whether they want it for their agent."

**Decided by the maintainer, 2026-12-31:** it is off, on a new site and an upgraded one, until an administrator turns it on.

**Nothing is built until the maintainer has approved a design board for it:** the site's setting, and the choice where a person allows an agent.

## Plan

An outline, settled with the board.

1. **The site's setting,** for administrators, in the back office and by a command. It governs every set, *Everything you can do* included.
2. **The person's choice:** *Publish* is a choice of its own beside the set, off unless ticked, offered only where the site allows it. It is kept with the agent's sign-in, which needs a migration, and shown in their profile under *Signed in as you*.
3. **On the web the server decides at each call:** an agent publishes only where the site allows it now and its person chose it. Turned off for the site, it ends at once for every agent.
4. **On a person's machine,** `crombolo mcp --publish` offers it, where the site allows it. That is what the agent is offered and not a guard: an agent that can run commands there can run `crombolo workspace publish` as its person.
5. **What publishing is:** every command that makes something live is listed and held to it: `workspace publish`, `changes publish`, `releases` commands that publish or set a time, `site deploy`, and an approval that is the last one and publishes.
6. **Never more than its person:** their rights and the site's workflows are asked as now.
7. **Agents allowed before the upgrade** have not chosen it. The upgrade notes say so.

The setting's command joins the pairs and sequences of `938` only if it changes content; the doc says why it doesn't.

## Acceptance criteria

- [ ] An administrator turns publishing by agents on and off for the site, in the back office and from the command line. Nobody else can. It is off until they do, on a new site and an upgraded one.
- [ ] Someone allowing an agent is offered *Publish* only where the site allows it, and it is off until they tick it.
- [ ] An agent whose person didn't choose it, or on a site that doesn't allow it, is not offered a tool that publishes and is refused if it calls one, in every set.
- [ ] Turned off for the site, an agent already signed in can't publish at its next call.
- [ ] Every command that makes something live is held to it, an approval that publishes among them: a test fails for one that isn't listed.
- [ ] `crombolo mcp --publish` offers the tools that publish where the site allows it, and `docs/mcp.md` says what it doesn't guard.
- [ ] A person's profile says which of their agents may publish.
- [ ] Built to the approved board, with a browser test of allowing an agent with and without it.
- [ ] The release notes have it, with what an agent allowed before the upgrade can and can't do.
