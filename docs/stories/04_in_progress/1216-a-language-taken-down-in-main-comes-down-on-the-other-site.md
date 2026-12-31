# 1216 — A language taken down in Main comes down on the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who brings what was done since a time from one site to another, I want what I took down on the first to come down on the second, so that nothing I unpublished stays public there.

## Context

Found 2026-12-31 while mending `1207`. A page or Library item is live in two languages on both sites. It is changed in Main on one, and what was done since then (`changes/since`) is staged and published by itself on the other. On SQLite:

| Done in Main since | Page | Library item |
|---|---|---|
| One language taken down | not in the bundle, stays live | not in the bundle, stays live |
| Edited, and one language taken down | stays live | stays live |
| Both languages taken down | right | not in the bundle, stays live |
| Edited, and both languages taken down | right | stays live |
| A language brought back | right | right |

**Why.** `exportSince` (`packages/server/src/change-transfer.ts`) reads the item at its version before that time, and an item read so says which languages are live *now*. So `before` says that the language wasn't live, and the other site keeps its own. Nothing is written to an item's history when it is taken down, so without an edit it isn't found at all.

**What says how it stood.** A page's change in Main keeps which languages it found live (`servedBefore`). A Library item changed in Main makes no change, and the audit log says that it was unpublished and not in which language.

**0.116.0,** as read and not run, takes `before` in the same way, and finds only what has a new version or a rule set. So it has the fault, and for a page taken down whole as well.

**Decided by the maintainer, 2026-12-31:** in 0.118.0, with no patch of 0.117 for it. Once Main changes only by what is published (`1119`), a Library item is taken down in a recorded change; what is left is one taken down by hand before the upgrade.

## Plan

- `before` says which languages were live at that time: by the first recorded change to the item since, for a page and a Library item.
- For a Library item taken down by hand before the upgrade, the languages are worked out from the audit log. Where it can't tell, the item is named in `leftOut` and not guessed.
- An item only taken down since that time is in the bundle.
- The failing tests are written: commit `01fd9f5a3`, `tests/since-language-taken-down.test.ts`, on the local branch `story-1203`.

## Acceptance criteria

- [ ] A language taken down in Main, with an edit or without, is down on the other site and the others are live, for a page and a Library item.
- [ ] Both languages taken down, with an edit or without, are down there.
- [ ] A language brought back is live there.
- [ ] A language taken down before that time, and live on the other site, stays as it is there.
- [ ] The tests fail before the change and pass after, on SQLite and Postgres.
- [ ] A Library item whose languages can't be told is named in `leftOut`, and a `crombolo` command that takes what was done since a time says so, or the doc says that none does.
- [ ] The release notes of 0.118.0 have it, with what to look for on a site that took changes from 0.117 or before.
