# 512 — A big site's content checked by the compiler

**Epic:** T — Types and templates · **Priority:** could · **Size:** M
**Depends on:** 504, 373

## Story

As someone running a site of thousands of pages, I want to know whether the compiler can
check all of its content files, and how long it takes, so that a wrong value is found in
CI without opening each file.

## Context

Decided planning `504` (2026-12-05): content files are checked by the CMS's reader in
`site build --check`, which needs no compiler, and by the editor for the file that is
open. `types check --static` leaves `content/` out. Compiling every page file was not
measured, and could be slow at the size of a large site.

The repo is on TypeScript 7.0.2. Measure on the stable 7.1 (`373`), which is still to
come, so the number written down is the one a site will see.

## What to build

- **A generated site** of several thousand pages, Library elements and media sidecars,
  with block lists, written as `content export` writes them.
- **The time** for `types check --static` with and without `content/`, and the memory,
  written down in `docs/content-transfer.md`.
- **If it is fast enough,** `types check --static --content` compiles `content/` too.
  If it is not, the finding is recorded here and nothing is built.

## Acceptance criteria

- [ ] The generated site and how it is made are kept, so the measurement can be run again.
- [ ] The times and memory, on TypeScript 7.1, are written down.
- [ ] `--content` is built, or not building it is recorded with the numbers.
