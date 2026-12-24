# 791 — What is scheduled is listed

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 788, 790

## Story

As someone on a site's team, I want to see what is scheduled to go live and when, so that I know what is
coming and can change or stop it.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24.

Stories `788` and `790` let a workspace and a release wait for a time. Each says so on its own page.
Nothing shows them together.

## Proposed

- ***Scheduled*** on the Workspaces page, soonest first: each workspace and each release, its time, who
  scheduled it, and for a release what it holds.
- **One not merged at its time** is at the top, saying why.
- **From the list:** open it, change its time, or take it off the schedule, for whoever may.
- **Approved and waiting** workspaces, and releases not yet scheduled, are listed too, apart, as what
  could be scheduled.
- **Each person sees what they may see:** a private workspace of someone else's is listed as theirs, not
  by name (as story `784` does).

## Open decisions

1. **Where it sits.** Recommended: a tab on the Workspaces page, beside the open and the merged ones. The
   alternative is a section of its own in the back office.
2. **What each changes.** Recommended: the list says how many changes each holds, and its own page names
   them.
3. **A calendar.** Recommended: no, a list by day.
4. **How far back.** Recommended: what was merged by schedule stays with the merged workspaces, marked
   so, and leaves this list.

## Acceptance criteria

- [ ] Every scheduled workspace and release is listed, soonest first, with its time in the person's own
      time zone and who scheduled it.
- [ ] A release shows its workspaces, and what each waits for where it is not ready.
- [ ] One not merged at its time is first, with the reason.
- [ ] Changing a time and cancelling from the list, for whoever may; nobody else is offered them.
- [ ] A workspace the person may not see is listed by whose it is, and its name is in no answer they get.
- [ ] It changes without a reload when something is scheduled, merged or cancelled elsewhere.
- [ ] **The command line:** `crombolo workspace list --scheduled` and `crombolo release list` answer the
      same, with `-o json`. No new command.
- [ ] The design, drawn on the board and approved first.
- [ ] A browser test, `docs/workspaces.md`, release notes.

## Notes

- The Workspaces page is `workspaces-page.js`, with its tabs and filters as story `734` styled them.
