# 940 — A site’s content is checked for damage

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** L · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who looks after a site, I want to ask whether anything stored in it is damaged, so that I find it before a visitor or an editor does, and know what to do.

## Context

Asked for by the maintainer, 2026-12-27, for the stability release. Several of 0.116.0's faults left something wrong in the database that nothing
says: folders in no list (`937`), fields that lost their type's key (`933`), files published empty (`924`). A site that met one before it was upgraded may still have it.

Today `crombolo content check` lists the pages whose blocks their next save would refuse, and `crombolo health` looks at the site around the content.
Neither asks whether what is stored agrees with itself.

**What it looks for:**

- An item whose parent is gone, is in the recycle bin while it isn't, or whose place in the tree doesn't match its parent's.
- An item in no list: neither in its tree nor in the bin.
- A page or Library item said to be live, in a language, with no published version to show.
- A value of a field its type no longer has under that key, and a field of a type with two keys.
- A type that is deleted and still used, or composed of one that is gone.
- A reference, a sign-in page or a schedule that names something gone.
- A media item whose file isn't in the store.
- A workspace holding a change to something neither it nor Main has.

**Decided** (2026-12-28):

- It is `crombolo content check` with more to say, so that there is one place to ask. A script that runs it may be told of more, which the release notes say.
- It repairs only what has one right answer, such as an item's place in the tree: asked for by name, shown first, with a backup taken before. The rest is
  explained and left alone.

## Plan

1. **A check for each kind,** reading in slices, each with a test that causes the damage first. What `content check` finds today is one kind among them.
2. **The command and its answer:** each finding with its kind, the item, what is wrong and what to do; `--profile`, `-o json` and the exit code it has now (20).
3. **The repairs,** once every kind is found: which has one right answer is listed here then.
4. **The tests of `892`, `926` and `938`** run it when they finish; a site of 100,000 items is timed.

## Acceptance criteria

- [x] Each kind above is found, with a test that puts the damage there first and shows nothing said of a sound site.
- [x] It changes nothing unless a repair is asked for by name, which is shown first and takes a backup. What it can't repair, it says what to do about.
- [x] A `crombolo` command does it, in a site's folder and with `--profile`, with `-o json` and an exit code for damage found. Someone limited to a folder
      is told only of what they may open.
- [x] It reads a site of 100,000 items without holding all of them in memory or stopping writes, with the time measured and written here.
- [ ] The tests of `892`, `926` and `938` run it once they have finished, and fail on anything it finds.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **The check** is `storedDamage` (`packages/data/src/repositories/stored-damage.ts`), beside `storedBlockProblems`; `checkContent` in
  `packages/server/src/content-commands/check.ts` puts them together and leaves out what the person asking may not open. The tree is checked by
  `checkTreeInvariants`, which can now be given a slice, knows what may hold what, and leaves two items sharing a place in the order to the concurrency tests: it
  loses nobody anything. What counts as each kind, and what is by design, is in `docs/diagnostics.md`, "Checking the content".
- **Slices:** 200 nodes at a time by id, no lock or transaction held between, and whatever is found is looked at once more. `storedBlockProblems` held the id of
  every page with blocks; it reads in slices too now.
- **The answer** keeps `items`, the blocks, as scripts have it, and adds `findings` with every kind, blocks among them. A hosted site of an earlier release answers
  `items` alone, and the command says so.

**The repairs, and why these two:**

- `place`: an item's path and level follow from what it is under, so there is one answer. What is below it is put right with it.
- `recycle-bin`: whether an item is deleted follows from where it is. Left alone where it, or something below it, is marked as published.

Left out, as each has more than one right answer or could lose something: an item whose parent is gone (where should it go?), a page marked as published with no
published version (publish it, or take it down?), values under an earlier key (the key may be put back in the file instead), references, schedules,
sign-in pages and files (someone has to choose), and a workspace's leftovers.

**The backup** is `backupBefore`, as `upgrade check --fix` takes it. A hosted server can call it too, so a repair works there when the server can take one; a
database in memory, or Postgres without `pg_dump`, is refused, naming `--backup-taken` in the site's folder. `--backup-taken` isn't taken with `--profile`.

**Tests first:** with the command as it was, `tests/cli-content-damage.test.ts` failed: it said *Every page’s blocks would be accepted* of a site with a page out of place, and exited 0 where 20 was
expected. `tests/stored-damage.test.ts` could not load, as there was nothing to call.

**The tests of 892 and 926** run it as they finish (`expectUndamaged`, `tests/support/undamaged.ts`), and it found nothing in what they leave. 938 isn't built yet,
so its tests run it with that story, and that criterion stays open until then.

**Time:** 100,000 published pages, each with a title, a reference and rich text, on a SQLite file in the test container (2026-12-28): **1.6 seconds**. The heap grew by
at most 24 MB, and of 30 saves made meanwhile on the same connection 95% waited 20 ms or less and the slowest 55 ms. `tests/load/content-check.bench.ts` with
`CROMBOLO_BENCH_CHECK_ITEMS=100000`; there was no media in it, and no server on the database. It then damages the first item and the last, and expects the last
and every reference to the first to be found; that part was added after the run of 100,000, and was run at 10,000.

The first timing took 135 seconds with saves waiting up to 2.9 seconds, partly the test server's own background work, which that run also counted. Each slice was
also asked for by type or `trashed` beside its ids, which lets SQLite read the whole tree again for every slice: slices go by id alone now (`nodeSlices`).
Not timed on Postgres, nor with files in a bucket, where each media file is one request, 16 at once.
