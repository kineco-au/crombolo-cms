# 604 — An imported site's change can be staged on another site

**Epic:** I — Hardening · **Priority:** must · **Size:** M
**Depends on:** 460, 476, 492

## Story

As someone who brings a whole site into one environment and takes it live from there as a
change, I want that change to carry everything the import did, so that the live site ends up
the same, with the same pages closed to the same people.

## Context

Found on 0.100.1, with two sites: a site file holding a members-only page imported into the
first with `--replace`, its change exported (`GET changes/{id}/bundle`), staged on the second
(`PUT changes?stage=true`) and merged there. Story 492 made an import's change exportable.

1. **Who may see a page is lost, and nothing says so.** The import applies the page's rule, and
   the first site shows a visitor the sign-in page. The exported change has no `access` on any
   page, its staging and merge preview say nothing of it, and after the merge **the second site
   serves the page to everyone**. `exportChange` reads rules from the change's items under
   `ACCESS_PREFIX`, which only `ChangeRepository.accessOf` writes, for a person's edit in
   Shared; an import records none. Schedules, places and redirects may be missing the same way:
   not checked.
2. **A change that removes a type and its last pages is refused.** Where the second site holds a
   page of a type the import took out, staging answers 409: `content type "contentPage" was
   removed but 1 document(s) of it exist; keep it, or retire it once they have gone`. The same
   change deletes that page. A direct import with `--replace` allows it (`forceRetireTypes`,
   `bundle-install.ts`); a staged change's workspace sync does not (`sync.ts`).

**Found when planned (2026-12-15), read in the code and not yet reproduced:**

- **Two other ways lose the rule as silently.** A whole site staged as a change (`changes stage`,
  `siteStateOf`) reads a page's name, values and published state, and neither its rule nor its
  schedule. Every edit since a date (`changes/since`, `exportSince`) carries no rule.
- **Earlier addresses** (redirects Crombolo records itself) are in no change. Redirects added by
  hand, and who may see media, travel as settings files; whether an import's change holds them is
  to be tested.
- **The type is counted twice over:** building the workspace (`sync.ts`) and planning the merge
  (`itemsOfType`, `workspace-schema.ts`) each refuse a type that has pages, and neither asks
  whether the change deletes them.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **An import's change made before this is exported with a warning,** which names each page
   protected here whose rule the change does not hold, when it is exported and in the merge
   preview. It is not refused, and no rule is filled in.
2. **It goes out in 0.101.0,** both parts, with everything else on `main`. No patch release.

## Plan

1. **Reproduce it first:** the two-site test of the last criterion, failing.
2. **An import records rules** (`packages/transfer/src/import.ts`, where it writes them): the rule
   before and after as `access/<key>`, only where it changed, in the import's own transaction.
   Schedules the same way as `schedules/<key>`, and a moved page as `places/<key>`. The items are
   those a person's edit writes, so `exportChange` reads them as it is. No migration.
3. **A whole site staged** carries each page's rule and schedule in `siteStateOf`, and in what it
   is measured from (`pageNow`, `pageAt`). A base kept before this has no rules: a page with one
   in the file then counts as changed, so it arrives closed. No rule in either is no change.
4. **Edits since a date** carry the rule of each page made since, and of each whose rule changed
   since, its `before` from the first change that recorded it.
5. **The warning** is worked out at export: a page the change wrote that has a rule here which
   neither this change nor a later one recorded. It travels in the bundle, so the stage and
   `check` answers and the merge preview show it in `notes`, beside the groups a site lacks, and
   `crombolo changes` prints it.
6. **Earlier addresses** are named as left out, as the site's own code is.
7. **A removed type:** both counts leave out the pages the staged change deletes. The merge counts
   again in its transaction, so a page made meanwhile refuses it, named. A page changed here since
   is a conflict and is not deleted, so its type is refused too. The type is retired and its pages
   go to the recycle bin, as a `--replace` does, so a revert finds both.
8. **Docs:** `changes.md`, `content-transfer.md`, and the release notes, which tell whoever has
   moved an import, a staged site or edits since a date to another site to check its protected
   pages.

**Order.** 1 and 2 first, then 3 to 6, then 7 on its own.

**Risks.**
- **A site still on 0.100.1 sends no rules and no warning,** and the receiving site can't tell.
  The release notes say to upgrade the sending site before moving an import's change.
- **Only the rule on the page itself** is carried. A page closed by one above it, not in the
  change, is closed on the other site only if that page is closed there.

## Acceptance criteria

- [x] An import's change records who may see each page it wrote, before and after, and its
      exported bundle carries it; staged and merged elsewhere, the page is closed to the same
      groups.
- [x] Schedules, places and redirects an import sets are checked the same way: each is carried,
      or the change says what it leaves out.
- [x] The same holds for a whole site staged as a change, and for every edit since a date.
- [x] A change made before this, whose import wrote rules it did not record, is exported with a
      warning naming each page protected here, shown at the export, when staged and in the merge
      preview, in the back office and by the command line.
- [x] A staged change may remove a type whose every remaining page it also deletes; the merge
      preview still names the type and each page to be accepted. A page of that type the change
      does not delete is still refused, as now.
- [x] Reverting the merge brings back the pages, their rules and the type.
- [x] A test with two sites covers it end to end: import with `--replace` into one, export,
      stage, merge on the other, then a signed-out visitor asks for the protected page.

## As built (2026-12-15)

- **An import keeps the rule of every page it wrote that has one,** changed or not, so a page the
  other site lacks arrives closed too. `openPagesOf` (`changes-api.ts`) finds those an older
  import did not keep; the bundle names them in `openPages`.
- **Undoing a run puts rules back** (`revert.ts`), an import's included, which the plan had left
  out: the merge's revert needed it, and the two share the code.
- **Notes were answered and shown nowhere,** so the merge screen and the workspace commands now
  show them.
- **Media rules and redirects added by hand** already travel in an import's change as settings
  files. A whole site staged names the media whose rules it leaves out.
- **Tests:** `tests/change-transfer.test.ts` ("story 604") and `tests/site-staging.test.ts`.
