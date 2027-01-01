# 1153 — What is restored on one site comes back on the other

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.119.0
**Depends on:** 1078, 1143, 1151, 1152, 1279

## Story

As an editor with two copies of a site, I want something I restore on the first to come back on the second, whatever the second’s bin has done since, so that the two stay the same.

## Context

**Decided by the maintainer, 2026-12-30:** the recycle bin is a list, not a place. The rows stay as they are, under the bin’s root, with their ids, versions and comments. Nothing in the bin can be edited, moved, nested, sorted or published, in Main or from a workspace. *Restore* is a change with no workspace (`1148`), to where the item was or to another place. *Delete permanently* and *Empty* stay. What is in the bin goes by itself after a number of days. Every command, protocol capability, Management API route and webhook that names the bin keeps answering.

`1078` is about a deletion that is carried. This is about the way back, and about two bins that empty at different times. A deletion made for good on the first site arrives in the second’s bin (`430`), and emptying a bin is told to nobody.

## Plan

**What is so today,** read in the code and not run (`packages/server/src/change-transfer.ts`)

- A restore made by hand is carried as `restored: true`, and the second site takes the item out of its bin, or makes it again where it was deleted there for good (`stagePage`). The bundle names the top item; what is below it comes out with it only where the second’s bin still has it.
- An edit to what only the second site has in its bin takes it out there (`430`). An edit made in the bin on both leaves it there (`1045`).

**What is changed, in order**

1. **A restore says all it brings back.** A published change does, since `1279`, which came out of this story: each item below, whole, and who may see it. `exportWorkspace`, for an open workspace that takes something out of the bin, still names the top item alone: that is to do here.
2. **Taken:** an item in the second’s bin comes out, unpublished as a restore leaves it (`1151`). Where the same change also puts it live, each language is as the first has it (`1143`). One the second no longer has is made again under its key. One that was moved or restored there since is a conflict, as a moved page is.
3. **Restored to another place** is carried as a restore and a move in one, and is refused in words where the second lacks that place.
4. **A deletion taken** starts its days there when it is published.
5. **`1045`’s mark** is read still, for changes recorded by 0.117.0 and sites that run it. Nothing new writes it.

**Decided by the maintainer, 2026-12-30:** a deletion that arrives from another site has the receiving site’s own days, by its setting, from the day it is published there.

**Settled here.** What goes by itself, and what is emptied, is told to no other site, as `430` has it.

**Tests,** the first failing first, on both databases and between the two: `tests/restore-carried.test.ts` (in the second’s bin, gone from it, in part, moved there since, another place, taken while open, a Library folder, media with its file); a change from and to a site of 0.117.0.

**What may break.** A 0.117.0 site reads the items below as items of their own and passes over what it doesn’t know: to be tried, not assumed. The bundle is larger by what is below.

**Order and size.** M. After `1078` and `1143`, which change the same functions, and before `1088`. No migration. Nothing to draw.

## Acceptance criteria

- [ ] A restore taken by another site brings the item to what the change says it is after, not only to its place: an item the second site holds as it was before a change it never got (`1078`, seen on 0.117.0) ends the same on both.
- [ ] What is restored and published on one site is on the other once the change is taken, with all below it, live in the same languages and open to the same people, whether the other’s bin still has it, has part of it or has none.
- [ ] What can’t come back there is named, and nothing is live there that isn’t on the first.
- [ ] A deletion that is taken goes by itself there after that site’s own days, counted from its publish there, and tells the first site nothing.
- [ ] A change with a restore passes between 0.117.0 and this release both ways, and what the older one leaves out is in the release notes.
- [ ] A restore, and days that pass on one site alone, join the second site’s sequences (`1049`).
- [ ] No new `crombolo` command: `changes export`, `stage` and the rest carry it.
- [ ] Tested on SQLite and Postgres. `docs/changes.md` and `docs/remote-protocol.md` say it. Release notes.
