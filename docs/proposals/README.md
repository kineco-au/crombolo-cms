# Crombolo — proposals

Ideas worth keeping that nobody has decided to build. A proposal records the
problem, the design as far as it was thought through, the alternatives, what it
would cost and what is still open, so the thinking is not lost and not redone.

A proposal is not planned work. Planned work is a story
([`../stories/README.md`](../stories/README.md)); the docs at the root of `docs/`
describe what exists. Nothing here is a commitment, and no story number is taken
until a proposal is accepted.

## How this directory works

- **One file per proposal,** named for what it proposes.
- **Each opens with its status and date:** `proposed`, `accepted` (with the stories
  cut from it), or `declined` (with why). A declined proposal stays, for the analysis.
- **Each has the same shape:** the problem, the proposal, alternatives considered,
  pros and cons, a recommendation, open decisions, and an outline of the work in
  enough detail to cut stories from.
- **When one is accepted** its work is written up as stories, the proposal names
  them, and the detail lives in the stories from then on.

## Proposals

| Proposal | Status | Date |
|---|---|---|
| [Types and templates: one template per type, definitions in TypeScript](types-and-templates.md) | accepted, stories `496`–`509` | 2026-12-04 |
| [Design: one tree in place of Structure and Code, with content types in one list](structure-one-tree.md) | accepted, stories `520`–`527` | 2026-12-06 |
| [Commerce: products from a commerce platform, Shopify first](commerce-shopify.md) | accepted, stories `565`–`576` | 2026-12-13 |
| [Upgrades: most releases safe to run beside the last](upgrades-beside-the-last-release.md) | proposed | 2026-12-18 |
| [Approvals: a workspace goes through a workflow as one piece of work](approvals-per-workspace.md) | accepted, stories `664`–`676` | 2026-12-18 |
| [Server actions: kept with the site's components, and in the back office](actions-in-components.md) | accepted, stories `644`–`646` | 2026-12-18 |
| [An MCP server: the site's operations for a person's own agent](mcp-server.md) | accepted, story `643` | 2026-12-18 |
| [Server actions: run in a worker of their own, swapped when they change](actions-in-workers.md) | accepted for after 1.0, stories `647`–`649` | 2026-12-18 |
| [Permissions: a dead verb, media in steps, what a bundle may bring, and the Site gate](permissions-tidy-up.md) | proposed | 2026-12-20 |
| [Workflows: steps that do things, with approval as one kind of step](workflow-steps.md) | proposed, decisions to be confirmed | 2026-12-20 |
| [Server actions: changed in a workspace, with operations its developer can have intercepted off the live site](actions-in-workspaces.md) | accepted, stories `722`–`728`, `733` and `734`; decisions open in each | 2026-12-22 |
| [Forms: a form is a component over a type and an action](forms-through-actions.md) | accepted, stories `740`–`753`; decisions open in each | 2026-12-23 |
| [Preview: tools for a developer, behind a switch](developer-tools-in-preview.md) | accepted, stories `799`–`807`, planned | 2026-12-23 |
| [Recipes: start a page from a working example](page-recipes.md) | proposed | 2026-12-23 |
| [Route handlers and middleware: listed in the back office, then kept with the site's components](routes-in-components.md) | accepted, stories `767`–`773` | 2026-12-23 |
| [Scheduled releases: a workspace merged at a time, and several together](scheduled-releases.md) | accepted, stories `787`–`792`; decisions open in each | 2026-12-24 |
| [Publishing from a site's own back-office code](publishing-in-back-office-code.md) | the calls accepted, story `785`; the rest proposed | 2026-12-24 |
| [Debugging: breakpoints in a site's own code, on the developer's machine](debugging-a-site-locally.md) | parked, before its trial | 2026-12-24 |
| [Slack: approve, release and comment without leaving it](slack.md) | accepted, stories `878`–`885`: notifications and approvals; the rest proposed | 2026-12-26 |
| [Stability: one place for each rule about where content is](one-place-for-each-rule.md) | accepted, stories `1087`–`1099`, and `1102`–`1107` after it | 2026-12-30 |
| [Less to keep in step: more simplifications for 0.119.0](less-to-keep-in-step.md) | accepted, stories `1172`–`1185`; decisions open in `1172`, `1175`, `1180` | 2026-12-31 |
| [Decisions apart from reads and writes: long functions for 0.119.0](decisions-apart-from-reads-and-writes.md) | accepted, stories `1186`–`1202`, built first in 0.119.0 | 2026-12-31 |
| [Main is read only: it changes when a workspace is published](no-drafts-in-main.md) | accepted for 0.118.0, design approved; stories `1114` to `1125` | 2026-12-30 |
| [A workspace holds only the types it changes](workspace-types-as-changes.md) | proposed, a trial first | 2026-12-30 |
| [A model in six sentences: a workspace before publishing, a change after, and a short list of settings](a-model-in-six-sentences.md) | accepted, for 0.119.0 | 2027-01-01 |
| [A type changed in a hosted site's workspace with one command](types-to-a-sites-workspace.md) | proposed | 2027-01-01 |
