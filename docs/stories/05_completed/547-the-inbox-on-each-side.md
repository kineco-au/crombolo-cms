# 547 — The inbox on each side

**Epic:** J — Forms · **Priority:** should · **Size:** M
**Depends on:** 542, 545

## Story

As someone who reviews what arrives, I want what was sent to the live site kept apart
from what waits for me on the working copy, so that I know whether acting on an item
takes effect on the live site now or travels in a change later.

## Context

542 put form entries in the Approvals section beside page approvals (the inbox here; no
story renames it yet). On a working copy with `forms.entriesSource` set, one list holds
both kinds:

- **Page approvals** are work on this site. Approving one changes this site, and it
  reaches the live site in a change.
- **The source's form entries** are held on the live site. Approving, rejecting or
  deleting one takes effect there at once.

"For you to review" counts both together, and the site's own entries sit beside the
source's as "Sent here".

## Decided (2026-12-08)

With a live site named (545), the inbox is on both sides, each holding what that side
received:

- **This side:** approvals, as today, and the entries sent to this site's own forms,
  listed as its form entries. "Sent here" as a separate heading goes.
- **The live side:** the live site's form entries, with Entries to review, and the
  files it received (548).
- **Each side's badge counts its own.** The switcher's live entry shows that the live
  side has items to review.

Without a live site named, the inbox is one section as 542 built it.

## Decided in planning (2026-12-08)

1. **Approvals is on both sides** (`cromboloSide: 'both'`): `section/approvals` here and
   `live/section/approvals` there, one grant (Page approvals or Form entries), one tree that
   reads its side. This side: For you to review, the requests, and this site's own entries;
   the live side: Entries to review and each form's entries, held there (and 548's files).
2. **The switcher's mark is learned on demand:** 545's status answer carries the live site's
   count of entries to review for this account, and the switcher marks the live entry from
   the last real call (opening a live section, Try again, the live inbox). Nothing new calls
   the live site; before a call there is no mark.
3. **Each side shows its own entries, the side in the address saying which site:**
   `…/entries?form=K` is this site's, `live/…/entries?form=K` the live site's, and
   `here=true` goes (ignored where it is still in a link). An old link that meant the live
   site's entries opens this site's entries of the same form: the criterion forwarding old
   addresses is dropped.


- [x] With a live site named, approvals and this site's own entries are on this side,
      and the live site's entries are on the live side.
- [x] Each side's count is of its own items, and the switcher marks a live side with
      items to review.
- [x] Approving, rejecting and deleting a live entry behaves as in 542, acting for the
      person.
- [x] Without a live site named, nothing changes.
- [x] `docs/forms.md` and `docs/workflows.md` say where each kind is. Check and tests
      are clean.

## Built

- **Approvals on both sides** with a live site named (`LIVE_SITE_SECTIONS` in
  `backoffice-host/src/sections.ts`): `approvals-section.js` draws the section here and, on
  the live side, inside `live-frame.js` (a `bare` mode); the requests are this side's only
  (`Crombolo.Condition.Side`, `side-condition.js`); the live side needs Form entries Read
  (`cromboloLiveNeeds`, `holds` in `sides.js`).
- **This side** (`<backoffice>/crombolo/api/form-entries`) answers this site's own entries and
  never calls the live site; "Sent here" and `here=true` are gone.
- **The live side** (`<backoffice>/crombolo/api/live/form-entries/*`) passes through to the
  live site, naming the person on every call, reads included; failures take `liveFailure`'s
  shape. The tree is `approvalsTree(side, …)` (`approvals-tree-model.js`), in groups so 548's
  received files follow the forms.
- **The switcher's mark:** the live site's status answers `toReview` for its account
  (`form-entries-routes.ts`); the client keeps it with the last outcome, and the live inbox
  refreshes it; nothing new calls the live site. `side-switcher.js` draws the count.
- `mayOpenLiveSide` counts Form entries Read. Fixed a missing import in 545's switcher.
- Not seen in a browser before release: the layout runs `umb-section-default` inside the
  plugin's element on both sides; CI's browser suite runs at release.
- Tests: `form-entries-approvals` (two sites), `approvals-tree`, and the live side's.
