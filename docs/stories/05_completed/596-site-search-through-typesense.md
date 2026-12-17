# 596 — Site search through Typesense: typos, word forms, synonyms and counts

**Epic:** E — Cross-cutting · **Priority:** could · **Size:** L · **Release:** 1.0
**Depends on:** 588, 603, 629

## Story

As a visitor, I want site search to find what I meant when I mistype, to match other forms
of a word, and to say how many results each filter holds, so that I find a page without
knowing its exact words. As an editor, I want to say which words mean the same, so that a
search in a visitor's words finds a page written in ours.

## Context

Split 2026-12-15 from story `588`, which gives the provider interface its filters, counts and
matched words. Hosted systems commonly bundle or connect a search service that does this.

- Typesense documents typo tolerance, stemming, synonyms and facets. Meilisearch documents
  typo tolerance; nothing was found to confirm word forms (searched 2026-12-15).
- An excerpt marks only words that start with what was typed, so a match through a typo would
  show none.
- Templates and the Delivery API call the provider with nothing to catch one that is down.
- **A failing provider also stops back-office search being updated.** In `indexQueued`
  (`packages/data/src/search.ts`) a failed write to a provider outside the database skips the
  item before the database's own index is written, and the oldest 200 are tried again each run.
  With Typesense down, what editors save would not be found in the back office either.

**Tried 2026-12-15** against `typesense/typesense:30.2` in a throwaway container, with a
handful of made-up pages:

| Asked | Found |
| --- | --- |
| A typo: `accomodation`, `marathn` | Yes, with the page's own word returned to mark. A short one (`rnu`) finds nothing |
| A word form: `run` for running, runs; French `cheval` for chevaux, `manger` for mangeons | Yes, by the field's language. The word returned for `manger` was part of one, `mang` |
| A synonym: `lodging` for accommodation | Yes, but not `lodgings`, nor the typo `lodgin`: synonyms do not combine with either |
| Every word needed (`drop_tokens_threshold: 0`) | Yes |
| Counts by type, tag and date range | Yes, after the filters |
| A page under a closed branch, and an open branch inside it | Left out and kept in, in the query: the total and the counts were right |
| A language added later | Its fields are added to the collection in place |
| Memory, 10,000 pages of 600 made-up words, 46 MB | About 190 MB more; the container held 500 MB |

## Decisions

Taken 2026-12-15, each asked on its own:

1. **A provider for Typesense,** in a package of its own, `@crombolo/typesense`.
   Improving the database search was the alternative: SQLite would have stayed well behind
   Postgres.
2. **While the service is down, search says it is unavailable.** The page still loads, and the
   Delivery API answers 503. Falling back to the built-in search was the alternative: every
   page would be indexed twice, for results without typos, forms, synonyms or counts.
3. **Synonyms are kept in the back office and in a file,** as redirects are: edited on a screen
   or from the command line, held in the database, and carried between sites as a content file.
   A file in the site's code alone was the alternative: an editor would wait for a deploy.

Taken 2026-12-17, with the [design board](https://claude.ai/artifact/U8eefYkise9SCiGxCe58qC) (private to
the maintainer), which is the agreed design:

4. **Synonyms is a tab of Settings → Search,** shown only where the provider takes them.
5. **A word is in one group in the whole site.** Adding it to another is refused, saying which has it.
6. **Searches made while the service is down are not counted** in Insights.
7. **Each row of Insights → Site searches has Add synonym,** for those who may open Settings, where the
   provider takes them. It opens a new group with the phrase and its language, or the group the phrase
   is already in.
8. **Synonyms can be changed while the service is down,** and apply when it is back.
9. **The first fill is done without being asked.** A site whose service has no index for it queues
   every published page as it starts. Search says it is unavailable, and Settings → Search Setting
   up, until it is full.

**The licence.** Typesense's server is GPL-3 and its clients Apache-2. Each site runs the
server itself, unmodified; `@crombolo/typesense` is our own code speaking HTTP, and neither
ships nor links it. Nothing found says otherwise; it is a reading, not legal advice.

## Running it

For `docs/search.md`, with the provider:

- Keep the service on a private network, reached only by the site.
- The key stays on the server, in the environment; a browser never holds it.
- The text of members-only pages is sent to it, so a service hosted by someone else holds
  that text. Say so before a site chooses one.
- Measure the memory it needs for a site's pages, and give the figures.

## Plan

1. **The package,** `packages/typesense`, laid out as `packages/shopify`: `typesenseSiteSearch({
   url, key, collection })` for `search.site` in `crombolo.config.ts`, the key from the
   environment. No client library; every call has a time limit. It needs Typesense 30 or later,
   where synonyms became sets of their own, and says so in `health` when it meets an older one.
   `collection` lets several sites share a service.
2. **What is stored.** One collection, a document per page and language, its name and three
   levels of text in fields of that language (`name_fr`, `high_fr`…), with word forms where
   Typesense has them for the language and without where it refuses. A page in no language of
   its own goes in the default language's fields; a search reads the language asked for and
   those. The document holds the page's type, tags as written, publish date, and the ids on its
   path. The collection is made, and a new language's fields added, on the first write.
3. **Ranking and matching** keep the interface's contract: every word must match, by the start
   of a word, a form, a typo or a synonym, and the name counts above high, normal and low. The
   words Typesense matched go in `matched`, widened to the whole word in the page where it
   answers part of one.
4. **Who sees a result.** Each denied node is a clause, `path:!=[denied] || path:=[allowed
   nodes inside it]`. A provider is given ids alone and cannot tell which allowed node is inside
   which denied one, so `SearchAccess` gains that, optional, worked out by Crombolo. Getting it
   wrong shows a protected page, so the conformance checks gain nested branches: open in
   closed, closed in open in closed, and an allowed node above a denied one.
5. **Counts** gain the publish date, in ranges the caller names, beside type and tag: `counts`
   takes them in a template, the Delivery API and its client, and `crombolo search --count`.
6. **Down.** A provider throws `SiteSearchUnavailable`, and so does one whose call fails or runs
   out of time. `search()` then answers no results and `unavailable: true`; the Delivery API
   503 with `Retry-After`; `crombolo search` exits as `unavailable`. The search pages of the
   starter, the demos and the product site say search is unavailable, not that nothing was
   found. It is logged once as it fails and once as it returns, not for each search.
7. **The queue.** The database's own index is written whatever the other provider does, and
   what that one missed is kept for it alone. After a failure a run stops asking until the next,
   and one page that always fails no longer holds up those behind it. Pages are sent in
   batches.
8. **Rebuild and clear.** `index rebuild` fills a new collection and swaps it in when full, so
   visitors go on finding pages; `index clear` empties the one in use. Reload in Settings → Search
   does the same, with the progress story `629` shows.
9. **Synonyms.** A group is two or more words or phrases that mean the same, in one language or
   in all.
   - **Kept** in a table, and travelling as `settings/synonyms.jsonl` (`settings-files.ts`,
     story `544`): so they are held in a workspace, merged by group, carried in a change, and
     refused on a site whose content is locked.
   - **Given to the provider** by an optional `synonyms(groups)` on `SiteSearchProvider`, at
     start and after each change, in Shared alone. One that fails is sent again.
   - **The screen** is decisions 4, 5 and 7, as the design board has it. Each change is audited.
   - **The commands** are `crombolo synonyms list`, `add`, `update`, `remove` and `check`, not
     `search synonyms`, which reads as a search for that word. `check` says what the service
     holds that differs.
   - A visitor's typo or other form of a synonym is not found, as tried above; the docs say to
     list the forms that matter.
10. **`index list` and `index rebuild` take `--profile`,** which neither does today, and `list`
    names each provider and whether it answers.

**Tests.** The suite runs against a stand-in that speaks enough of the API, checked by the
provider conformance. `bun run docker:test:typesense` runs the same checks against the real
service in a container, by hand and before a release that touches the package, not in CI.

**Order.** The queue and "unavailable", which help any provider; the interface and its
conformance; the package; counts by date; synonyms, then their screen; the commands; docs.

**Risks.**
- **A protected page counted or shown** through step 4's clause. It is tested first, on both the
  stand-in and the real service. Each hit is also read back from the published cache, which
  checks that it is published, not who may open it.
- **The stand-in agreeing with us and not with Typesense.** The run against the real service is
  the proof; the stand-in only keeps it.
- **Memory on real pages.** Made-up words say little; measure a real site's.

## Acceptance criteria

- [x] With the provider named in the site's config, site search finds a page from a query with
      a typo, and from another form of a word in it, and its excerpt marks the word found.
- [x] A search answers counts by page type, tag and date range, in templates and in the
      Delivery API.
- [x] Protected pages are found, and counted, only for members who may read them, with open and
      closed branches inside each other.
- [x] The service being down leaves the site serving, and search saying it is unavailable, in
      templates and the Delivery API; what was written meanwhile is indexed when it returns.
- [x] While it is down, back-office search still finds what editors save.
- [x] `index rebuild` leaves visitors finding pages throughout.
- [x] Synonyms are added, changed and removed in the back office and from the command line,
      and searches use them within a minute without a restart. They are held in a workspace,
      carried in a change, and refused on a site whose content is locked.
- [x] The Synonyms tab, and Add synonym in Insights, are shown only where the provider takes them, and
      a word already in another group is refused, in the back office and from the command line.
- [x] A search made while the service is down is not counted.
- [x] A site that names the provider for the first time, or whose service has lost its index, is
      filled without a command, and Settings → Search shows how far it is.
- [x] A site that names no provider searches exactly as before, and a provider written for an
      earlier release still works.
- [x] From the command line, here and with `--profile`, with `-o json`: `crombolo search`
      takes `--count` (there since `588`), a date range among them; `index list` names the
      provider and says whether it answers; `index rebuild` fills it; `synonyms list`, `add`,
      `update`, `remove` and `check`.
- [x] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [x] Unit tests against a stand-in of the service, and the same checks passed against the real
      one; the synonyms table's tests on SQLite and Postgres, its migration named for the
      release it ships in.
- [x] `docs/search.md` says how to run it, what it holds of members-only pages, and the memory
      measured; the release notes list it.

## Built

2026-12-17, for 0.103.0. How it works is in [`docs/search.md`](../../search.md): "Typesense", "Synonyms"
and "Keeping it current: the queue".

- **The package** is `packages/typesense`; migrations 132 (`AddSearchQueueOutside`) and 133
  (`AddSearchSynonyms`).
- **Not as planned, step 2.** A page in no language of its own is stored in each of the site's
  languages, not the default one alone: Typesense reads a whole query by the rules of the first
  field asked for, so a search in another language missed word forms in those pages.
- **Found on the way.** Only the last word typed matches by its start. A synonym belongs to one
  language, so a group for all languages is sent once for each. Word forms are refused for some
  languages, which are then matched as written. Accents are ignored in English only, so the other
  languages have fields without them.
- **Memory:** this repository's docs, as 1,518 pages of 693 words on average, took 125 MB over the
  36 MB an empty server uses, and 56 MB more when kept in three languages. A search took about 5 ms.
- **The search pages** of the starter, Harbourstone and its two front ends, and the product site say
  search is unavailable.
- **Tested** on SQLite and Postgres, against the stand-in, and against Typesense 30.2
  (`bun run docker:test:typesense`).
