# 865 — Unscheduling in a workspace says what Main has scheduled

**Epic:** P — The command line · **Priority:** could · **Size:** XS · **Release:** 0.116.0
**Depends on:** —

## Story

As someone clearing a page's schedule, I want to be told when the time was set in Main, so that I don't think nothing is going to
happen.

## Context

Found while building `831`. `crombolo content unschedule <page> --workspace <name>` looks only at times set in the workspace. For a
page scheduled in Main it says *Nothing was scheduled*, and the page still goes live at its time.

## Acceptance criteria

- [x] With `--workspace`, a page with a time set in Main and none in the workspace is said to be scheduled in Main, with when, and that
      the command without `--workspace` clears it.
- [x] It clears nothing in Main.
- [x] The same with `--descendants`, `--profile` and `--dry-run`, and as a field in `-o json`. No new command.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- `unscheduleContent` reads Main's times for each page with nothing to clear in the workspace, and answers them as `scheduledInMain`,
  kept to the languages and the one time asked about. The command prints them in place of *Nothing was scheduled.*
- A workspace nobody has opened yet is not opened by asking: it was, as it reads as Main does and Main's times looked like its own.
- A page with a time of its own in the workspace is cleared there, and Main's time for it is not mentioned.
- Tests: `tests/unschedule-in-workspace-cli.test.ts`.
