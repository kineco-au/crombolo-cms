# 942 — The riskiest code is read through

**Epic:** I — Hardening · **Priority:** must · **Size:** L · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who trusts Crombolo with a site, I want the code most able to lose or show my content read with care, so that faults no test has thought of are found.

## Context

Asked for by the maintainer, 2026-12-27, for the stability release. At least seven of 0.116.0's stories came from reading the code rather than from a test or a
report. The last security scan was at 0.104.0 and read workspace permissions only: what else changed since 0.91.0 was not scanned.

**The areas,** each read end to end by one reader who hasn't worked on it:

| Area | What is looked for |
|---|---|
| Undo | something not put back, put back twice, or put back where it can't be opened |
| Publishing a workspace, conflicts and approvals | something lost, or published without being shown |
| Imports, replaces and changes sent between sites | what one side has that the other never hears of |
| Who may see and change what | an answer, a count or a name given to someone who may not open it |
| Types and the files behind them | text left behind, or a file and the database disagreeing |
| Jobs, and two servers at once | work done twice, lost, or half done when a server stops |

**A security scan** of what changed since 0.91.0 goes with it, by the `security-scan` skill, with the fourth area read once for both.

## Plan

1. **Six readings at once,** one for each area. The security scan shares the fourth area. About 278,000 lines were added since 0.91.0, tests
   included, so it reads in full what takes input from outside, and the rest by what changed.
2. **Each finding checked a second time** in the code, then shown by a failing test.
3. **The maintainer is told the count** before the fixes start. Security findings aren't pushed before their fixes.

It comes first in 0.117.0, with `945`, as it finds faults and needs nothing else.

## Acceptance criteria

- [ ] Each area is read in full, and what was read is listed, so that the next reading knows where to start.
- [ ] Each fault is confirmed by a test that shows it, or by a second reading that says what wasn't settled. What proves wrong is listed with why.
- [ ] Every fault found is fixed in 0.117.0, here where it is small or in a story of its own, with its test committed failing first.
- [ ] A security report is in `docs/scans`, with a story for each critical, high and medium finding. It isn't pushed before the fixes unless the maintainer says so.
- [ ] No new `crombolo` command: it is a reading.
