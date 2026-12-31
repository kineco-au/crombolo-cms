# 1177 — A command works the same in a folder and on a hosted site

**Epic:** P — The command line · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1120

## Story

As a developer, I want a command to take the same paths and flags and end with the same codes in my folder and with `--profile`, so that a script written against one works against the other.

## Context

Item 6 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Undo and history, the media library, members, users, jobs and the audit log have one implementation for the folder you are in and another for `--profile`, some 2,500 lines. Faults from the two differing: `863`, `864`, `944`.

Two patterns with one implementation are there already (`WorkSite`, and the operations a host calls). A family at a time, undo first. After `1120`, which changes what most of these commands do.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. For each family, what differs today between the two: paths, `--workspace`, output, exit codes. A table here; each difference is meant or an accident.
2. Undo and history first: one implementation over the pattern that fits, the other deleted.
3. Then media, members, users, jobs, the audit log, each a commit with its tests.
4. `tests/command.test.ts` holds each command to one implementation.

## Acceptance criteria

- [ ] For each family, the command's output with `-o json` and its exit code are the same in a folder and with `--profile`, for the same site: one test runs both.
- [ ] Each accident in the table is gone, and each that people would notice is in the release notes under *Upgrading*.
- [ ] A site on the release before still answers these commands, or is told what it lacks (`1169`).
- [ ] The lines taken out are counted here.
- [ ] No new command and no operation added. The commands are in the pairs and sequences already.
- [ ] Release notes, with what people would notice.
