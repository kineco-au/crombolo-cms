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
- [x] **The walkthroughs**, in the demo's walkthrough format, listed on its index:
  - [x] **Your first server action:** a form on a page posting to an action that saves a member's
        note, with its refusal shown on the page; made with `components new`.
  - [x] **Change an action in a workspace:** change the action and its form in a workspace, try it
        on the workspace's site while the live site runs the old one, see it first in the merge, and
        merge it.
  - [x] **Try it without sending anything:** wrap the e-mail the action sends, post on the
        workspace's site and see "Intercepted, not performed"; then wrap the whole action, register
        as a temporary member, see the reset e-mail, follow it and sign in; see the visit's records
        on the workspace's page and clear them; try it from the command line with
        `components intercept`. As the approved copy has it: what that leaves out is
        [below](#what-the-walkthroughs-leave-out).
  - [ ] The demo holds the action and template each walkthrough starts from, so every step runs
        against `bun run site demo/crombolo`. Not so: they are followed on the bakery instead
        ([below](#what-the-walkthroughs-leave-out)).
- [x] Each step is checked against the built back office and commands; its "You'll see" lines quote
      the screens and output exactly; `bun run build:template` after; the demo's tests pass.
- [x] The drafted copy (the walkthroughs and the guide's opening) is shown to the maintainer and
      approved before it is written.

## Implementation

The docs half, 2026-12-22, in `0.108.0`:

- **The guide** is `docs/actions.md`. What `docs/rendering.md` ("Server actions" and the sections under
  it), `docs/writing-components.md` and `docs/testing.md` ("Testing a site's own actions") said of
  actions moved there, and each links to it; the headings kept their words, so an anchor changes only its
  file. New in it: the first action and its form, changing one in a workspace step by step, a table of
  what an unwrapped action writes from each place, and what is never intercepted.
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

The walkthroughs and the guide's opening, 2026-12-23, their copy approved that day:

- **Three walkthroughs** in `sites/crombolo-demo/docs/walkthroughs`, `way: command-line` with no pair, as
  story `737` decided, and their Spanish in `es/`. The first starts from *Members-only pages*, and each
  of the others from the one before.
- **What they set up:** there is no feature page for server actions, and one needs copy of its own. *Your
  first server action* names *Private pages*, the page about members; the other two name *Workspaces*.
- **Each step was followed** on a new Riverside Bakery made with the published `0.108.0`, in a browser
  where the step is on a page or in the back office.
- **They are followed by a test,** `tests/integration/cli-site.integration.ts`: the forms are sent as a
  member and as someone new, the action is saved in the workspace over HTTP, and the live site is
  asked before and after the merge. Two steps give part of a file, which the test puts where the step says.

### What the walkthroughs leave out

The approved copy is shorter than the criteria, and the guide covers the rest:

- a change to the form beside the action in one workspace: "Changing one in a workspace". The
  walkthrough changes the action alone;
- the reset e-mail, seen, followed and signed in with: `docs/actions.md`, "Following a journey";
- a first post with only the e-mail wrapped, which makes a real member: "Performed only on the live
  site" and "What it writes there". The walkthrough wraps both before anything is posted.

The demo holds no action or template for them. Like those of story `737`, they start from the site
another walkthrough leaves, and make every file themselves.

### Changes to the approved copy

Each makes true what was not. The order numbers and `feature` in the front matter changed too: 20
was *Make a page with Claude*'s, so they are 21, 22 and 23.

#### your-first-server-action.md

The link goes to the page in the reader's language.

Before:

````markdown
[Change an action in a workspace](/walkthroughs/change-an-action-in-a-workspace/)
````

After:

````markdown
[Change an action in a workspace](/docs/walkthroughs/change-an-action-in-a-workspace/)
````

#### change-an-action-in-a-workspace.md

A local site has one address for both, so a browser that opened the workspace's stays in it: the live
site, the step after, showed the workspace's action. The link is changed as above.

Before:

````markdown
> You'll see an address. Open it, sign in, and save "Rye": the page asks for a little more.
````

After:

````markdown
> You'll see an address. Open it in a private window, sign in, and save "Rye": the page asks for a little more.
````

Before:

````markdown
[Try it without sending anything](/walkthroughs/try-it-without-sending-anything/)
````

After:

````markdown
[Try it without sending anything](/docs/walkthroughs/try-it-without-sending-anything/)
````

#### try-it-without-sending-anything.md

The site is running here, and takes the action as it is saved. The guide to server actions has no page
in the demo, whose guides are written for it, so the last step links to the nearest there is.

Before:

````markdown
> You'll see nothing yet: the action is checked when the site starts.
````

After:

````markdown
> You'll see nothing yet: no page uses the action.
````

Before:

````markdown
[Server actions](/docs/guides/actions/) covers changing where an action is held back, and testing one with `bun test`.
````

After:

````markdown
[The components commands](/docs/reference/command-line/components/) also try an action as a signed-in member.
````
