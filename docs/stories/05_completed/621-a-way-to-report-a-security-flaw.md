# 621 — A way to report a security flaw

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 1.0
**Depends on:** —

## Story

As someone who has found a flaw in Crombolo, I want to know where to tell its maintainer privately,
so that it is fixed before everyone knows about it.

## Context

The repository is public and has no `SECURITY.md` (read 2026-12-16). Somebody who finds a flaw today
has only a public issue to write it in. Worth doing now: it does not have to wait for 1.0.

GitHub's private vulnerability reporting is already on for the repository, with no report or advisory
so far. Nothing tells anyone about it.

## Decisions

Taken 2026-12-16, each asked on its own:

1. **Reports go to GitHub's private reporting only.** No address to look after, and the advisory is
   published from the same place. A reporter needs a GitHub account.
2. **A first answer within 7 days,** then an update at least every 14 days until it is settled. No
   date is promised for a fix.
3. **Until 1.0, only the latest release gets fixes.** From 1.0 it is story `618`'s rule.

## Acceptance criteria

- [x] `SECURITY.md` says where to report, what to send, when to expect an answer, and which versions
      get fixes. After 1.0 that is story `618`'s list.
- [x] Private reporting is on for the repository, and a trial report reached the maintainer.
- [x] `docs/operations.md` says how an operator hears of a security release.
- [x] `docs/development.md` says what the maintainer does with a report: confirm, fix, release,
      publish the advisory, and name the finder if they wish.

**No CLI command:** nothing in a site changes.

## Where it is

Written 2026-12-16: `SECURITY.md`, in words the maintainer approved, and the sections in the README,
`docs/operations.md` and `docs/development.md`. A trial report sent on 2026-12-18 from an
account that is not an administrator reached the maintainer, as a notification and in Security →
Advisories, in triage. Email for it follows the maintainer's own watch and notification settings:
the repository watched for security alerts, and email on for watched repositories.
