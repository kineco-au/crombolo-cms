# 835 — The code a workspace needs goes in as it is published

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** XL · **Release:** to be decided
**Depends on:** —

## Story

As someone who hosts Crombolo, I want to put the code a workspace needs in place as part of publishing it, so that a
deploy can wait for a person to publish it even when it brings a new package.

## Context

Asked for by people who host Crombolo, 2026-12-25, who met it on 0.110.0 with Main taking changes only from a workspace:

1. A site bundle is staged into a workspace for someone to publish.
2. One of its components imports a package that the site doesn't have. The bundle carries it in `code/`, which a
   workspace can't hold.
3. Publishing is refused, *A component would break*, naming the missing package.

So the code has to be installed before anyone has decided to publish, which staging was meant to avoid.

Checked in the code the same day: each problem found in a component is a conflict of the publish
(`node-operations.ts`), and nothing a host or a bundle can say answers one.

**Whose job it is.** Crombolo checks the components, holds the workspace while it waits, and publishes. The host puts the
code in place, as only it knows how its servers are built and restarted.

**A smaller way was offered:** the bundle names the packages it brings, the check takes them as present, and an event
lets the host finish first. The component would then be published unchecked, as it can't be loaded until its package is
there.

## To decide when planned

- How a component is checked against code that isn't in place yet: once the host has put it there, or somewhere apart
  first, so that Main never runs on new code with old components.
- What becomes of the code when the publish is refused after it went in, and when the change is undone later.
- How long a host may take, and whether a person can stop waiting.
- What a workspace scheduled for a set time does, or one in a release with others: ask the host early, or at its time.
- Whether anyone but a host can bring code this way. Installing code has a permission of its own today.

**What those who asked would like** (2026-12-25; input for the planning, not decided):

- **The check:** on one server that has the new code and takes no visitors, before any that does takes it. Failing that,
  after the handler answers and before Main is written, with the handler told if the check fails.
- **Code left behind,** by a refusal or a later undo: the host is told, with the workspace and the change, and puts it
  back. Until it answers, the workspace says that the code is still in place.
- **How long:** minutes, as a build and a restart of every server can be in it. A limit the host sets, 15 minutes unless
  it says, and a way to say it is still at it. Past the limit is a no, and a yes that comes late is ignored.
- **A scheduled workspace:** asked ahead, or begun at its time and live once the code is in, as long as whoever sets the
  time is told which. A no is handled as any scheduled publish that fails.
- **A constraint:** what the handler does may restart the server it runs on, so its answer has to be able to come later
  and from another server, not only as what one call returns.

## Acceptance criteria

- [ ] Whoever stages a bundle can say that its workspace needs code the site doesn't have, and which. Saying so gives no
      right to install code that they don't hold.
- [ ] A host can register a handler that is asked to put that code in place when someone publishes the workspace.
- [ ] The person's rights, the workspace's approvals and every other check are asked when they press *Publish*, before
      the handler is, and again before anything is written. The change is recorded as theirs.
- [ ] The components are checked with that code in place. One that would still break is refused as now.
- [ ] While it waits, the workspace says that it is being published and can't be changed, sent or published again.
- [ ] The wait outlives the request that began it, and a restart of any or all of the site's servers.
- [ ] It is published once, however many servers there are and however often the handler answers.
- [ ] Where the handler says no, fails or doesn't answer in time, nothing is published, the workspace is as it was, and
      it says why in the handler's words, as text.
- [ ] What changed in Main during the wait is checked as at any publish.
- [ ] With no handler, everything is as today.
- [ ] The publish dialog says that code goes in with it, and doesn't show the missing package as something to put right.
      Its design is approved first.
- [ ] `crombolo workspace publish` does the same, in a site's own folder and with `--profile`, with `--dry-run` and
      `-o json`, and `workspace status` shows one that is waiting. A test runs both.
- [ ] The handler is in the supported API, with guides, tests on SQLite and Postgres, and release notes.
