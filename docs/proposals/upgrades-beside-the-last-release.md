# Upgrades: most releases safe to run beside the last

**Status:** proposed · **Date:** 2026-12-18

Make a release that changes stored data leave it readable by the release before, so that during an
upgrade old and new servers can run side by side, and a change the old release cannot read waits for
a major release.

## The problem

Upgrading to 0.103 meant restarting every server at once. Migration 131 rewrote each single-value data
type in place: a single picture picker stored as `Umbraco.MediaPicker3` with `multiple` off became
`Umbraco.MediaPicker.Single`, its settings in Umbraco 19's shape. The same row now meant something a
0.102 server could not read, so a 0.102 server still running showed single pictures and links in their
stored form once it reloaded, and would not start again.

Story `636` makes such an upgrade safe: older servers are named, step aside and are restarted. It does
not make it painless: until a host restarts them, those servers serve only what they already hold, and
nobody edits through them. The less often a release breaks the one before, the less often that happens.

The framework is ready for it. A migration is an `expand` or a `contract`, a contract ships only in a
major release after 1.0 (`tests/migrations.test.ts`), and the `beside` jobs (story `601`) run each
release commit beside the releases before it. What is missing is a way of changing data that keeps the
old reading working, so that a change like 131 can be an expand.

## The proposal

**One rule:** a minor release never changes what existing stored data means. It adds the new form
beside the old, or reads the old form in a new way, and the old form goes in the next major release.

Three ways to follow it, cheapest first:

1. **Readers that ignore what they do not know.** Settings and values stored as JSON gain fields; no
   field changes its meaning. Every release ignores a field it does not know and fills one that is
   missing with its default. Enough for most additions, and free once every reader is written so.
2. **Convert on reading.** The database keeps the old form and the new code turns it into the new form
   in memory, as `findConverter` and `editorAlias18` already do for a bundle made by 0.102 (story
   `634`). Nothing is rewritten, so an old server keeps reading what is there.
3. **Both forms for a while.** The new form goes in a column, or a field, of its own; the old one stays.
   While an older release may be running the new one writes both, so the old one reads what it knows.
   The next major release stops writing the old form and drops it, as a contract.

131 done this way: keep `Umbraco.MediaPicker3` and its settings on the row, put the split editor's
alias and Umbraco 19's settings in new columns that 0.103 reads, write both on save, and drop the old
ones in 2.0. Or convert on reading (way 2) and write the old form as well as the new on save (way 3).

## Alternatives considered

- **Every upgrade a stop-the-world upgrade.** Stop every server, upgrade, start them all. Simple and
  always safe, but the site is down for the length of the upgrade, which is what "pain-free" was meant
  to avoid.
- **Version the API between servers instead of the data.** Servers do not talk to each other: they
  share a database, so the data is what must stay readable.
- **Story `636` alone.** Every upgrade safe, but each breaking one still takes the old servers out until
  restarted. A reasonable floor; this proposal is about how often it is reached.

## Pros and cons

- **For:** most upgrades become a rolling deploy with nothing to coordinate; the `beside` jobs show
  whether a release kept to the rule before it ships; the promise 1.0 makes (`618`) can say so.
- **Against:** each change to stored data costs more: two forms written, a converter kept, a contract to
  remember in the next major. A few changes cannot be made this way at all, as moving to Umbraco 19
  (`277`) could not.

## Recommendation

Adopt the rule for minor releases after 1.0, with story `636` as the floor for the changes that cannot
keep to it, which then wait for a major release. Before 1.0, use it where it is cheap.

## Open decisions

- **What a minor release may still break,** if anything: a change no reader can survive, said in the
  release notes, or none at all.
- **How long both forms are written:** until the next major release, or for a set number of minors.

## The work, in outline

- A reader rule (way 1) written into `docs/packaging-and-upgrades.md`, and every reader of stored JSON
  checked against it.
- A helper for a value read in a new way (way 2), generalising what `findConverter` does for bundles.
- A pattern, and a test helper, for a form written twice (way 3), with its contract waiting in the
  plan for the next major.
- `618`'s promise says which upgrades run beside the last release; the `beside` jobs refuse a minor
  release that breaks it.
