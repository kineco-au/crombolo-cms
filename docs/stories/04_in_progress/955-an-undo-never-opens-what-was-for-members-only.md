# 955 — An undo never opens what was for members only

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who keeps pages for members, I want an undo never to publish their text to everybody, so that putting something back doesn’t give it away.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

A publish takes the access rule off a page and replaces its text. Later the rule’s sign-in page and no-access page are both deleted for good. Undoing the publish puts the members-only text back
live, the rule can’t be put back as it names pages that are gone, and the loop passes over it unsaid (`access.put` in `packages/transfer/src/revert.ts`). `accessLeft` refuses the undo where one of the two pages is
gone, and leaves the rule out of what it looks at where both are.

**Decided while writing this:** it is refused with both gone as with one, naming the page. Undoing the deletion of the two pages first is the way on.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] An undo whose access rule can’t be put back is refused, saying which page and why, in the back office, by `crombolo revert` and by `site revert`, before anything is written.
- [ ] It goes through once the sign-in and no-access pages are back.
- [ ] Any other rule that is left as it was is named in the preview and the answer.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
