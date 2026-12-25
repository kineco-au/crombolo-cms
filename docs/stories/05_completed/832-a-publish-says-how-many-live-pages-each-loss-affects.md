# 832 — A publish says how many live pages each loss affects

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.113.0
**Depends on:** —

## Story

As someone about to publish a change that takes something from pages, I want to know how many pages it affects and how
many of those are live, so that I can judge it before I accept it.

## Context

Asked for by people who host Crombolo, 2026-12-25. Checked in the code at 0.112.0:

- **Only some items carry a number.** A plan's `files.items` has `pages` where the change's class is `breaking` and the
  item names a type and a property (`workspace-schema.ts`, `pagesHolding`): an editor changed, a property no longer
  varying by language, a property purged.
- **The commonest loss has none.** `property-retired`, `type-retired` and `data-type-removed` are `additive`
  (`schema-changes.ts`), as their values are kept, yet each must be accepted by name (`ACCEPTED_BY_NAME`). Removing a
  field says nothing of how many pages hold it.
- **The numbers there are differ in kind.** `pagesHolding` counts pages with a current value in Main, published or not.
  A language removed says how many values go, not how many pages (`workspace-losses.ts`). A property made invariant says
  how many items lose text, in words only.
- **None says how many are live.**

## Decided

Planned 2026-12-25 with the maintainer.

- **Each kind is counted apart:** pages, media, members and Library items each have a number of their own, shown where
  there are some: "12 pages, 9 live. 140 media items." Live is said of pages and Library items only.
- **A retired type** is refused while any item of it stays (`typeKept`), and the refusal says how many. Its count covers
  what the same change deletes.

## Plan

1. **The count,** once for the whole plan, in the data layer: the items holding each value, blocks included, each once,
   and those of them that are live. A block's values are inside its page's stored value, which `pagesHolding` does not
   look into. Measured on a large site.
2. **The plan's numbers:** in the JSON, by kind, in place of `pagesHolding` and the words of `withLosses`.
3. **The words** in the back office's publish screen and the command line.
4. **Docs and release notes.**

## Acceptance criteria

- [x] Every item that must be accepted and takes something from pages says how many pages it affects: a property or a
      type retired, a property purged, a data type removed, an editor changed, a property made invariant, a language
      removed.
- [x] How many of those are live is given on its own, beside the number in all.
- [x] Media, members and Library items affected are counted in the same way, each kind with a number of its own.
- [x] A page counts once, however many languages or blocks hold the value. A value inside a block counts for the page that
      holds the block.
- [x] None is said as none. Where it cannot be counted, the number is absent, never 0.
- [x] They are numbers in the plan's JSON, and in the words the back office and the command line show.
- [x] The classes stay as they are: a retirement gains a count and stays `additive`.
- [x] They are counted in a few queries for the whole plan, not one for each item or page.
- [x] `crombolo workspace status` and `crombolo workspace publish --dry-run` say them, in a site's own folder and with
      `--profile`, with `-o json`, and a test runs each.
- [x] They are in the supported API and `docs/changes.md`, with tests on SQLite and Postgres and release notes. (Postgres runs in CI.)

## Implementation

- **The count** is `countAffected` (`data/src/repositories/affected-items.ts`): the whole plan's losses together, Main's items
  read 10,000 node ids at a time. A block's values are not rows of their own but inside its page's stored value, which a test
  asserts, so stored block values naming a type or language asked about are read, 200 at a time, and looked into at any depth.
  It replaces `pagesHolding`. `docs/schema-as-code.md`, "What a change costs", has the rules.
- **What counts:** Main's items before the publish, by their latest saved value; those the same change deletes and those in the
  recycle bin count, the latter never as live. Blueprints and other workspaces' pages do not. A page that embeds a Library item
  is not counted, the Library item is.
- **`pages`** keeps its place in the plan's `files.items`, and is now pages alone, with `livePages`, `media`, `members`,
  `libraryItems` and `liveLibraryItems` beside it. For a property made invariant, or no longer varying by environment, it is
  the items that lose something.
- **A name Main does not have** has no numbers. A type or property renamed in the same change is counted by Main's name.
- **The words** end what the item says (`affectedWords`, `workspace-losses.ts`), so the back office, the command line and a
  refusal say the same.
- **The publish screen** lists the changes to types and files under *To accept*; before, they were named only by the refusal.
  `crombolo workspace status` lists them too, and `publish --dry-run` those already accepted; both have `toAccept` in JSON.
- **A property purged** is counted if a plan holds one, but none does: `crombolo types purge` is a command of its own, unchanged.
- **Gap:** sending for approval says the counts in its refusal, and has nowhere to tick them, as before.
- **The supported API** has no TypeScript name for a plan: its JSON is described in `docs/changes.md` and `docs/workspaces.md`.
- **Tests:** `affected-items`, `workspace-schema-api`, `workspace-designers`, `workspace-losses-cli`, `workspace-backoffice`;
  measured by `tests/load/affected-items.bench.ts`. No migration.
- **Measured** on SQLite with 100,000 pages in three languages, half holding 12 blocks: 0.6 to 1.4 seconds for one change, 2.0
  seconds, 104 MB and 334 queries for all seven measured together. A plan that takes nothing away counts nothing.
- **Not yet run:** Postgres, which CI does.
