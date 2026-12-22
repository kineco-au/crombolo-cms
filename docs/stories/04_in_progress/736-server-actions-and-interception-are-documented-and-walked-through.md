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

- [x] **The docs:** one guide, `docs/actions.md` (or the actions section of `docs/rendering.md`
      grown into it, whichever reads better, linked from the other), from nothing to a working
      action, in order:
  - [x] writing an action and posting to it from a template's form; `actionState()` and the
        refusals; `crombolo components new actions/<name>`;
  - [x] changing one in a workspace with its form, trying it on the workspace's site, merging it,
        and what a workflow over *Types and code* asks;
  - [x] what a draft action's writes do in a workspace (pages into the workspace, the rest Main's);
  - [x] `interceptable` around one operation, `shows`, `whenIntercepted`, and where it is
        intercepted by default; the card after a post and the log line;
  - [x] wrapping a whole action: the scratch store, what is found in it and what is not, the page
        rendered for the visit, signing in as a scratch member, the e-mail panel, a job listed not
        queued, how long it lasts, and the Temporary records tab;
  - [x] the rule replaced (`interceptIn`, per operation, per action, in the config), the warning
        on the live site, `crombolo status`;
  - [x] `components list --actions`, `components intercept`, `intercept()` in a test with
        `{ scratch }`;
  - [x] what is never intercepted unless wrapped: a developer's own SQL and fetches, and a scratch
        key refused in a real record.
      Each code example is taken from a test or the demo, so it runs as written.
- [x] The reference docs agree with it: `rendering.md`, `writing-components.md`, `workspaces.md`,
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
  Not written yet: their copy awaits the maintainer's approval.
- [ ] Each step is checked against the built back office and commands; its "You'll see" lines quote
      the screens and output exactly; `bun run build:template` after; the demo's tests pass.
- [ ] The drafted copy (the walkthroughs and the guide's opening) is shown to the maintainer and
      approved before it is written.

## Implementation

The docs half, 2026-12-22. The walkthroughs, the demo's pages for them and the approved opening of the
guide are still to do: their copy is with the maintainer.

- **The guide** is `docs/actions.md`. What `docs/rendering.md` ("Server actions" and the sections under
  it), `docs/writing-components.md` and `docs/testing.md` ("Testing a site's own actions") said of
  actions moved there, and each links to it; the headings kept their words, so an anchor changes only its
  file. New in it: the first action and its form, changing one in a workspace step by step, a table of
  what an unwrapped action writes from each place, and what is never intercepted. Its opening is plain
  and is to be replaced once approved.
- **Its examples run.** `tests/docs-actions.test.ts` writes every block that begins with a file's name
  into a site, type-checks it, runs the guide's `bun test` and its two `components intercept` lines, and
  holds what they and `components list --actions` print to what the guide shows.
- **Put right in the reference docs:**
  - `workspaces.md` said a server action on a workspace's host writes to Main, as before story `724`,
    and that a command to try one was to come;
  - `rendering.md` said there is no way to make a member from code (`site().members.register`, `726`),
    and named `join` and `leave` for `addToGroups` and `removeFromGroups`;
  - `features.md` said actions are edited in Main only; `roadmap.md` listed `645` and `646` as to come;
  - `api.md` did not name `interceptable`, its types, `ActionContext` or `ServerAction`;
  - the release notes of `722` said a post still runs Main's action.
- **An operation whose stand-in answers a promise** had to say its type,
  `interceptable<Promise<Payment>>(…)`: TypeScript inferred it from `whenIntercepted` otherwise, and the
  examples before the guide did not compile. It is now taken from the operation alone, so the guide's
  examples say no type.
- **Comments in the code** that pointed at the moved sections name `docs/actions.md`.
