# 1037 — The database refuses what the damage check looks for

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L
**Depends on:** 940

## Story

As a site’s owner, I want damage refused as it is written, so that a fault is an error somebody sees and not a loss found later.

## Context

Asked for by the maintainer, 2026-12-29, after the stability release 0.117.0: most of its faults were found by reading the code or by people who host Crombolo, and not by a test. No release is set for it yet.

`940` finds damage once it is there: an item whose type is gone, one in no list, one below something that can’t hold it. Where the database itself can refuse such a write, a fault that would have done it fails loudly and its transaction is undone.

A site that already holds such damage has to upgrade all the same (the contract after v1: there is always a way through).

## Acceptance criteria

- [ ] Each kind of damage `940` looks for is listed with whether the database can refuse it, on SQLite and Postgres, and at what cost to a large publish.
- [ ] For those it can, a migration adds the rule. On a site that holds such damage it leaves that rule out, says so in `crombolo health` and in the check, and adds it once the damage is put right.
- [ ] A write the rule refuses is told as a fault to report, names the item, and changes nothing.
- [ ] The large benchmark is no slower than its budget.
- [ ] Every pair and sequence of `938` passes with the rules on.
- [ ] No new `crombolo` command: `crombolo content check` and `health` say it. Tests on SQLite and Postgres, the docs and release notes.
