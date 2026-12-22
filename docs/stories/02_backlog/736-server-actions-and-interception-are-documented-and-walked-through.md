# 736 — Server actions and interception are documented and walked through

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** 722, 723, 724, 725, 726, 727, 728, 733, 734, 735

## Story

As a developer trying crombolo, I want the docs and the demo site to show me how to set up a
server action, change it in a workspace and wrap what it does so that nothing real happens off the
live site, so that I can use them without piecing it together from each story.

## Context

Asked 2026-12-22, for after stories `722`–`735` and before the release. Each story updates the
reference docs for what it built; none says how the pieces fit together, start to finish. The demo
site's walkthroughs are pages under `sites/crombolo-demo/content/pages/home/walkthroughs/`, picked
by topic (story `613`); none covers server actions. Story `688` is the pattern: copy drafted,
shown to the maintainer, then written.

## Acceptance criteria

- [ ] **The docs:** one guide, `docs/actions.md` (or the actions section of `docs/rendering.md`
      grown into it, whichever reads better, linked from the other), from nothing to a working
      action, in order:
  - [ ] writing an action and posting to it from a template's form; `actionState()` and the
        refusals; `crombolo components new actions/<name>`;
  - [ ] changing one in a workspace with its form, trying it on the workspace's site, merging it,
        and what a workflow over *Types and code* asks;
  - [ ] what a draft action's writes do in a workspace (pages into the workspace, the rest Main's);
  - [ ] `interceptable` around one operation, `shows`, `whenIntercepted`, and where it is
        intercepted by default; the card after a post and the log line;
  - [ ] wrapping a whole action: the scratch store, what is found in it and what is not, the page
        rendered for the visit, signing in as a scratch member, the e-mail panel, a job listed not
        queued, how long it lasts, and the Temporary records tab;
  - [ ] the rule replaced (`interceptIn`, per operation, per action, in the config), the warning
        on the live site, `crombolo status`;
  - [ ] `components list --actions`, `components intercept`, `intercept()` in a test with
        `{ scratch }`;
  - [ ] what is never intercepted unless wrapped: a developer's own SQL and fetches, and a scratch
        key refused in a real record.
      Each code example is taken from a test or the demo, so it runs as written.
- [ ] The reference docs agree with it: `rendering.md`, `writing-components.md`, `workspaces.md`,
      `changes.md`, `workflows.md`, `permissions.md`, `operations.md`, the CLI reference; anything
      a story left saying "to come" or naming an earlier name (`effect`, `held`, `simulated`) is
      put right.
- [ ] **The walkthroughs**, in the demo's walkthrough format, listed on its index:
  - [ ] **Your first server action:** a form on a page posting to an action that saves a member's
        note, with its refusal shown on the page; made with `components new`.
  - [ ] **Change an action in a workspace:** change the action and its form in a workspace, try it
        on the workspace's site while the live site runs the old one, see it first in the merge, and
        merge it.
  - [ ] **Try it without sending anything:** wrap the e-mail the action sends, post on the
        workspace's site and see "Intercepted, not performed"; then wrap the whole action, register
        as a temporary member, see the reset e-mail, follow it and sign in; see the visit's records
        on the workspace's page and clear them; try it from the command line with
        `components intercept`.
  - [ ] The demo holds the action and template each walkthrough starts from, so every step runs
        against `bun run site demo/crombolo`.
- [ ] Each step is checked against the built back office and commands; its "You'll see" lines quote
      the screens and output exactly; `bun run build:template` after; the demo's tests pass.
- [ ] The drafted copy (the walkthroughs and the guide's opening) is shown to the maintainer and
      approved before it is written.
