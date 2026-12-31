# 1174 — A time belongs to a release alone

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1122

## Story

As a maintainer, I want one clock for everything that is published at a time, so that a fault in scheduling is mended once.

## Context

Item 3 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). A workspace and a release each have a clock, a claim, a check and a retry. Faults from the two differing: `817`, `962`, `969`, `971`, `1027`.

A workspace given a time becomes a release of one, kept out of the list of releases.

**Read in the code 2026-12-31, nothing run. The premise holds, with one correction.** The pairs are:

| | A workspace | A release |
|---|---|---|
| Rows | `packages/data/src/repositories/workspace-go-live.ts` (643 lines) | `workspace-releases.ts` (679 lines) |
| Set, clear, check soon, claim, renew, let go, keep what a check found, fail, publish, settle | About twelve functions | The same |
| Server | `packages/server/src/workspace-go-live.ts`: `check`, `found`, `notPublished`, `publishDue`, `publishClaimed`, `tell`, `schedule`, `unschedule` | `packages/server/src/releases.ts`: the same |

**The correction.** A release with a time already writes a copy of it on each of its workspaces (`schedule` in `releases.ts`), as that is what makes them read only. And four things are each workspace's own whoever has the clock: what it holds (`go_live_holds`), what was accepted, where Main was, and its answers. They stay. What moves is the time, its state, who set it, the claim and what a check found.

**Where the two differ,** and which I take to be meant:

| | A workspace | A release | |
|---|---|---|---|
| A member group renamed while it waits | What it holds is read again under the lock (`850`) | Compared with what was read before, so the release isn't published | Accident: a test first, then the workspace's way |
| *Check soon* | Keeps the trial it had | Clears it | Accident: cleared for both |
| A time to unpublish (`1117`) | Has one | Has none; a workspace put in one loses its own | Meant: a release of one keeps it |
| Times carried over by `1122` | Published as they were | Never | Meant: goes with the workspace |
| Who may set it | Whoever may publish it | Whoever may manage releases | Meant: a release of one asks the first |
| Not published at its time | Stays read only | Its workspaces can be changed again | See *To decide* |
| Asked to be published (`1138`) | The request ends as the time is set | Doesn't | Meant, for a release of several |
| Words, audit and events | *Scheduled "X"*, `WORKSPACE_*` | `RELEASE_*` | Meant: a release of one says the workspace's |

About ten files read `Workspace.release`, to say *in release X* or to refuse. Each has to know a release of one from a real one.

`workspace schedule`, which this doc named, isn't a command: a time is given by `crombolo workspace publish --at` and `changes publish --at`, and taken off by `unschedule`.

## What it waits for

`1116`, `1117` and `1122` are done, so it can start. Best after `1172`, which takes out what stands in for a server of 0.110.0 (`standIn`, `holdForItsTime`), and before `1175`. `1173` calls the timer's publish: whichever comes second takes the other's shape. `1220`'s trials (`package-trials.ts`) are kept on both rows; read them again once it is in.

## To decide

**1. What becomes of a time on a single workspace.** Today it is set in *Scheduling* or with `--at`, and shows under *Scheduled*.

| | Means | For | Against |
|---|---|---|---|
| **A, nothing people see changes** (recommended) | The same screen, commands, rights, words and webhooks. The release of one is inside only. Times already set are carried over by the upgrade, and publish when they were due to | Nobody learns anything, and no script breaks | A kind of release no screen shows, and a mark every reader has to respect |
| B, it shows as a release | Each scheduled workspace is in *Releases*, under its own name | One list for everything with a time | *Releases* fills up. Whoever may publish but not manage releases sees and makes them |
| C, only a release has a time | *Scheduling* and `workspace publish --at` go; a release is made first | The least code | Takes a flag and a screen away, and needs a right many publishers don't have |

**2. A workspace that couldn't be published at its time.** Today it stays read only until somebody gives it another time or takes the time off. A release's workspaces can be changed at once.

| | Means | For | Against |
|---|---|---|---|
| **A, each as today** (recommended) | The mark on the release says which | People notice nothing | One difference stays in the code, in one function |
| B, both can be changed at once | Its editor can mend it straight away | One rule, and mending is what is wanted next | What was approved can be changed without anybody taking the time off |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Tests first.** `tests/one-clock.test.ts`: the same cases run for a workspace and for a release, over the table above. The two accidents fail. `scheduled-times-kept.test.ts` gains an upgrade with times waiting, one failed and one being published.
2. **Mend the two accidents** where they are.
3. **Decisions apart:** `packages/server/src/clock-decisions.ts`: `whatIsDue`, `whatACheckFound`, `whatToDoNext` after a failure, `whoIsTold`. Pure, with tables, asked by both. No data has moved yet, so this lands alone.
4. **The migration** (expand): a mark on `workspace_release` that it is one workspace's own time. `open_name` is empty, as the column allows. `name` can't be null, so it holds the workspace's name, and nobody is shown it. Each workspace with a time of its own gets one; its time, state, claim and findings are copied.
5. **The workspace's clock goes.** `schedule` and `unschedule` in `workspace-go-live.ts` make and remove the release of one. `check`, `publishDue` and `publishClaimed` there go. The time and its state stay written on the workspace's row, as they are now for a release's.
6. **Every reader of `Workspace.release`** asks `inNamedRelease(workspace)`. `releases-list.ts` and `release list` leave the others out. A test over the source fails where the column is read directly.
7. `docs/workspaces.md`, "Scheduled", and `docs/architecture.md`.

**Beside a server on 0.118.0,** which sets a time on the workspace's row alone and claims there: the timer gives such a row its release before it looks for what is due, and claims both rows in one transaction for as long as a server of 0.118.0 is running. That is taken out in the release after. The older server would show a release of one in its own list for those minutes. This is the risky part. It is tried by `release-beside.test.ts` and the `beside` jobs: each server sets a time, either is stopped, and it is published once.

## Acceptance criteria

- [ ] A workspace with a time is published by the release's clock, and the workspace's own is gone: a test fails where anything else claims a time.
- [ ] *Scheduling*, *Scheduled*, the inbox, the webhooks, `--at` and `unschedule` show and do what they did; their tests pass unchanged: `workspace-go-live*`, `workspace-until`, `times-settled`, `releases*`, `scheduled-*`.
- [ ] Whoever may publish a workspace and not manage releases can still give it a time.
- [ ] A site upgraded with times waiting, failed and being published carries each over, on SQLite and Postgres.
- [ ] Beside a server on the release before, each time is published once, whichever server set it.
- [ ] A member group renamed while a release waits doesn't stop it. The test failed first.
- [ ] No message says a workspace is in a release that has no name.
- [ ] The migration is undone in every test that rewinds: `tests/support/db.ts`, `upgrade-from-release`, `first-boot.integration`, `permissions` and `media-access`.
- [ ] No new command: the ones there are cover it. The pairs and the kept sequences of `938` pass unchanged on both databases; a workspace's time and a release's are in them already.
- [ ] The lines taken out are counted here. No function of 150 lines arrives or grows.
- [ ] Release notes: the two accidents.

**Design.** None, as nothing on a screen changes. Another choice in the first decision needs a board first.

**Size:** L, right. If the release is short, steps 1 to 3 are an M that moves no data, and steps 4 to 7 follow in the next.
