# 819 — A first start and an import hold less at once

**Epic:** M — Running at scale · **Priority:** should · **Size:** M · **Release:** 0.112.0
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

## Plan

1. **Profile first,** and write here what holds the memory at each step's peak: the site as read, the plan, what the
   transaction keeps, the published cache built after it, or the server's own start.
2. **Read as it writes:** hold the site's list, and read each page's values, media and files when their turn comes.
3. **Give back what was read** before the published cache is built.
4. Do only what the profile shows is worth it, and say what was left.

## Acceptance criteria

- [ ] The profile, before and after, is in this story.
- [ ] Each of the two steps holds at least 50 MB less in the 512 MB test, or the story says why not.
- [ ] The test's budgets for them are lowered to what is measured, so that it stays so.
- [ ] The same is measured on a site of 3,000 pages, and `docs/operations.md` says what fits in 512 MB.
- [ ] An import is still all or nothing: one that fails at any point leaves the site as it was.
- [ ] Neither takes more than a tenth longer.
- [ ] `crombolo import`, here and with `--profile`, does and says what it did. No new operation, so no command.
- [ ] Tests on SQLite and Postgres; release notes.
