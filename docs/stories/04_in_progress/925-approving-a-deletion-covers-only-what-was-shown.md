# 925 — Approving a deletion covers only what was shown

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 913, 920

## Story

As someone who approves a deletion, I want to see how much goes with it, and my approval to cover no more than that, so that nothing is deleted that nobody looked at.

## Context

Found while building `920`, 2026-12-27. A page a workspace deletes is decided by its workflow's approval where one covers it, and `913`'s count is shown only for those no workflow covers. A page added below it in Main
before the approval, or between the approval and the publish, is deleted unseen. The same goes for media.

## Acceptance criteria

- [ ] A test shows each first, for pages and media, for a deletion waiting on a time and one in a release.
- [ ] The approver sees how many items go with a deletion, in `913`'s words; those they may not open are counted only.
- [ ] Where more were added before they approve, the approval isn't kept and they are shown the new count, as `920` does for things to accept.
- [ ] Where more are added after the approval, the publish doesn't take them unasked. A deletion of fewer than was approved goes ahead.
- [ ] `crombolo approvals` and `workspace` say the count and the refusal. No new command.
- [ ] What happens to an approval made before the upgrade is in the release notes.
- [ ] Tests on SQLite and Postgres.
