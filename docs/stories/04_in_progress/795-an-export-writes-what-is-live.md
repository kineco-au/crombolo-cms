# 795 — An export to content files writes what is live, not edits still unpublished

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.111.0
**Depends on:** 163, 793

## Story

As someone keeping a site's content as files, I want an export to say what is live as live and nothing
else, so that applying the files again never publishes an edit nobody published.

## Context

Found as story `793` was built. `crombolo content export` (`exportSeed`, `packages/server/src/seed/export.ts`)
read each page's latest saved values and marked the file as live where any of the page was:

1. **A live page with edits not yet published** was written with those edits. `site apply --publish`, or
   publishing a workspace the files were staged in, put them live.
2. **A page live in one language and not in another** was written as live in both, since `published` in a
   content file was yes or no for the whole page.

Both are older than `793`. What passes between sites as a change was put right there: it carries what was
live, and the edits stay behind.

## Decided

Following story `793`'s rule for what leaves a site, not asked again:

- **A live page or Library item is written as it is live,** its name included. Its unpublished edits stay on
  the site, and the export names each page they were left out of.
- **One that is not live** is written as last saved, with `published: false`, as before.
- **`published` takes a list of languages** where only some are live: `published: ['en-US']`. The others are
  written as last saved and applied as drafts. `true`, `false` and leaving it out mean what they did.

## Acceptance criteria

- [x] A live page with an unpublished edit is exported with its live values and name, and the export says
      whose edits it left out, in `-o json` too. The same for a Library item.
- [x] Applied to another site and published, the files give that site what was live here, and no edit that
      was not.
- [x] A page live in one language alone is live in that one alone after an export and an apply.
- [x] A language in `published` that the site or the page's name does not have is refused, with its line.
- [x] A page never published is exported as it was before.
- [x] Tests on SQLite and Postgres, `docs/bundles.md`, `clispec.json`, `surface.json`, release notes.

## Implementation

- `exportSeed` (`packages/server/src/seed/export.ts`) reads a page or Library item with `byKeyLive`, story
  `793`'s reader, and falls back to the last saved where none of it is live. `leftOut` names the files.
- `compileSeed` (`compile.ts`) gives each language its own `published`; a listed language with no name on the
  page is `language-missing`, at the line of the list.
- Tests: "an export of what is live" in `tests/seed.test.ts`, each failing on the code before.
