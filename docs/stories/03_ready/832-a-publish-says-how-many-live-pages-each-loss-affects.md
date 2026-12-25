# 832 — A publish says how many live pages each loss affects

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** to be decided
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

## To decide, when planned

- **Media, members and Library items** hold values too: whether they are counted with pages, apart, or not at all.
- **Where a retired type is refused today** because pages of it stay (`typeKept`): whether the count joins that refusal.

## Acceptance criteria

- [ ] Every item that must be accepted and takes something from pages says how many pages it affects: a property or a
      type retired, a property purged, a data type removed, an editor changed, a property made invariant, a language
      removed.
- [ ] How many of those are live is given on its own, beside the number in all.
- [ ] A page counts once, however many languages or blocks hold the value. A value inside a block counts for the page that
      holds the block.
- [ ] None is said as none. Where it cannot be counted, the number is absent, never 0.
- [ ] They are numbers in the plan's JSON, and in the words the back office and the command line show.
- [ ] The classes stay as they are: a retirement gains a count and stays `additive`.
- [ ] They are counted in a few queries for the whole plan, not one for each item or page.
- [ ] `crombolo workspace status` and `crombolo workspace publish --dry-run` say them, in a site's own folder and with
      `--profile`, with `-o json`, and a test runs each.
- [ ] They are in the supported API and `docs/changes.md`, with tests on SQLite and Postgres and release notes.
