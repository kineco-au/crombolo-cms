# 603 — What visitors search for

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As an editor, I want to see what visitors search our site for, above all what found nothing, so
that I know which pages are missing and which words ours don't use.

## Context

Written 2026-12-15, beside story `602`. Story `140` left search analytics out.

- **Nothing is kept today.** A template's `search()` and the Delivery API's `v2/search` answer
  and forget.
- **An analytics tool sees only part of it:** the words, where they are in the address, but not
  how many results there were unless the site sends it.
- **It feeds story `596`,** whose synonyms need someone to notice the words that fail.
- **Where to count.** `siteSearch` (`packages/data/src/site-search.ts`) is the one place every
  search passes, whichever provider answers. It is also passed by `crombolo search` and by
  previews, which must not count.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **A count for each phrase, language and day,** with how many results it last found.
2. **What looks like an e-mail address or holds a long number is never kept.** Everything else is
   listed, even searched for once, so a name somebody typed can show. The docs say so.
3. **On to begin with, and kept for 12 months.** Both can be changed.
4. **In Insights, beside story `602`'s top pages,** for anyone with that section, and there with no
   analytics tool set up. Its settings and clearing are in Settings with site search. Changed
   2026-12-16 from the Content section: Insights is in the top menu with a permission of its own
   (story `602`, decisions 7 and 8; [design board](https://claude.ai/artifact/Fx2sJw7fTZuzNActr8Zr7K)).

## Plan

Read from the code 2026-12-15.

1. **Where it counts.** Not in `siteSearch`, which `crombolo search` calls too, nor always in
   `siteSearchFor`, which previews, error pages and Crombolo's own reads of a page call as well
   (read again 2026-12-16). Its caller says whether a visitor is asking. Two in `server.ts` do, a
   page's render and the part of a page loaded after it, and so does the Delivery API's `search`
   port. Not counted: a workspace's site (`servingWorkspace()`), a `skip` above zero, or a search
   refused. Several searches in one render each count, as each has words of its own; the same
   words twice in one render count once.
2. **The phrase** is trimmed, its spaces made one, and cut at 100 characters. Case and accents are
   folded to group by; the last way it was typed is what is shown. Dropped whole: anything with an
   `@` between words, or seven digits or more once spaces, dots and dashes are taken out.
3. **As you type.** Nothing says who is searching, so letters can't be tied to a person. A phrase
   waits three seconds in memory, and is dropped if a longer one starting with it arrives in the
   same language. Two people's searches will now and then be taken for one; the docs say so.
4. **Writing.** Each server adds up in memory and writes every 10 seconds and on stopping, adding
   to the row for that phrase, language and day, so several servers make one count. A server that
   crashes loses up to 10 seconds. At most 5,000 phrases a day are kept, so a bot cannot fill the
   table; what is past that is counted as a total and said on the screen.
5. **The table** `site_search_phrase`: day, language, the folded phrase, as typed, times searched,
   results last found, times nothing was found, and times nothing was found with a filter on. Its
   migration takes the next number and release when it is built, and goes in every test rewind.
6. **Removing old days** is a daily job beside the audit log's retention (`jobs.ts`).
7. **Settings:** `siteSearch.countSearches` and `keepSearchesMonths` in the config, changed in
   Settings as Search & sharing's are, and shown as set there when the environment says.
8. **The screen:** Insights, Site searches. A period, a language and two lists, all searches and
   found nothing; a filter for words. Searches that found nothing only because of a filter are
   marked. No tool or package is needed.
9. **Commands:** `crombolo site-searches list`, with `--nothing-found`, `--from`, `--to`,
   `--culture` and `--take`, and `crombolo site-searches clear`, which asks first and is audited;
   through a `site-searches` capability in the remote protocol.

**Order.** The phrase rules and counting, tested on their own; the table and writing; the job and
settings; the routes and screen; the commands; docs.

**Risks.**
- **A search page kept by Crombolo or a CDN** answers without searching. Check whether a page that
  calls `search()` is ever shared by Crombolo's own cache; if it is, its repeats are not counted.
- **Days** are the site's own time zone or UTC: use UTC, as the rest of the database does.

**Left out:** what people click in the results, and searches tried again in other words. Both need
to follow a visitor.

## What it has to get right

- **Never who searched:** no address, member, cookie or browser is kept.
- **A search is not slowed** by counting it. Counts are gathered in memory and written
  together, so a busy site or a bot does not write to the database for each search.
- **Later pages of one search** are not new searches, nor is each letter typed into a search box
  that answers as you type.
- **A search with filters** that finds nothing is told from one whose words find nothing.
- **Several servers** add to one count.
- **Growth is bounded:** a limit on phrases kept in a day and on a phrase's length, and old days
  removed on a schedule.
- **A search page served from a cache or a CDN** is not counted. The docs say so.

## Acceptance criteria

- [x] A list shows the phrases searched for in a chosen period, most first, with how many times
      and how many results they last found, for one language or all.
- [x] Another shows those that found nothing.
- [x] Phrases differing only in case, accents or spacing are one.
- [x] Searches from templates and from the Delivery API are counted. Those from a preview, a
      workspace's site, `crombolo search` and later pages of results are not.
- [x] Nothing kept says who searched. An e-mail address, or seven digits or more, is never
      written to the database or a log.
- [x] Letters typed one at a time into a search box that answers as you type count as one search.
- [x] Anyone with Insights sees the list, with no analytics tool set up. Someone without it is
      refused by the server too. Turned off, with no tool set up, there is no Insights.
- [x] What is kept is removed after 12 months, or the time set, and can be cleared by hand, which is audited.
- [x] Turned off, nothing is counted.
- [x] It works with the built-in search and with a provider of a site's own.
- [x] Every operation is a `crombolo` command too, here and with `--profile`, with `-o json`:
      the phrases, those that found nothing with `--nothing-found`, by period and language, and
      clearing. Named so as not to read as a search for a word (`crombolo search <query>`).
- [x] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [x] Unit tests on SQLite and Postgres, the migration named for the release it ships in, and
      two servers counting at once.
- [x] `docs/search.md` says what is kept, for how long, and how to turn it off.

## As built

Built 2026-12-16, in the release after 0.102.0. How it works and what is kept is in
[`docs/search.md`](../../search.md#what-visitors-search-for).

- **Data:** `packages/data/src/search-phrases.ts` holds the phrase rules and the table's reads and
  writes; migration 129 `AddSiteSearchPhrases` makes the table and gives `insights` to every group
  with Content.
- **Server:** `packages/server/src/site-searches.ts` has the counter, the settings, the hourly
  removal and the answers, the same for the back office and the remote protocol.
- **Screens:** `insights-tree.js`, `site-searches-view.js` and `site-searches-settings.js`, a third
  tab in Settings → Search. That screen always underlined its first tab; it follows the open one now.
- **Commands:** `crombolo site-searches list`, `settings` and `clear`.
- **Settings** follow Search & sharing's: what is saved in the back office wins over the
  configuration and the environment.
- **Where a live site is named,** Insights is this site's own. The live site's searches are read there,
  or with `--profile`.
- **Story `602`** adds Top pages to the section, and shows Insights when a tool is set up even with
  searches not counted (`shownSections` in `ports.ts`).
