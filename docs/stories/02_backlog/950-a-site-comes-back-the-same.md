# 950 — A site comes back the same

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 938, 940, 949, 1124

## Story

As someone who copies, backs up or undoes, I want to get back the site I had, whatever was done to it before, so that these work on a site with a history and not only on a new one.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. Exports, backups and undo are each tested from a prepared start. `947` is a copy that came back in
another order, found by people who host Crombolo comparing two sites. `938`’s random sequences leave sites nobody prepared, which is what these should be tried on.

**The round trips,** after a sequence:

- Exported whole and imported into an empty site: the second exports the same.
- Imported again into itself as a replace: nothing changes, and the check says so.
- Backed up and restored: the same site, with its files.
- Every step undone, last first: the site as it began, or each thing that can’t come back named.

## Plan

**Today.** `wholeSite` and `apart` (`tests/support/whole-site.ts`, `1049`) say how two sites differ, and `949` adds workspaces, changes and people. `played` (`operation-sequences.ts`) leaves a site at its end with every workspace published.

1. **One helper,** `tests/support/round-trips.ts`, does the four on a site and says what differs:
   - exported whole and imported into an empty site. After `1120` an import lands in a workspace, so it is published there before the two are compared;
   - imported again into itself as a replace, whose check says that nothing changes;
   - backed up and restored, with its files;
   - every change undone, last first.
2. **The list of what isn't carried on purpose,** each with the story or the doc that says why, in the way of `MAY_DIFFER` (`second-site.ts`). It has the recycle bin, open workspaces and earlier versions for an export; nothing for a backup.
3. **When:** after each night's sequences (`1033`), one trip for each seed, chosen by it, so that a night tries as many sequences as it can; and on every push after one pair in sixteen, chosen by its name, all four.
   A failure prints the seed and the trip.
4. `expectUndamaged` on each site that comes back.

**Tests, failing first:** `tests/round-trips.test.ts`: `947`'s fault with its fix taken out, then each trip on a site with a history. SQLite and Postgres; a backup on Postgres needs `pg_dump`, which the test image has since `952`.

**What may break:** nothing a site does. An undo that redirects (`1006`) and one of a bin (`1113`) change what comes back, so those go first, or are on the waiting list with their number.

**Order:** after `949`. **Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Built after `1124`, so that it is written once, for a site whose Main is read only. Size S; M if the share on every push has to be made quick.

## Acceptance criteria

- [ ] Each round trip runs after `938`’s sequences each night, and after a share of its pairs on every push.
- [ ] What isn’t carried on purpose, such as an export without the recycle bin, is on a list with why. Anything else that differs fails.
- [ ] The damage check of `940` finds nothing on the site that comes back.
- [ ] It fails on `947`’s fault with its fix taken out.
- [ ] Every fault found is fixed in 0.118.0, here or in a story of its own.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says so.
