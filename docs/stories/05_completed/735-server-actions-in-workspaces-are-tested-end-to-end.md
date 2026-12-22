# 735 — Server actions in workspaces are tested end to end

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** 722, 723, 724, 725, 726, 727, 728, 733, 734

## Story

As the maintainer releasing server actions in workspaces, I want their main journeys tested end to
end through the command line and a running site, and a site that wraps nothing shown to work as it
did, so that the release breaks neither the new path nor the sites that never use it.

## Context

Asked 2026-12-22. Each of stories `722`–`728`, `733` and `734` has its unit and route tests and a
browser test of its screen; none walks a whole journey through the real CLI against a site run
with `crombolo start`, as `tests/integration/*.integration.ts` do (`docs/testing.md`, "The CLI,
end to end"). Story `686` did the same for approvals per workspace, and is the pattern: one site,
the folder's own command line spawned per step as each person, signed in by the device grant
(`tests/integration/support/started-site.ts`), asserting the command line's words and exit codes
and what the running site serves.

E-mail goes through the site's test e-mail port, so a test can say what was sent and what was not.

## Acceptance criteria

- [x] `tests/integration/actions-workspaces.integration.ts`, through `crombolo` commands against a
      started site, spawned per step:
  - [x] **Changed with its form (722, 724):** `components new actions/<name> --workspace` and a
        template changed to post to it; `workspace diff` lists the action under Actions; the
        workspace's site runs the workspace's action while the live site runs Main's; Main's
        action and files are unchanged.
  - [x] **Following Main (722):** an action Main changes and the workspace did not reads as Main's
        there; one both changed is marked changed in Main, and `workspace update` brings Main's in
        or names the conflict. *It follows as the workspace is next worked in, as stories `558` and
        `722` decided, so a visit to its site alone does not bring Main's change in.*
  - [x] **Merged (723):** the merge's dry run lists the action first; someone without Code is
        refused, naming it; the merge with Code writes it, and the live site then runs it.
  - [x] **A merge that would not load (723):** a workspace removing an action a template in Main
        still imports is refused, naming both files, and nothing is written.
  - [x] **Approval (723):** a workflow covering *Types and code* sends a workspace holding only an
        action change for approval; approved, it merges. One covering only pages lets it ride along.
  - [x] **A draft action's page write (724):** an unwrapped action posted on the workspace's site
        makes a page in the workspace, listed by `workspace diff`, not in Main; `workspace undo`
        takes it away.
  - [x] **The signed field (724):** a post with the field forged, or naming another workspace, is
        refused; a post to a discarded workspace's action answers its error and never runs Main's.
  - [x] **One wrapped operation (725):** a wrapped e-mail is intercepted on a workspace's site, its
        preview and Main's preview, and sent on the live site; the page after the post lists it; the
        log has one info line, holding nothing of what it `shows`. The same helper called from a
        route handler behaves the same.
  - [x] **A job (725):** a job queued by a post on a workspace's site runs later with its wrapped
        e-mail intercepted and logged; one queued on the live site sends it.
  - [x] **A wrapped action and its scratch store (726, 734):** a registration on a workspace's site
        makes no member in `members list`; a later post of the same visit reads the member by key;
        the page a wrapped
        action changed is rendered changed for that visit and as it is for another; a second visit
        does not find the member; the cart really changes and a checkout makes no order;
        `workspace records <name>` lists the visit's records, `--kind` filters them, `--clear`
        clears them; the workspace's merge leaves none. *The member is read by key once signed in
        as them: a visitor reads no member, a temporary one or a real one (`docs/rendering.md`,
        "Members"). A checkout makes a temporary order since story `738`: the scenario below.*
  - [x] **A journey (733):** register, see the reset e-mail, follow its link, set a password, sign
        in as the scratch member and open a members-only page; a member created in a wrapped action
        is updated by an unwrapped one in the store; a real page pointed at the scratch member is
        refused, naming it. *They sign in through the site's sign-in form, as story `733` decided;
        signing in from an action is story `754`.*
  - [x] **The rule replaced (727):** a config rule that sends from a workspace named UAT sends from
        it and intercepts from another; a rule that would intercept on the live site is warned of
        by `crombolo start` and named by `crombolo status`, and an operation it intercepts there is
        a warning in the log while the visitor is answered as if it were done.
  - [x] **Seen and tried (728):** `components list --actions` names what each action intercepts
        and its rule; `components intercept <action> field=value` prints what was intercepted and
        sends nothing; with `--scratch <file>` a second step finds what the first made.
  - [x] **A checkout (738):** off the live site the cart's checkout is Crombolo's own; followed, the
        shop is asked what the cart holds and nothing else, a temporary order is shown, and
        `workspace records --kind order` lists it; on the live site the checkout is the shop's.
        *Added 2026-12-22.*
  - [x] **Islands (755):** a workspace that changed an island's component has a manifest and files
        of its own, answered on its site to someone let in, and to nobody on the live site, on
        another workspace's site or let into neither. *Added 2026-12-22.*
  - [x] **A used preview link (757):** its holder sees the label on every page of Main, and what is
        wrapped is intercepted on a page beside the one it was made for; *Exit preview* makes the
        live site real again. *Added 2026-12-22.*
- [x] **A site that wraps nothing** — a separate file, or a block on a site with no wrapped code
      and no rule: posts on the live site and in Main's preview behave as before; no card, no log
      line, no warning at start, nothing in `crombolo status`, no scratch store and no Temporary
      records; members, entries and e-mail are real, as they were.
- [x] A review of the unit suites for the same negative case, listing in this story each feature of
      `722`–`728`, `733` and `734` and the test that shows a site wrapping nothing unaffected,
      adding any missing.
- [ ] Runs in `bun run test:integration` (SQLite) and on Postgres in CI; `docs/testing.md` lists
      the new file, and "One database only" any part that runs on one. *Both files run on SQLite
      and are listed; no part runs on one database only. Both are in
      `test:integration:postgres`, not run on Postgres yet: CI runs them.*

## Implementation

Built on `story-735`, 2026-12-22. No migration.

- **`tests/integration/actions-workspaces.integration.ts`**: one site run with `crombolo start`,
  each workspace on a host of its own (`workspacesHost`), and the folder's command line spawned per
  step, as the administrator, an editor without Code and an approver. It shares one site across its
  18 tests, each with workspaces and addresses of its own, and starts the same site again for the
  last, whose config has the rule `workspace !== 'UAT'`: one rule that sends from UAT, intercepts
  from another workspace, and is the mistake that stops the live site.
- **`tests/integration/support/visitor.ts`** (`Visitor`): a browser with no script. It keeps its
  cookies, asks for its host by `Host`, and posts a form as the page drew it, its hidden fields
  read from the markup, so no test makes the signed field itself. `Visitor.at` follows the address
  `crombolo workspace address` prints.
- **`StartedSite`** (`support/started-site.ts`) gains `visitor`, `onSite`, `previewing`, `save`,
  `logged`, `printed` and `halt`.
- **What is really sent** is written to a file by the site's one mail function, which Crombolo's
  e-mail port calls too; what the sample shop is asked, to another. A workspace's own process
  writes to the same file as the site does.
- **A file's text is saved over HTTP as the back office saves it.** `components new` makes an
  action; no command changes a component's text.
- **`tests/integration/no-interceptions.integration.ts`**: the negative case, a site of its own. It
  registers a member, makes a page, sends an entry of a Crombolo form and resets a password, from
  the live site and from Main's preview, and does the first two on a workspace's site. The scratch
  store is read once the site has stopped.
- **Time**, on SQLite in Docker: the two files take about 100 seconds together (98
  and 100 in the last two runs): 65 in the first's tests, 14 in the second's, the rest setting the
  two sites up.

### Found while building, and fixed

- **A command run in a running site's folder made its pages answer 404** (story `386`'s command
  line; story `686` saw it and left it). `crombolo workspace …` makes a server of its own in the
  folder, and a server clears the views' cache as it starts: the one the running site was rendering
  from. Where a command before it had changed the site's files, the site had no templates until it
  took new ones.
  Such a server now leaves the cache (`besideSite`, `ServerOptions`; `beside`, `ViewSnapshots`).
  `tests/view-snapshots.test.ts` "is left as it is by a command run beside the site…", and a step of
  the approvals' test here; both fail without the change.

### Found while building, not fixed

- **A component saved in Main through the back office's file API is not taken at once.** An action
  module, shared code and a client module (`PUT …/partial-view/…`) wait for the site's next look at
  its folder, as a deploy does, up to about ten seconds after its last change; other servers are
  not told. A page type's own template is taken before its save answers (`onViewsChange`), and
  `docs/rendering.md` says only that a "template" is. Every save would then count towards the limit
  on generations, so it is left for the maintainer to decide.
- **A visit to a workspace's site does not bring Main's changes into it.** An action (or a type) it
  has not changed follows Main as the workspace is next worked in, by the back office or a command,
  as `docs/workspaces.md` says. Until then its site runs the action as Main had it.
- **`<Form form={contact}>`, given the form imported from its file,** fails to draw: "undefined is
  not an object (evaluating 'field.values.map')". `docs/forms.md`, "A form's component", offers it.
  A form picked by a page works. It is story `096`'s, and not about actions.
- **A worker or a second server started in one folder** clears the same cache as it starts, as
  before.

### The negative case in the unit suites

Each feature and the test that shows a site wrapping nothing unaffected:

| Story | What a site that wraps nothing keeps | Test |
| --- | --- | --- |
| 722 | a workspace that changed no component runs Main's actions; Main's files are its own | `workspace-action-posts.test.ts` "a workspace that changed no component runs Main's action, as the workspace"; `actions-backoffice.test.ts` "one is saved there with Code…; Main keeps its own" |
| 722 | the upgrade changes no action of Main's | `workspace-actions-migration.test.ts` "every open workspace holds Main’s actions…" |
| 723 | a merge leaves an action it did not change; a workflow of pages stops none | `actions-backoffice.test.ts` "one Main changed and the workspace did not is left as Main has it"; `workflow-kinds.test.ts` "a workflow of pages only lets an action ride along (story 723)" |
| 724 | the live site draws no signed field and runs Main's action, whatever cookies come | `workspace-action-posts.test.ts` "runs the workspace's action in its process, with its form; Main answers with Main's" and "on a site with no workspace hosts, a workspace's cookie never chooses the action" |
| 725 | an unwrapped action runs, listed and logged nowhere: live, on a workspace's site, in Main's preview | `interceptable-posts.test.ts` "an action that wraps nothing is untouched, on the live site and off it" |
| 725 | the live site's pages are shared and kept as before | `interceptable-pages.test.ts` "on the live site it is performed, and the page is as it was" |
| 725 | a job from the live site, a schedule or nothing performs; one queued before the upgrade is the live site's | `interceptable-posts.test.ts` "queued on the live site, or by nothing, it performs"; `job-places-migration.test.ts` |
| 726 | an unwrapped write from a workspace's site is the workspace's, and from Main's preview is Main's, with no visit begun | `interceptable-scratch.test.ts` "an action that is not wrapped is untouched…" and "nor from Main's preview…" (added) |
| 726 | a request with no visit reads nothing of the store | `scratch-visits.test.ts` "a request without one is told so before anything is read" |
| 727 | the default rule never intercepts on the live site; no start, check or `status` warns | `interceptable-rules.test.ts` "intercepts everywhere but the live site", "the default and a rule that never intercepts there are not warned of" and "crombolo status names each action whose rule would, and says nothing of the default" |
| 728 | an action reads "Nothing" with no rule, and trying it is refused | `action-interceptions.test.ts` "wrapped whole, an operation through an import, both, or nothing"; `intercept.test.ts` "components list --actions prints what the back office lists" and "it refuses what would run for real, and what it cannot read" |
| 733 | a live member signs in, and is sent their reset, for real, off the live site too | `scratch-journey.test.ts` "a member the live site has signs in for real, in place of the store’s" and "a real member is sent theirs, and a real link does not reach the store" |
| 734 | nothing is listed | `workspace-records-cli.test.ts` "--clear destroys the person’s own…" ("no temporary records"); `no-interceptions.integration.ts` |

Missing, and added: nothing showed an unwrapped write posted from Main's preview reaching Main with
no visit begun.
