# 819 — A first start and an import hold less at once

**Epic:** M — Running at scale · **Priority:** should · **Size:** M · **Release:** 0.113.0
**Depends on:** 698

## Story

As whoever runs a site on 512 MB, I want its first start and a whole-site import to need less memory, so that a
site larger than the one we test with still fits.

## Context

In the 512 MB load test (1,000 pages, 200 media) these two come nearest the limit. Measured 2026-12-25:

| Step | Peak, file cache included | Held, without it |
| --- | --- | --- |
| first start, writing all its content | 430 to 474 MB | 383 to 417 MB |
| site import | 463 to 488 MB | 383 to 394 MB |
| a restart, for comparison | 380 to 447 MB | 366 to 397 MB |
| quiet, no workspace open | — | about 165 MB |

What they hold is likely to grow with the site, so they set the largest site that fits. An import reads the whole site into
memory (`packages/transfer/src/load.ts`), then writes it in one transaction (`import.ts`), on purpose: a failure
anywhere leaves the site as it was. That stays.

### Found reading the code (2026-12-25)

- **`loadBundle` reads every media file into memory at once,** only to hash it (`bundleIntegrity`). The test's site has
  25 MB of media, which hides it: a library of 500 MB would very likely not import on 512 MB.
- **An import into a workspace is read up to three times:** by the remote's `applyBundle`, by `installBundleContent`
  and by the staging in `change-transfer.ts`.
- **Staging holds the site twice,** as it is and as it will be, to compare them.
- **Each page is held as text and as data** until reading ends.

## Plan

Planned 2026-12-25. Built before `581`, which changes how media is exported and imported.

1. **Measure first,** and write here what holds the memory at each step's peak: 1,000 pages, 3,000, and a large media
   library. With nothing else running on the machine.
2. **Hash media files a piece at a time,** as `hashFile` does. The hash is the same, so exports and signatures made
   before stay valid.
3. **Read an import once,** and pass it along.
4. **Let go of what is finished with:** a page's text once parsed, and the import before the published cache is built.
5. **Compare page by page when staging,** if the profile shows it is worth it.
6. **The first start** goes through the same import, so gains from the same. Anything more depends on 1. Part of its
   peak is the server starting, which this leaves alone.
7. **Measure again,** and lower the budgets.

Dropped from the first plan: reading each page only when it is written. All of them are checked before anything is
written, or an import would not be all or nothing.

## Acceptance criteria

- [x] The profile, before and after, is in this story.
- [x] Each of the two steps holds at least 50 MB less in the 512 MB test, or the story says why not.
- [x] The test's budgets for them are lowered to what is measured, so that it stays so.
- [x] The same is measured on a site of 3,000 pages, and `docs/operations.md` says what fits in 512 MB.
- [x] Reading an import with 300 MB of media takes little more memory than one with none.
- [x] An export made before still opens, its signature too; a changed, missing or extra media file is refused in the
      same words.
- [x] An import is still all or nothing: one that fails at any point leaves the site as it was.
- [x] Neither takes more than a tenth longer.
- [x] `crombolo import`, here and with `--profile`, does and says what it did. No new operation, so no command.
- [x] Tests on SQLite and Postgres; release notes. (Postgres runs in CI.)

## Implementation

- **Hashed a piece at a time** (step 2): `loadBundle` feeds each file to the bundle's hash as it reads it; media, public
  files and a site's code go in 256 KB pieces, as they do for `packageDigest`, which the signature covers. The hashes are the
  same: `tests/fixtures/bundle-before/signed-site.tgz` was made and signed before the change, and `bundle-before.test.ts`
  holds both and the refusals of a changed, missing or extra media file.
- **Content files too:** building a bundle from them leaves the media where it is and copies it, rather than holding it.
- **Read once** (step 3): the bundle the remote, `crombolo import` or a first start has read is passed to the install,
  and from there to the staging. Each keeps its own checks. Before a read is used again its files are hashed again
  (`LoadedBundle.unchanged`); if anything differs it is read anew, and so refused as it always was.
- **What is used is what was checked:** each media file's SHA-256 is kept from the read, and its bytes are held to it
  as it is compared, placed or staged. `docs/bundles.md`, "A bundle is read once, and used as it was checked".
- **Let go** (step 4): a page's text once parsed; a staged import's media, now read one file at a time as it is held; the
  import before the published cache is built. After reading an import, staging it and planning its merge, one of 500
  pages or more has the garbage collected before the next stage (`let-go.ts`), a pause of 15 to 30 ms on 1,000 pages.
- **Comparing page by page** (step 5) is not done: the comparison holds 10 to 15 MB, on 1,000 pages and on 3,000, at
  a point 65 MB or more below the import's peak, so it would not lower it.
- **The first start** (step 6): most of what it held was neither the site nor the media. The reader of TypeScript content
  files built each string a character at a time, leaving two million small strings behind for 1,000 pages. It now takes
  them a run at a time (`definition-parse.ts`). And every start read all the content files to ask whether the site was
  new; it asks the database first, so a site with content does not read them, which is most of the restart's gain.

### Measured

In the 512 MB container, arm64, 2026-12-25. MB held, the profile before and after, on 1,000 pages and 200 media (29 MB):

| At | Before | After |
| --- | --- | --- |
| first start: content files being read | 359 | 234 |
| first start: they are a bundle | 374 | 262 |
| first start: the bundle read | 391 to 400 | 246 to 251 |
| first start: content being written | 254 to 277 | 268 to 291 |
| import: unpacked | 251 | 241 |
| import: read, by the remote, the install and the staging | 286, 311, 316 | 239, 234, 244 |
| import: compared with the site | 317 | 253 |
| import: staged | 341 to 384 | 278 to 318 |
| import: approved and merged | 381 to 399 | 292 to 321 |

- **The first start holds 97 MB less** in the 512 MB test: 393 on average in three runs before, 296 in six after.
- **The import holds 49 MB less,** 388 and 339, so just short of 50. What is left is the merge, not the import: it plans
  every page three times (as it is sent, as it is approved and as it is run), and the server's memory outside its heap grows by
  about 50 MB over staging and merging. Holding less there means changing how a workspace is merged, which this story does not.
- **3,000 pages:** three runs each, the first start held 485 to 487 before and 374 to 387 after. The import into a
  workspace held 426 or 427 before and 423, 424 and 457 after, so no less: at that size the merge alone sets its peak. Its
  reading holds 281 where it held 341 to 368. Written straight to Main, one run each, 359 before and 348 after.
- **A large library:** `readBundle` took 350 to 379 MB more with 300 MB of media before. After, it takes 49 to 66 MB
  with 40, 300 or 900 MB, and 11 to 50 with none: the difference is one collection of the runtime's, whatever the size. A
  first start with 300 MB more media was killed before, and holds 293 after.
- **Time:** alternating runs, three of each. 1,000 pages: the first start 8.5 to 9.5 s before and 8.1 to 8.8 after, the
  import 3.5 to 4.2 and 3.5 to 4.1. 3,000 pages, on a busy machine: 21.8 and 22.5 s on average, and 12.3 and 13.1.
- **Budgets lowered** by the test's rule: both steps' three figures, and *held* for the restart.
- **Not seen yet:** Postgres, which only CI runs, and the lowered budgets on CI's slower x64 runners.
