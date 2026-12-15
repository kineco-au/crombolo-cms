# 601 — A release is tried against the one before it

**Epic:** I — Hardening · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As someone running a site on several nodes, I want each release tried against the running code
of the release before it, so that when it says its migrations are `compatible` I can upgrade
one node at a time and the nodes not yet upgraded keep working.

## Context

Asked for 2026-12-15 by the maintainer of a host that runs sites on several nodes.

**What is promised.** A release declares `"migrations": "compatible"` in the
`@crombolo/crombolo` manifest when every migration it ships is an expand, and the release
before then keeps working on the upgraded database
([`packaging-and-upgrades.md`](../../packaging-and-upgrades.md), "What a release may change, and
what it declares").

**What checks it.** Read 2026-12-15:
- `migrationCompatibility` derives the declaration from each migration's `kind`. The plan's
  lint, `tests/migrations.test.ts` and `release:publish` all compare with that same `kind`.
  None looks at what `up()` does, so a column drop labelled `expand` passes them all. The host
  reports seeing that on 0.21.0; it has not been tried again since.
- Story `468` lets the release before start on a database ahead by expands. Its tests use
  steps made by hand, not a release.
- `tests/integration/from-packages.integration.ts` (story `536`) packs every package and
  serves them from a registry it runs, which is most of what is needed to install a candidate
  that is not on npm. It tries one version, not two.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **It runs in CI on `main`, for release commits only:** the run a `--release` commit starts.
   The tag is refused unless it passed, so a failure costs no version number.
2. **A candidate is tried against two releases:** the newest published, and the newest patch of
   the minor before the candidate's. Often they are the same one, and it runs once. Hosts do
   skip releases: one went from 0.99.2 to 0.100.1.
3. **The GitHub release names the versions and links the run,** and `release:version` writes the
   versions into that release's section of `docs/release-notes.md`. That line is written before
   the check has run, and is true because a failure stops the release.
4. **No switch skips it.** A release that says `compatible` is always tried. One with a breaking
   release between the two versions is not, and says so.

## Plan

Read from the code 2026-12-15, not run. In the order to build:

1. **Which versions** (`scripts/release-beside.ts`, pure, over npm's version list). For
   candidate `0.101.1`: `0.101.0` and `0.100.1`; for `0.101.0`: `0.100.1` alone. Prereleases and
   anything not below the candidate are left out. A pair is skipped, with the reason, when the
   candidate or any release between the two declares `breaking`, or declares nothing.
2. **A registry with two versions.** The registry in `from-packages.integration.ts` moves to
   `tests/integration/support/registry.ts` and is used by both. It answers for `@crombolo/*`
   with the packed candidate only, as now. The older release is installed from npm itself, in a
   folder and a Bun cache of its own, so neither can pick up the other's packages.
3. **The check** (`bun run release:beside --against newest|previous-minor`), on Postgres:
   1. The older release's CLI makes a site from its `basic` template. Its server
      (`CROMBOLO_ROLE=api`) and renderer (`CROMBOLO_ROLE=web`) start on a fresh database. A
      page is published, and the renderer serves it.
   2. A copy of the site folder has the candidate installed, and runs `crombolo upgrade`, while
      both old nodes keep running.
   3. A second page is published through the old server, and the old renderer serves it. So is a
      change to the first page, as an update touches rows the upgrade may have altered.
   4. The candidate's server starts beside them and publishes a third page, and the old renderer
      serves it. This is the middle of a node-by-node upgrade, and the messages that tell a
      renderer of a publish are then written by the new release and read by the old.
   5. Both old nodes are restarted, and serve all three pages (story `468`).
   Each step has a name, and a failure prints it with the two versions and the nodes' output.
   It writes what it did to a small JSON file: the versions, and passed or skipped and why.
4. **CI.** A job `beside (newest)` and one `beside (previous-minor)`, with `--release` as the
   condition the load tests have. The second passes at once, saying so, when both are the same
   release. Each keeps its JSON file as an artifact. Expected to take minutes each, judging by
   the packed-packages test; to be measured.
5. **The gate.** `ciProblem` (`scripts/release-verify-ci.ts`) also requires both jobs, whatever
   the commit's message says.
6. **What a release says.** `release:version` writes "Tried beside 0.101.0 and 0.100.1.", or why
   not, under the release's heading, replacing the line if the version is set again. The check
   fails when that line names other versions than it tried. The Release workflow reads the
   artifacts and puts the same line, with the run's address, on the GitHub release; its publish
   job needs `actions: read` for that.
7. **Shown to work.** In a worktree that is thrown away, a migration labelled `expand` that
   drops a column publishing uses. The existing lint and tests should pass it, and step 3 of
   the check fail. What was dropped and what it printed go in "As built".
8. **Docs:** `docs/packaging-and-upgrades.md`, `docs/testing.md`, `AGENTS.md` ("Releasing") and
   the release skill.

**Tests.** Unit tests for the choice of versions, the skips, the release-notes line and the
gate. The check itself is run locally once through docker for each kind of pair, and is not part
of `bun run test:integration`.

**Risks.**
- **Old releases are fixed as they are.** If an older release fails for a reason of its own,
  nothing can be changed in it. The check should use only what has long been there: `init`,
  `start`, `upgrade`, and publishing through the Management API.
- **It needs npm.** With no switch, an outage means running the job again.
- **It shows what it exercises.** A column only comments or forms use would not be missed. The
  steps publish pages, which is what the promise is mostly relied on for.

## Acceptance criteria

- [x] A release commit's CI run tries the candidate against the newest published release and the
      newest patch of the minor before it, once where they are the same.
- [x] With the database upgraded by the candidate, the older release's running server publishes
      a new page and a change to an old one, and its running renderer serves both.
- [x] With the candidate's server running beside them, what it publishes is served by the older
      renderer.
- [x] The older server and renderer, restarted on the upgraded database, serve everything
      published before and after the upgrade. From 0.101.0 on: the server of an older
      release is not restarted, as it cannot be (see "As built").
- [x] The candidate is installed from its packed packages: nothing of it has to be on npm.
- [x] A failure says which step failed and the two versions, and `release:verify-ci` refuses the
      tag. No switch in the commit's message gets past it.
- [x] A pair with a `breaking` release in it is skipped, and the output says so and why.
- [x] The GitHub release names the versions tried and links the run, and that release's section
      of `docs/release-notes.md` names the versions.
- [x] It is shown once to catch a bad candidate: one that drops a column the older release uses,
      labelled `expand`, fails. That candidate is made locally and never published.
- [x] Unit tests cover the choice of versions, the skips, the release-notes line and the gate.
- [x] `docs/packaging-and-upgrades.md`, `docs/testing.md`, `AGENTS.md` and the release skill say
      what the check is and when it runs.

## Out of scope

- How a site with several nodes carries out its upgrade.
- Changes to the migration contract, or to how `compatible` is derived.

## As built

- **It found a bug the first time it ran.** A site with types of its own could not start the
  older server on an upgraded database. Boot allowed a database ahead by expands alone (story
  `468`), then the check of the site's types (`runCheck`, `packages/schema/src/check.ts`)
  refused it. Every release from 0.88.0 to 0.100.1 has it; `468`'s test had no types. Fixed for
  0.101.0: both now ask `standing` (`packages/data/src/migrations.ts`), and
  `tests/migrations.test.ts` starts a site with types.
- **Releases already published cannot be fixed**, and with no switch the check would refuse
  every release until none of them is tried. So for one before 0.101.0 only the renderer is
  restarted (`SERVER_RESTARTS_SINCE`, `scripts/beside-versions.ts`). The output and the release
  notes' line say that its server cannot restart.
- **Where it is:** `scripts/beside-versions.ts` chooses the versions and writes the line,
  `scripts/release-beside.ts` is the check, `scripts/packed-registry.ts` the registry it shares
  with `from-packages.integration.ts`.
- **No artifacts or JSON files,** unlike the plan. The jobs fail unless the release notes' line matches
  what they try, so the Release workflow puts that line on the GitHub release, with the run's
  address from `release:verify-ci`.
- **Run 2026-12-15 through docker:** 0.101.0 beside 0.100.1, and beside 0.99.3, passed in about
  half a minute each. The CI jobs have not run yet: the first release commit is their first run.
- **Shown to fail, and to pass,** in a copy thrown away, with 0.101.0 as the older release and a
  0.101.1 made there. One that added a column passed every step, the old server's restart
  included. One that stopped using `cache_instruction.created_by` and dropped it in a step
  labelled `expand` passed the plan's lint, and failed here at "0.101.0, still running,
  publishes a new page and serves it": the old server answered 500.
