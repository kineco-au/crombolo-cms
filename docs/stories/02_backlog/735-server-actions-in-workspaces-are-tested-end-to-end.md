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

- [ ] `tests/integration/actions-workspaces.integration.ts`, through `crombolo` commands against a
      started site, spawned per step:
  - [ ] **Changed with its form (722, 724):** `components new actions/<name> --workspace` and a
        template changed to post to it; `workspace diff` lists the action under Actions; the
        workspace's site runs the workspace's action while the live site runs Main's; Main's
        action and files are unchanged.
  - [ ] **Following Main (722):** an action Main changes and the workspace did not reads as Main's
        there; one both changed is marked changed in Main, and `workspace update` brings Main's in
        or names the conflict.
  - [ ] **Merged (723):** the merge's dry run lists the action first; someone without Code is
        refused, naming it; the merge with Code writes it, and the live site then runs it.
  - [ ] **A merge that would not load (723):** a workspace removing an action a template in Main
        still imports is refused, naming both files, and nothing is written.
  - [ ] **Approval (723):** a workflow covering *Types and code* sends a workspace holding only an
        action change for approval; approved, it merges. One covering only pages lets it ride along.
  - [ ] **A draft action's page write (724):** an unwrapped action posted on the workspace's site
        makes a page in the workspace, listed by `workspace diff`, not in Main; `workspace undo`
        takes it away.
  - [ ] **The signed field (724):** a post with the field forged, or naming another workspace, is
        refused; a post to a discarded workspace's action answers its error and never runs Main's.
  - [ ] **One wrapped operation (725):** a wrapped e-mail is intercepted on a workspace's site, its
        preview and Main's preview, and sent on the live site; the page after the post lists it; the
        log has one info line, holding nothing of what it `shows`. The same helper called from a
        route handler behaves the same.
  - [ ] **A job (725):** a job queued by a post on a workspace's site runs later with its wrapped
        e-mail intercepted and logged; one queued on the live site sends it.
  - [ ] **A wrapped action and its scratch store (726, 734):** a registration on a workspace's site
        makes no member in `members list`; a later post of the same visit reads the member by key;
        the page a wrapped
        action changed is rendered changed for that visit and as it is for another; a second visit
        does not find the member; the cart really changes and a checkout makes no order;
        `workspace records <name>` lists the visit's records, `--kind` filters them, `--clear`
        clears them; the workspace's merge leaves none.
  - [ ] **A journey (733):** register, see the reset e-mail, follow its link, set a password, sign
        in as the scratch member and open a members-only page; a member created in a wrapped action
        is updated by an unwrapped one in the store; a real page pointed at the scratch member is
        refused, naming it.
  - [ ] **The rule replaced (727):** a config rule that sends from a workspace named UAT sends from
        it and intercepts from another; a rule that would intercept on the live site is warned of
        by `crombolo start` and named by `crombolo status`, and an operation it intercepts there is
        a warning in the log while the visitor is answered as if it were done.
  - [ ] **Seen and tried (728):** `components list --actions` names what each action intercepts
        and its rule; `components intercept <action> field=value` prints what was intercepted and
        sends nothing; with `--scratch <file>` a second step finds what the first made.
- [ ] **A site that wraps nothing** — a separate file, or a block on a site with no wrapped code
      and no rule: posts on the live site and in Main's preview behave as before; no card, no log
      line, no warning at start, nothing in `crombolo status`, no scratch store and no Temporary
      records; members, entries and e-mail are real, as they were.
- [ ] A review of the unit suites for the same negative case, listing in this story each feature of
      `722`–`728`, `733` and `734` and the test that shows a site wrapping nothing unaffected,
      adding any missing.
- [ ] Runs in `bun run test:integration` (SQLite) and on Postgres in CI; `docs/testing.md` lists
      the new file, and "One database only" any part that runs on one.
