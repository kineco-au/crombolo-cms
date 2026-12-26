# 865 — Unscheduling in a workspace says what Main has scheduled

**Epic:** P — The command line · **Priority:** could · **Size:** XS · **Release:** to be decided
**Depends on:** —

## Story

As someone clearing a page's schedule, I want to be told when the time was set in Main, so that I don't think nothing is going to
happen.

## Context

Found while building `831`. `crombolo content unschedule <page> --workspace <name>` looks only at times set in the workspace. For a
page scheduled in Main it says *Nothing was scheduled*, and the page still goes live at its time.

## Acceptance criteria

- [ ] With `--workspace`, a page with a time set in Main and none in the workspace is said to be scheduled in Main, with when, and that
      the command without `--workspace` clears it.
- [ ] It clears nothing in Main.
- [ ] The same with `--descendants`, `--profile` and `--dry-run`, and as a field in `-o json`. No new command.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
