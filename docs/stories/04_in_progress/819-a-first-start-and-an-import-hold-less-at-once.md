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

- [ ] The profile, before and after, is in this story.
- [ ] Each of the two steps holds at least 50 MB less in the 512 MB test, or the story says why not.
- [ ] The test's budgets for them are lowered to what is measured, so that it stays so.
- [ ] The same is measured on a site of 3,000 pages, and `docs/operations.md` says what fits in 512 MB.
- [ ] Reading an import with 300 MB of media takes little more memory than one with none.
- [ ] An export made before still opens, its signature too; a changed, missing or extra media file is refused in the
      same words.
- [ ] An import is still all or nothing: one that fails at any point leaves the site as it was.
- [ ] Neither takes more than a tenth longer.
- [ ] `crombolo import`, here and with `--profile`, does and says what it did. No new operation, so no command.
- [ ] Tests on SQLite and Postgres; release notes.
