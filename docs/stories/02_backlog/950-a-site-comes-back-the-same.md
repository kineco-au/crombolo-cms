# 950 — A site comes back the same

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 938, 940, 1124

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

1. **One helper** does the four round trips on a site and says what differs, using `949`'s way of writing down what is left.
2. **The list of what isn't carried on purpose,** each with why, read by the helper.
3. **After `938`'s sequences** on release builds, and after a share of its pairs on every push.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Built after `1124`, so that it is written once, for a site whose Main is read only.

## Acceptance criteria

- [ ] Each round trip runs after `938`’s sequences on release builds, and after a share of its pairs.
- [ ] What isn’t carried on purpose, such as an export without the recycle bin, is on a list with why. Anything else that differs fails.
- [ ] The damage check of `940` finds nothing on the site that comes back.
- [ ] It fails on `947`’s fault with its fix taken out.
- [ ] Every fault found is fixed in 0.117.0, here or in a story of its own.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says so.
