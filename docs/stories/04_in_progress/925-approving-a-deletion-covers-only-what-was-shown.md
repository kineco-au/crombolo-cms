# 925 — Approving a deletion covers only what was shown

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 913, 920

## Story

As someone who approves a deletion, I want to see how much goes with it, and my approval to cover no more than that, so that nothing is deleted that nobody looked at.

## Context

Found while building `920`, 2026-12-27. A page a workspace deletes is decided by its workflow's approval where one covers it, and `913`'s count is shown only for those no workflow covers. A page added below it in Main
before the approval, or between the approval and the publish, is deleted unseen. The same goes for media.

## Acceptance criteria

- [x] A test shows each first, for pages and media, for a deletion waiting on a time and one in a release.
- [x] The approver sees how many items go with a deletion, in `913`'s words; those they may not open are counted only.
- [x] Where more were added before they approve, the approval isn't kept and they are shown the new count, as `920` does for things to accept.
- [x] Where more are added after the approval, the publish doesn't take them unasked. A deletion of fewer than was approved goes ahead.
- [x] `crombolo approvals` and `workspace` say the count and the refusal. No new command.
- [x] What happens to an approval made before the upgrade is in the release notes.
- [x] Tests on SQLite and Postgres.

## Implementation

`tests/deletion-approved-as-shown.test.ts` failed 7 of 14 before the change. After the last approval `913` already asked again; before it, and between one workflow's approval and another's, nothing did.

- **Shown.** An item deleted under a workflow asked has `goes`, the loss `913` counts. The review screen and `approvals show` say its `loses`; the pages open from it, those the reader may not open counted.
- **Before the approval.** Approving takes `accept` as shown, for these and for what is listed to accept. More by then is `409` in `920`'s words, *Approve it again* for these. `approvals approve` reads the request first, says the
  counts and sends them.
- **Kept.** Approving marks each deletion the workflow decides with the count shown (`workspace_mark`, kind `loss`), with its stage and request. `agreedByAll` agrees to those counts, where it took the counts as of the last approval.
- **After the approval.** Nothing new: the publish refuses what has grown as it does for what no workflow covers. The last approval sends the workspace back; one held or at a time isn't published; a release asks its publisher.
- **Several stages or workflows.** The largest count any of them approved stands, as one approver's acceptance does for the rest.
- Looked at on a site of its own, 2026-12-27: the review screen before and after more goes. Tests: `tests/deletion-approved-as-shown.test.ts`, one in `tests/approvals-accept-cli.test.ts`, and "a deletion is
  approved with what goes with it" in `tests/browser/workspace-review.browser.ts`.
- A Library folder is deleted in Main only, and nothing is below a Library item, so neither has anything to count.
- No migration. An approval made before the upgrade is in the release notes.
