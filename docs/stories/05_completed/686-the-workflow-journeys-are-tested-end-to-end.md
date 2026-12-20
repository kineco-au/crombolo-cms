# 686 — The workflow journeys are tested end to end

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** 676, 683, 684, 685, 687, 689

## Story

As the maintainer releasing approvals per workspace, I want its main journeys tested end to end
through the command line, and a site with no workflow shown to work exactly as before, so that the
release neither breaks the new path nor the sites that never set one up.

## Context

Asked 2026-12-20, before the release of stories `664`–`685`. Each story has unit and route tests;
none walks a whole journey through the real CLI as `tests/integration/*.integration.ts` do
(`docs/testing.md`, "The CLI, end to end"). Several stories changed what a site without workflows
meets (669's gate, 670's removal of the own workspace, 671's default, 674's move to Settings,
682's check on rights): each said nothing changes there, but no one test says it for all of them.

## Acceptance criteria

- [x] `tests/integration/workflows.integration.ts`, through `crombolo` commands against a started
      site, spawned per step:
  - [x] **Send and approve:** a workflow covering a branch; a covered change in Main refused naming
        it; the change made with `--workspace`; `workspace send`; the approver marks and approves
        (`approvals show|mark|approve`); the workspace merges and the page is published; the change
        records who approved.
  - [x] **Send back and resend:** a rejection with a note; `workspace status` shows the mark; the
        owner changes the item and sends again; approval merges it.
  - [x] **Two stages and two workflows:** both must approve; one sending back sends all back.
  - [x] **A publisher's skip** where the workflow allows it, and refused where it doesn't.
  - [x] **An administrator's merge without approval** with a reason, and refused without one.
  - [x] **A kind:** a media workflow needing approval for a workspace of media only.
  - [x] **Rights taken away:** a group losing a permission refused until `--new-owner`, then the
        waiting workspace's approval merging as the new owner.
  - [x] **Import:** a bundle with a covered page left out and listed; `--skip-workflows` writes it.
- [x] **No workflow set up** — a separate file, or a block run on a site with no workflow file,
      showing nothing new is asked: content saved, published, scheduled, moved and deleted in Main;
      a workspace merged directly (no send); `site apply` and `site import` write every page with
      nothing left out; changing a group's rights asks for no new owner; no workflow, request or
      approval line appears in `workspace status`, `inbox` or `upgrade check`.
- [x] A review of the unit suites for the same negative case, listing in the story each feature of
      `664`–`685` and the test that shows a site without workflows unaffected, adding any missing.
- [x] Runs in `bun run test:integration` (SQLite) and on Postgres in CI; `docs/testing.md` lists the
      new file.

## Implementation notes

- **`tests/integration/workflows.integration.ts`** — one site, run with `crombolo start`, and the
  folder's own command line spawned per step beside it, as each person: an editor who sends
  (Ada), an author whose rights are taken away (Wren), and approvers in groups of the site's own
  (Legal, Brand, Editorial, Media team), all made with `users groups new` and `users invite`,
  each password set through the invitation's link and each signed in by the device grant
  through the running site (`tests/integration/support/started-site.ts`, `StartedSite`). The
  workflows are set in Main with `workflows new|update|stage add`: *Policy sign-off* over the
  `/Home/Policies` branch (Legal, then Brand), *Notice review* over the notice type (Editorial,
  publishers may skip), and later *Media review* over media. Each journey asserts the command
  line's words and exit codes, the request's state from `approvals list`, and the page as the
  running site serves it; the last test asserts the approval webhook heard each step.
- **`tests/integration/no-workflows.integration.ts`** — the negative case as one journey run
  twice: on a site that never set a workflow up, and on one with workflows over a branch, two
  types and media, turned off with `workflows off --keep`. A webhook hears every approval event
  and `ContentPublish`; a page published last is heard, and no approval event is.
- **Both run on Postgres in CI** (`test:integration:postgres`); locally on SQLite only, per
  `docs/testing.md`, which lists them.
- **Found while building, and fixed:** `workflows update --branch /Home/Policies` wrote the path
  as typed into the file, where a branch is kept by its root page's key, so the workflow covered
  nothing and said nothing (`workflows show` printed the path back). `--branch` and
  `--remove-branch` now take a path or a key and write the key, refusing a path that names no
  page (`tests/workflow-definitions.test.ts`). `workflows list` never parsed its arguments and
  printed oclif's warning on every run; it does now.
- **Found while building, not fixed (outside this story):**
  - A running site answered its first request `404 Not Found` once, for every page, after the
    command line had changed files under `components/` (here `workflows new` and `webhooks new`)
    and no request had come in between; the log shows *Views changed: generation … to …* at that
    request, and the next request is served. Reproduced three times in a row with the order of
    this file's first test; any request in between hides it. The integration files wait for a
    page with `serves`, which retries.
  - Once, `approvals list --history` run just after a refused `workspace merge
    --without-approval` failed with *Someone else is changing this content right now* (exit 1,
    kind `internal`), the running server holding SQLite's write lock as the command booted. Not
    seen again in the runs since.
- **Docs:** `docs/workflows.md` said a site with workflows turned off has story 682's check ask
  for no new owner. The check is not about workflows: off, as on a site without them, it still
  asks where someone could no longer make their own workspace's changes, and with no approval to
  stand in for Publish, taking Publish away can now strand a workspace that publishes. The
  sentence now says so. The journey's step is a group losing a permission its owners' workspaces
  do not need, which asks nothing.

### Decisions taken while building (the maintainer away)

- **A separate file** for the negative case, holding both the never-set-up and the turned-off
  site, rather than a block in `workflows.integration.ts`; `tests/workflows-off-cli.test.ts`
  keeps its own copy of the journey for the unit suite.
- **The command line in the site's folder beside the running site**, not `--profile`: the
  commands that change pages (`content new|update|move|delete`, `media import`) act on a folder's
  site only, and a hosted site is never published from the command line (story 240).
- **"The change records who approved"** is read through `crombolo changes <id>` as the
  administrator (it needs Pull), the merged request's `changeKey`.
- **Refused without a reason**: `workspace merge --without-approval` with no `--reason` is a
  usage error before the site is asked; with a blank reason the site refuses it in its own words
  (*Give a reason to publish without approval.*). Both are asserted.

### The negative case in the unit suites

Each feature of `664`–`691` and the unit test showing a site without workflows unaffected:

| Story | What a site without workflows keeps | Test |
| --- | --- | --- |
| 664 | a workspace is not sent; it merges directly | `workspace-requests.test.ts` "a workspace no workflow covers is not sent: it merges as now"; `workspace-requests-cli.test.ts` "a workspace no workflow covers is merged instead" |
| 665 | merging still needs Publish, as before | `workspace-requests.test.ts` "a page no workflow covers still needs Publish…" |
| 666 | no request in the Inbox; `approvals/active` false | `workflows-off.test.ts` "no approval webhook, never set up or turned off" (added) and "…every gate is open…" |
| 667 | `workspace status` shows no marks | `workspace-requests-cli.test.ts` (story 667: before sending, nothing marked); `workflows-off-cli.test.ts` |
| 668 | the bar's main button is Merge | `workspace-backoffice.test.ts` "the bar's main button: … else Merge" |
| 669 | Main takes every change; an import leaves nothing out | `exchange-workflows.test.ts` "a page no workflow covers publishes as before"; `site-bundle-workflows.test.ts` "a site with no workflows exports and imports as before"; the content suites, none of which set a workflow up |
| 670 | — (the own workspace went for every site; not about workflows) | `workspace-*.test.ts` |
| 671 | asking to skip with nothing to skip saves and publishes as ever | `workflows-off.test.ts` "no approval webhook, never set up or turned off" (added) |
| 672 | — (only offered where a workflow covers something) | `without-approval.test.ts` "a site that turns it off" |
| 673 | a workspace of media merges directly | `workspace-media.test.ts` (no workflow set up) |
| 674 | — (where workflows are set; a site with none lists none) | `workflows-in-main.test.ts` |
| 675 | comments in a workspace as before | `page-comments.test.ts` "each workspace has its own, for its members alone, and an open one blocks no merge" (no workflow set up) |
| 676 | no approval webhook | `workflows-off.test.ts` "no approval webhook, never set up or turned off" (added) |
| 677–681, 683, 685 | — (workspace features that do not read workflows) | their own suites, none of which set one up |
| 682 | a new owner asked only where someone could no longer make their changes | `workspace-handover-cli.test.ts` (no workflow set up); `no-workflows.integration.ts` |
| 684 | Main takes media, Library, types and settings | `kinds-in-main.test.ts` "a site no workflow names a kind of is as it was" |
| 687 | off, every gate is open | `workflows-off.test.ts` "…every gate is open…", `workflows-off-cli.test.ts` |
| 689 | a site's file exports and imports as before | `site-bundle-workflows.test.ts` "a site with no workflows exports and imports as before" |
| 691 | a page no workflow covers rolls back in Main | `workspace-rollback.test.ts` "a page no workflow covers rolls back in Main as before" |

Missing, and added: nothing asserted that approval webhooks stay silent, nor that a write asking
to skip with nothing covering it goes ahead, nor (never set up) that the Inbox and
`approvals/active` say nothing of approvals; `tests/workflows-off.test.ts` now does, on both
databases, for a site that never set a workflow up and one that turned them off.
