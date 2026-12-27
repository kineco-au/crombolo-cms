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

**To decide when it is planned:** whether it is `crombolo content check` with more to say, or a command of its own; and which of these it may repair.
A repair is asked for by name, shown first, and can be undone.

## Acceptance criteria

- [ ] Each kind above is found, with a test that puts the damage there first and shows nothing said of a sound site.
- [ ] It changes nothing unless a repair is asked for. What it can't repair, it says what to do about.
- [ ] A `crombolo` command does it, in a site's folder and with `--profile`, with `-o json` and an exit code for damage found. Someone limited to a folder
      is told only of what they may open.
- [ ] It reads a site of 100,000 items without holding all of them in memory or stopping writes, with the time measured and written here.
- [ ] The tests of `892`, `926` and `938` run it once they have finished, and fail on anything it finds.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
