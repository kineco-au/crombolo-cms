# 669 — A covered change is made in a workspace, never onto Main

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 1.0
**Depends on:** 664, 668

## Story

As a site's owner, I want every covered change to go through its workflows whatever made it, so
that there is one way through and no path into Main to check for itself.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 10.

Today a covered page is changed in Main directly, by the back office, `--for-approval` on the
command line, a remote call or a schedule, each asking the workflow for itself (stories `367`,
`369`, `488`).

## Decisions

- **People work in Main by default.**
- **A covered change cannot be saved or published onto Main.** Save or Publish there asks for a
  new named workspace; the unsaved change is saved into it and the person is switched to it.
- **A change no workflow covers** saves to Main as it does today.
- **The command line, the remote protocol and API clients are refused** on a covered change in
  Main, naming the workflow; `--workspace <name>` makes or uses that workspace. `--for-approval`
  is retired.
- **Requests waiting or scheduled at the upgrade finish as they are,** by the old rules; no new
  per-page request can be made.
Taken 2026-12-19, planning this story:

- **One refusal at one place:** the content operations gate refuses a write to Main of a covered
  item (`covered`, naming the workflow), by the same coverage rule as `664`'s `workspaceCoverage`;
  administrators too. A test walks every content-writing route and fails if one writes a covered
  item to Main without asking.
- **Bundles and imports:** covered pages are left out and listed, and the rest is written. An
  administrator may opt in explicitly to skip the workflows and write them to Main (on the command
  line `--skip-workflows` on `site apply` and `site import`, with no reason asked and allowed to
  an administrator's unattended credential such as a CI deploy; in the back office, where bundles
  and imports are run, a choice), audited each time. Without it, each covered page left out is a
  line and `-o json` lists them in `leftOut`. The back office's words and place are drawn and
  approved before building.
- **Story `656`'s rule goes now,** with its tests, though per-page requests open at the upgrade
  still finish by the old rules.
- **The prompt's name** starts as the page's name, ready to keep or change (artboard 10 updated).
- **`--workspace <name>`** makes the workspace when there is none; API clients keep the
  `Crombolo-Workspace` header.

- **Words, approved:** "<workflow> covers this page", "Workspace", "Create workspace", "Cancel".

**Design:** Artboard 19 approved 2026-12-19 (the import screen with covered pages, and the administrator's *Skip the workflows*). Words: "Workflows cover these pages", "They are left out.", "Skip the workflows", "They are written to Main without approval.", "Import".

## Acceptance criteria

- [ ] Every write to Main of a covered item is refused at one place, for the management API, the
      plugin's routes, the remote protocol, API clients, schedules and the command line alike; a
      test fails if a route writes a covered item to Main without asking it.
- [ ] In the back office, Save and Publish on a covered item in Main open the prompt; Create
      workspace saves the change there and switches to it, losing nothing typed.
- [ ] A bundle install or site import leaves covered pages out and lists them; an administrator's
      explicit opt-in writes them to Main, audited.
- [ ] A scheduled publish of a covered page can only be set on a workspace's request (`664`).
- [ ] `--workspace <name>` on each command that changes content makes the workspace if it is not
      there; the refusal names the workflow and that flag. `--for-approval` answers that it is
      retired and what to use.
- [ ] No per-page request is made by any path. Those open at the upgrade stay in the Inbox and are
      decided by the old rules; `crombolo upgrade check` lists them.
- [ ] Story `656`'s rule goes, its tests replaced.
- [ ] Story `619` gains a criterion: the per-page path is removed at 1.0, and the upgrade is
      refused while a per-page request is still open, naming it.
- [ ] Tests on both databases: each path refused; the prompt's model; an in-flight request finished;
      a browser test of the prompt.
- [ ] `docs/workflows.md`, `docs/workspaces.md`, the CLI reference; release notes with the upgrade
      note for `--for-approval`.
