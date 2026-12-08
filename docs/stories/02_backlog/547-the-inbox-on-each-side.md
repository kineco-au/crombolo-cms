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

## Acceptance criteria

- [ ] With a live site named, approvals and this site's own entries are on this side,
      and the live site's entries are on the live side.
- [ ] Each side's count is of its own items, and the switcher marks a live side with
      items to review.
- [ ] Approving, rejecting and deleting a live entry behaves as in 542, acting for the
      person.
- [ ] Old addresses of the source's entries open on the live side.
- [ ] Without a live site named, nothing changes.
- [ ] `docs/forms.md` and `docs/workflows.md` say where each kind is. Check and tests
      are clean.
