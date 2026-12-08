# 549 — A site's own tables seen on each side

**Epic:** O — Building a site · **Priority:** should · **Size:** XL
**Depends on:** 062, 189, 545

## Story

As a developer on a working copy, I want to look at what the site's own tables and its
extensions' tables hold, on this site and on the live site, so that I can build against
what is really there without copying the live site's rows anywhere.

## Context

A site's code and its extensions declare tables of their own (062, 189). The back office
shows none of them. On a live site, visitors and the site's code write them: orders,
bookings, stock alerts. They move only whole, in an export and import of the site's
data, anonymised as the site declares (`database.anonymise`); a change never carries
them, and there is no way to look at one table's rows.

## Decided (2026-12-08)

- **A Data section, on both sides** (545). This side lists this site's rows. The live
  side lists the live site's rows, read as they are looked at over the remote protocol.
  Nothing is copied between the sides.
- **The live side is read-only.** No row is added, changed or deleted from the working
  copy.
- **Personal columns are hidden on the live side.** A column the site's `anonymise`
  rules name is shown as hidden, to everyone but a person holding the right to see
  sensitive data. A table with no rule declared shows only its row count, as an
  anonymised export carries it empty.
- **Each table says who writes it:** made here, or written on the live site. A table
  made here travels to the live site as its owner's content does, and the live side
  shows it as it went live. To be settled here: how a table declares this, and how a
  table made here travels (in a change, or with the site's code).

## Shape

- **The list** groups tables by owner (the site, each extension), and by who writes
  them. A table opens as rows, newest first, with paging, a filter on one column and
  sorting by one.
- **Read on this side too,** in this story: editing a table's rows from the back office
  is not part of it.
- **A grant of its own,** with the sensitive toggle beside it, shown to nobody by
  default. The client on the live site needs it too.
- **The remote protocol** gains listing tables and reading a table's rows under those
  rules, offered by capability.
- **Reads are audited on the live site** where a hidden column was shown, naming the
  person.

## Decided in planning (2026-12-08)

1. **A table says it is made here on its step:** `s.createTable('species', {…}, { madeHere:
   true })`, in the site's steps or an extension's. A released step cannot change, so an
   existing table is declared, or changes its mind, by a later step:
   `s.alterTable('species', { madeHere: true })`. Every other table is written on the live
   site, and nothing of it travels.
2. **A made-here table's rows travel in a change, as 544's settings do:** a file of keyed
   lines per table (`data/<owner>/<table>.jsonl`, one line a row, keyed by its primary key),
   written from the rows, merged by row, and applied touching only the rows it names, after
   pages. The site's code writes the rows on this side as now; the next change after a write
   carries them. 16 MB a table. The live side shows the rows as they went live.
3. **The live side reads through 546's helper:** GET-only routes on the live site behind a
   capability of their own, listing the tables and reading a table's rows, paged `{ total,
   items }`, with `Crombolo-Acting-For`, under the Data grant on both sites.


- [x] Data lists this site's tables on this side and the live site's on the live side,
      and opens each as rows.
- [x] Nothing in it changes a row on either side.
- [x] A column named by the site's `anonymise` rules is hidden on the live side from a
      person without the sensitive right, and a table with no rule shows only its count.
- [x] A person without the grant sees no Data section.
- [x] A hidden column shown to a person with the right is audited on the live site.
- [x] `docs/` says how a table declares who writes it. Check and tests are clean, with
      a test against two real sites.

## Built

- **Data on both sides** (`site-tables.ts`, `data-api.ts`): a section of its own,
  `Crombolo.Section.Data`, held by no group at first, `both` with a live site named. Tables
  grouped by owner and by who writes them; rows newest first (a made-at timestamp, else the
  first timestamp, else the key), paged 50 (100 at most), one sort and one filter checked
  against the declared columns. Read only on both sides.
- **The live site:** `tables` and `tables/:owner/:table/rows` behind `site-tables`, under the
  Data grant; columns the anonymise rules name are hidden, a table with no rule shows its
  count; `Crombolo-Sensitive` (sent only for a person holding the right here) is honoured
  only for an account that may, and the read is audited naming the person.
- **Seeing hidden columns:** `Crombolo.Data.Sensitive` ("See hidden columns" in the group
  editor), and the Sensitive data group and administrators as for sensitive form answers.
- **Made here** (Part B): `createTable(…, { madeHere: true })` and `alterTable(name,
  { madeHere })`, `madeHere` on each compiled table; a step without it hashes as before.
- **Rows in a change** (`table-rows-files.ts`): `data/<owner>/<table>.jsonl`, one keyed line a
  row by its primary key, merged by row, applied touching only the rows named, each owner's
  tables in the order they were made, after pages; a database file, so levelling, the
  locked-site finding and `afterPages` apply as to 544's. Rows written by the site's code are
  recorded as an outside change as an edit opens, before a merge and at boot; the first time
  after the upgrade quietly. A table past 16 MB is left out with a warning and a note on the
  merge plan (`rows-left-out`). A file that goes away deletes nothing.
- Tests: `site-tables` (two real sites, SQLite and Postgres), `data-model`, `table-rows` (two
  real sites, SQLite and Postgres).
