# Search

Two searches share one queue and one indexer: **backoffice search**, over drafts,
for editors, and **site search**, over published pages, for visitors. Both live
in the database: **FTS5 on SQLite, `tsvector` on Postgres**. Umbraco keeps
Examine (Lucene) indexes on disk instead. Stories
[`043`](stories/05_completed/043-search-over-content.md) and `140`.

Backoffice search finds a page, media item or member by the words in any of its
text properties, not only its name. Site search is
[below](#site-search-for-visitors). Either can be moved to a service of the
site's choosing ([Providers](#providers), story `273`).

## What is indexed

There are two indexes, named as Umbraco names them, because the Search indexes screen shows those names:

| Index | Covers |
| --- | --- |
| `InternalIndex` | pages (documents) and media |
| `MembersIndex` | members |

Each indexed item gets one `search_document` row per culture it has a name in.
An invariant item gets a single row with culture `''`. A row holds:

- **`name`:** the item's name in that culture. For a member, its e-mail and
  username are included too.
- **`body`:** the text of the item's **current (draft) values**: the invariant
  ones plus that culture's. Backoffice search is the editor's view, so drafts
  count; a published-only index belongs to site search.
- **`fields`:** the same text unfolded, by property alias, for Search
  indexes to show.

Text is extracted by `valueText` (`packages/data/src/search-text.ts`), which
reads the strings out of a value:

- Plain strings are kept as they are.
- Markup loses its tags and has its entities decoded.
- Editors' JSON (blocks, rich text, pickers) is walked for its strings. Keys
  that hold structure rather than words are skipped: keys, UDIs, aliases,
  layouts, crops.

Number and date columns contribute nothing.

Every property is searchable by default. A type's file opts one out:

```ts
internalNotes: { type: textarea, name: 'Internal notes', searchable: false },
```

This works on any kind of type. On an element type it also applies inside the
blocks that use it, including properties the type takes from a composition.
The flag is stored on `property_type.searchable` (migration 032). The
backoffice writes schema files back from the database, and a backoffice save
carries no such flag, so a save leaves the stored value alone. Only a schema
sync sets it.

Changing the flag re-indexes the type's items. Changing it on an element type
re-indexes every page, media item and member, because blocks of that type
could be anywhere.

Umbraco is the other way round. Its index stores every property, but
backoffice search only matches names, ids and keys (plus the file path for
media, and e-mail and username for members). Searching more fields there means
replacing `IUmbracoTreeSearcherFields` in code. Its Examine dashboard does
search every field.

Some other things are always left out:

- **Retired properties.** A property removed from its type keeps its values
  (`data-model.md`), but they stop being searchable.
- **Sensitive member data.** A search must not reveal a value to somebody who
  could not open it, and Search indexes shows every stored field.
- **Trashed items are kept, not left out.** They are filtered when searched,
  so `trashed=true` searches the recycle bin.

## Matching

`name` and `body` are stored **folded**: Unicode-decomposed, diacritics
stripped, lowercased, and split into words of letters and digits. A query goes
through the same `searchWords`. Both engines then only ever split on spaces, so
**the two dialects find the same things**.

Matching is language-neutral:

- **SQLite:** the `unicode61` tokenizer.
- **Postgres:** the `simple` configuration, with no stemming. "harb" finds
  "harbour" by prefix, but "ran" does not find "run".

Per-culture stemming was considered and set aside. It would have made the two
dialects disagree, and it suits English alone on SQLite.

A search box query matches an item when either:

- its name contains the text anywhere, as before the index; or
- **every** word of the query is in the index as a word prefix.

Name matches rank first, then index matches by relevance. A name match weighs
ten times a body match, through `bm25` weights on SQLite and `setweight` on
Postgres. The dialect-specific SQL is `fullTextMatches` / `fullTextQuery` on the
dialect seam (`packages/data/src/dialect.ts`), and `siteSearchMatches` for site
search: each match is a Kysely subquery taking the folded query as its one
parameter, so nothing else knows which engine it is talking to.

## Who sees a result

Results are filtered as the trees are, in `visibleSearch`
(`packages/api-management/src/handlers/start-node-trees.ts`):

- **Pages:** only those under one of the user's start nodes, and only where
  Browse (`Umb.Document.Read`) is granted.
- **Media:** only items under a media start node.

A user with root access and Browse everywhere is paged in the database. Anyone
else gets the best 1,000 matches, filtered and then paged. Past that window, an
editor refines the query.

## Finding content by its properties

Back-office search answers "pages with these words". Story 183 adds the other
question: "the news pages updated this month that have no summary". It is one
query over the drafts, not a walk through the tree.

`POST <backoffice>/crombolo/api/content-query`, behind the back-office
session and the Pages section:

```json
{ "entity": "document",
  "contentTypes": ["newsPage"],
  "updated": { "from": "2026-10-01" },
  "properties": [{ "alias": "summary", "op": "empty" }],
  "sort": { "by": "updateDate", "dir": "desc" },
  "take": 25 }
```

```json
{ "total": 3, "exact": true,
  "items": [{ "id": "…", "name": "Harbour lights",
    "path": [{ "id": "…", "name": "News" }],
    "contentType": { "id": "…", "alias": "newsPage" },
    "state": "changed", "createDate": "…", "updateDate": "…" }] }
```

| Field | |
| --- | --- |
| `contentTypes` | aliases or keys |
| `name` | `{ op: contains \| startsWith \| equals, value }`, ignoring case |
| `text` | words, through this index |
| `under`, `parent`, `maxDepth` | a page's key; depth counts from `under` or `parent` |
| `created`, `updated` | `{ from?, to? }`; updated is when the draft was last saved |
| `state` | `published`, `draft`, `changed` (published with unpublished changes), `trashed`; trashed only when asked for |
| `culture` | names, states and values in that language |
| `properties` | up to five of `{ alias, op, value? }`, with `op` one of `eq`, `ne`, `contains`, `gt`, `gte`, `lt`, `lte`, `exists`, `empty` |
| `sort` | `{ by: name \| createDate \| updateDate \| path \| sortOrder, dir }` |
| `skip`, `take` | `take` is 25 by default, and at most 100 |

- **What it compares:** the draft, as the editor sees it, and as this index
  holds it. A comparison reads the value in the column its storage type uses,
  so numbers and dates compare as numbers and dates, and text ignores case.
  `ne` includes pages with no value at all.
- **Structured values** (blocks, pickers, rich text, uploads, tags) take only
  `exists` and `empty`. `text` searches inside them.
- **Who sees what:**
  - start nodes narrow the query itself, and the recycle bin needs root
    access;
  - Browse is checked as back-office search checks it. For a user whose
    groups can withhold it somewhere, the first 1,000 matches are checked and
    paged, and `exact: false` says the window was cut;
  - every property may be filtered on by someone who may see the page: there is
    no field-level read since story 338, which showed it hid only the editor's
    field, never the value.
- **Refusals** are 400 with `code: bad-query` and every problem named: an
  unknown type, property or language, a comparison the property cannot make,
  a malformed field.
- **Cost:** LIKE patterns are escaped. Postgres stops the statement after 5
  seconds; on SQLite the 1,000-row window bounds it.
- **Media** is not searchable this way yet. `entity` leaves room for it.
- **Code:** `packages/data/src/content-query.ts` (the query) and
  `packages/server/src/content-query.ts` (the user's scope).

**From the command line:** `crombolo content find` takes the same filters as
flags. Values are tests of the form `--where "<alias> <op> [value]"`:

```sh
crombolo content find --type newsPage --updated-from 2026-10-01 --where "summary empty"
crombolo content find --under /Products --where "price gte 10" --sort updateDate --desc -o json
```

- **In a site's own folder** it answers as the person signed in, within their start folders and what they
  may read, as the back office's search does (story `863`); the Library within their Library start folder.
  With nobody signed in it sees everything.
- **With `--profile <name>`** naming a hosted site, it answers the same through the remote protocol's
  `content-query` capability (`remote-protocol.md`), and `--under`/`--parent`
  take a page's uuid.
- **With `--workspace <name>`**, or `CROMBOLO_WORKSPACE`, it finds pages as that workspace has them ([`workspaces.md`](workspaces.md),
  "Which workspace a command works in").
- **`--under` and `--parent`** a page or Library folder you may not open are *not found*, in both.

## Keeping it current: the queue

The index is updated **in the background, not in the save**. A write leaves a
row in `search_index_queue`, inside its own transaction, so the queue row
commits with the change or not at all. The writes that queue an item are:

- **Every content event:** create (copies included), save, publish and
  rollback each append a `content_version` row. `DocumentRepository` queues the item
  there, which covers every content kind and every caller: the API, content
  transfer, the importer, scheduled publishing and forms.
- **A value migration** (`appendUnderState`), which writes values without an
  event.
- **A member's e-mail or username** changing.
- **A content type** whose live properties change (alias, variation, data type,
  or retirement). All of its items are queued, plus those of every type
  composing it.

- **Unpublish**, and **trash** with the whole branch: what site search holds
  is published values, and these take them away.

**Move** needs no queueing: it changes what a search filters on, not what the
index holds. **Delete** cascades: index rows and queue rows reference `node`
with `ON DELETE CASCADE`. On SQLite, a trigger keeps the FTS table in step.

The indexer (`SearchIndex.indexQueued`) takes queued items oldest first. Each
item gets its own transaction:

1. It locks the item's queue row with `FOR UPDATE SKIP LOCKED` on Postgres.
   A second indexer passes over a row that is already locked.
2. It rewrites the item's rows, backoffice and site search both.
3. It deletes the queue row, but **only at the generation it read**. If a
   write queues the item again meanwhile, it bumps `generation`, so the row
   survives and the item is indexed once more.

It runs as a background job (`packages/server/src/jobs.ts`):

- on a 5-second timer, on every node that runs jobs (any role but `web`);
- 250 ms after any backoffice change on this node, so an editor's own save is
  searchable almost at once.

**Across a cluster**, the queue and the index are both in the shared database.
Whichever node indexes an item, every node searches the same rows.

Migration 031 queues every existing page, media item and member, which is the
backfill. A fresh install has nothing to backfill: its seed content is queued
as it is written.

## The Search indexes screen

Settings → Search → Search indexes is Umbraco 19's screen (story `277`). It lists the two back-office
indexes and site search, whichever provider answers each:

- **`GET search/indexes`, `GET search/indexes/{alias}`:** an index's documents and its health:
  Healthy, Rebuilding while anything it covers is queued, Empty, or Unknown when its provider does not answer.
- **`PUT search/rebuild?indexAlias=`:** queues every item the index covers, or reloads site search. The
  index keeps answering from what it holds meanwhile.
- **`POST search/search`:** searches one index, in a language where it has them. A result is a name and an
  icon. A service that does not answer is a `503`.
- **`GET /umbraco/examine/api/v1/{alias}/document/{key}`,** outside the contract: what is stored for one
  result, language by language, behind **Show fields**.

An unknown index answers `404`. All of it needs Settings. `crombolo index` does the same from the command line.

**Who sees what** (story `994`). Settings opens the screen, and each person sees there only what they could open anyway: a
member with *Members*, a page or media item with its area, inside their start folder and with *Read*. The rest is not found, not
counted and has no stored fields. `crombolo index list` of another site counts the same way. An index's health is that of the whole index, and filling
it again needs Settings alone. Site search itself, and what visitors find, is not changed by this. For somebody who may not open everything, a search
of a service outside the database looks at its first 10,000 matches.

## SQLite and concurrent transactions

The background indexer was the first long-running job that writes while
requests are being served. That exposed a gap in the SQLite connection: one
connection runs one transaction at a time, but async chains interleave. A job's
`BEGIN` between a request's `BEGIN` and `COMMIT` either failed outright or
added its statements to the request's transaction.

`SqliteDb.transaction` now queues top-level transactions behind each other. A
chain that is already inside one joins it (`packages/data/src/database.ts`).
Postgres gives each transaction its own pooled connection and needed nothing.

## Site search for visitors

`search()` in a component and `GET …/delivery/api/v2/search` answer visitors from
`site_search_document` (migration 039, `packages/data/src/site-search.ts`).

**What is indexed.** One row per published page and culture, `''` when
invariant, from the values that culture shows visitors. Drafts never count.
A page is left out when it is unpublished or trashed, when its content type has
no component (it has no address), or when the type says `site-search = false`.
A property is left out when it says `site-search = false` or
`searchable = false`; inside blocks, the element type's properties decide.

**How it ranks.** Each row holds the page name and three columns of text,
`high`, `normal` and `low`, by each property's `site-search` level, all folded
as backoffice search folds. Every word of the query must be in a page as a word
prefix. The name counts 10, then 5, 2 and 1: `bm25` column weights on SQLite,
the four `tsvector` weights (A to D) on Postgres. The two dialects rank the
same.

**Who sees a result.** Access is checked when someone searches, not stored in
the index. `branchAccess` (`@crombolo/core`) splits the protected nodes into
those the person searching may open and may not, and the query leaves out every
page whose nearest protected node is denied. An allowed branch inside a denied
one stays open. Because this happens in the query, `total` counts only what the
person may see. A change to the rules, or a page moved into or out of a protected
branch, applies on the next search. Page rendering and the Delivery API use the
same check, `memberMayOpen`.

**Excerpts.** The index keeps each page's text as written beside the folded
text. An excerpt (`excerpt` in `@crombolo/render`) is about 200 characters
around the first matching word, from the highest-weighted text that has one.
Each word that starts with a query word is marked. Components get segments;
the Delivery API gets escaped HTML with `<mark>`.

**Results are checked against the published cache.** A hit whose page is no
longer published in that culture is dropped, and the cache supplies the page
and its URL.

**Filters** (story `588`). A search narrows by page type, by the tags of a named property
and by when a page was last published, alone or together. `total` counts what is left.

- **Tags** are kept by property: `topics` and `audience` are two filters. A page matches
  when it has any of the tags given for each property named. Tags compare whole, ignoring
  case. Only Tags properties of the page's own type count, not those inside blocks, and one
  left out of site search is no filter: nothing matches it.
- **The date** is when the page was last published, in the language searched. A `to` that
  is a day alone takes in the whole day, in UTC.
- The built-in search keeps both beside the text: `site_search_document.published_at` and
  the `site_search_tag` table (migration 125). Ranking does not read them, so a search with
  no filter answers as it did.
- **Counts** of matches by type, tag or date need a provider that gives them, as
  [Typesense](#typesense) does. The built-in search refuses them, and says so. A count by date is
  written `published:<from>..<to>`, either end left out for no limit, and is answered under
  `counts.published`.

Filters are taken by `search()` in a template ([`writing-components.md`](writing-components.md)),
the Delivery API and its client ([`delivery-api.md`](delivery-api.md)), and
`crombolo search`, which answers what a visitor who is not signed in would find.

**Leaving content out.** A page type's Settings, and a property's settings, have a
**Site search** switch in the type editor. `crombolo types update <type> --no-site-search` and
`crombolo types property update <type> <property> --site-search off` do the same, as does
`siteSearch: false` in a type file. Its pages are indexed again without a restart.

**Reloading it** (story `629`). Settings → Search → Site search says whether site search is ready,
reloading or not responding, and how many pages visitors can find. **Reload** indexes every page
again and shows the pages done of all; visitors go on finding the old entries until each page is
done. `crombolo index rebuild` counts as a reload, and `crombolo index list` gives the same state.

- When it began and how many pages it has are in `key_value` (`Crombolo.SiteSearchReload`), so every
  node and every person sees the same one, and it outlives a restart. A page edited meanwhile counts
  as done: it is queued again later than the reload.
- Not responding comes from the provider's `health` and `stats`. A reload waits meanwhile and goes
  on when it answers.
- One reload runs at a time; each is in the audit log.

**Clearing it.** `crombolo index clear` empties site search first, so visitors find nothing until
each page is indexed again.

**When it cannot be answered.** A provider outside the database can be down, or take longer than
five seconds. Then `search()` answers no results and `unavailable: true`, the Delivery API 503 with
`Retry-After`, and `crombolo search` exits as `unavailable`; the page still loads. It is logged once
as it stops answering and once as it answers again, and such a search is not counted in Insights.

The built-in search has no typo tolerance, word forms, synonyms or counts: [Typesense](#typesense)
has. Searching media files or members is not built.

## Typesense

`@crombolo/typesense` (story `596`) answers site search from a [Typesense](https://typesense.org)
server the site runs: a mistyped word, other forms of a word, synonyms, and counts by type, tag and
date. Back-office search stays in the database.

```ts
import { defineConfig } from '@crombolo/crombolo'
import { typesenseSiteSearch } from '@crombolo/typesense'

export default defineConfig({
  search: {
    site: () =>
      typesenseSiteSearch({
        url: process.env.TYPESENSE_URL,
        key: process.env.TYPESENSE_KEY,
      }),
  },
})
```

Nothing else is set up. A site that names it for the first time, or whose server has lost its index,
queues every published page by itself. Until it is full, search is unavailable and Settings → Search
says **Setting up**, with the pages done. `collection` (`crombolo` when not given) keeps sites
apart that share a server.

**Running it:**

- It needs Typesense 30 or later; an older one is reported as not responding, with the reason in the
  status checks.
- Keep it on a private network that only the site reaches, and its key in the environment. A browser
  never holds the key. With no key, Settings marks the Search card, "Search needs an API key", as
  `crombolo status` says too (story 602).
- **It holds the text of members-only pages.** Who may see one is checked in each search, not by
  leaving it out. A server someone else hosts holds that text too.
- **Memory.** It keeps its index in memory. 1,518 pages of real English prose, about 700 words each,
  took 125 MB over the 36 MB it starts with, and a search about 5 ms. Allow 100 MB for each 1,000
  pages, and again for each further language a page is in.
- What it holds can always be made again from the site, so it needs no backup.

**What is found:**

- **Every word must match**, as with the built-in search: whole, as a form of the word, or through a
  typo. **Only the last word typed also matches by its start**, for a search that runs as someone
  types. The built-in search matches every word by its start.
- **Typos** are allowed in longer words: one in a word of four letters, two in one of seven. A word of
  three is matched as it is typed.
- **Word forms** follow the language searched, where Typesense has them. Languages without, such as
  Japanese, match words as they are.
- **A page in no language of its own** is kept in each of the site's languages, as a query is read
  by one language's rules. Adding or removing a language indexes the pages again.
- **Accents** typed or left out find the same, in every language.
- **Members and protected branches** go into the query as a filter, so `total` and the counts hold
  only what the person may open. Typesense refuses a filter of too many conditions
  (`filter-by-max-ops`, which can be raised as it starts): a site with a very large number of separately
  protected branches may need that.

**Reloading** fills a second index beside the one in use and swaps them once it is full, so visitors
find every page throughout.

**While it is down** the site goes on serving and back-office search goes on being updated. What
changes meanwhile is kept in the queue (`search_index_queue.outside_failed_at`, migration 132)
and sent when it answers again.

## Synonyms

Words and phrases that mean the same, so a search for one finds pages with the others. They need a
provider that takes them, such as [Typesense](#typesense); with one that does not, nothing about
them is shown.

- **Where:** Settings → Search → Synonyms, **Add synonym** beside a phrase in Insights → Site searches,
  and `crombolo synonyms list`, `add`, `update`, `remove` and `check`.
- **A group** is 2 to 50 words or phrases, in one language or in all. **A word is in one group** in
  the whole site, ignoring case and accents: adding it to another is refused, saying which has it.
- **List the forms that matter.** A synonym is matched as it is written. With `lodging` beside
  `accommodation`, a search for `lodgings`, or for a mistyped `lodgin`, does not find it.
- **They are content.** They are kept in `search_synonym` (migration 133) and travel as
  `settings/synonyms.jsonl`, so a workspace holds its own until it is published, a change carries them,
  and a site whose content is locked refuses them ([`changes.md`](changes.md#settings-in-a-change-story-544)).
  Two sides putting one word in different groups is a conflict.
- **In a workspace** a group is for a language the workspace has, one it adds included, and not one it removes (story
  `910`). Deleting a language leaves its synonyms, which come back into use with it. A publish that would leave some for a
  language Main won't have names them, and goes ahead once that is accepted (`synonyms-without-language:<iso>`); change or
  remove them in the workspace and nothing is asked.
- **When they apply.** Main's are sent to the provider within seconds of a change, by the node that
  runs the jobs; all of them again as it starts and every hour. Changes made while the service is
  down are sent when it is back. `crombolo synonyms check` says what the service holds that differs, and
  exits 20 when something does.

## What visitors search for

The Insights section lists what visitors searched the site for (story `603`): each phrase, how
often, and how many pages it last found, for a period and a language. **Found nothing** shows
those that last found none, and marks the ones that only ever did with a filter on.
`crombolo site-searches list` is the same list. The section needs its own permission, `insights`.

**What is kept** is a count for each phrase, language and day, in UTC, in `site_search_phrase`
(migration 129). Nothing says who searched: no address, member, cookie or browser.

- A phrase is cut at 100 characters. Case, accents and spacing are ignored to group it, and it is
  shown as it was last typed.
- A search holding what looks like an e-mail address, or seven digits or more however they are
  spaced, is never kept or counted. Everything else is, even searched for once, **so a name
  somebody typed can show**.
- The words of at most 5,000 phrases a day are kept. Searches past that are counted as a total,
  which the list gives.

**What is counted.** A search made by a template's `search()` as a visitor's page renders, or by the
Delivery API, whichever provider answers. Not counted: previews, a workspace's site,
`crombolo search`, error pages, a search that is refused, and later pages of results (a `skip`
above zero).

- **As you type.** A phrase waits three seconds, and gives way to a longer one that starts with it
  in the same language. Nothing ties the two to one person, so two visitors' searches are now and
  then taken for one.
- **Pages from a cache.** A results page a CDN or a browser keeps, or a Delivery API answer of 304,
  runs no search and is not counted.
- **Several servers** add to one count. Each gathers in memory and writes every 10 seconds and as
  it stops, so no search waits for it. A server that crashes loses up to 10 seconds.

**Turning it off, and how long it is kept.** It is on, and kept for 12 months. Settings → Search →
Site search changes both and clears the counts, which is in the audit log; so do
`crombolo site-searches settings` and `site-searches clear`. In the configuration they are
`siteSearch: { countSearches, keepSearchesMonths }`, or `CROMBOLO_COUNT_SEARCHES` and
`CROMBOLO_KEEP_SEARCHES_MONTHS`; what is saved in Settings wins. `0` months keeps every day. Days
past their time are removed hourly. Turned off, Insights is not shown, and what was counted stays
until it is cleared or its time is up.

## Providers

Each search goes through a provider (story `273`): `BackofficeSearchProvider` for
backoffice search and `SiteSearchProvider` for site search, both in
`@crombolo/core` and re-exported by `@crombolo/crombolo`. The database ones
described above are the defaults (`databaseBackofficeSearch`,
`databaseSiteSearch` in `@crombolo/data`). A site replaces either, or both, in
`crombolo.config.ts`, with a factory given the database:

```ts
import { defineConfig } from '@crombolo/crombolo'
import { meiliSiteSearch } from './search/meili.ts' // the site's own

export default defineConfig({
  search: {
    site: () => meiliSiteSearch({ url: process.env.MEILI_URL, key: process.env.MEILI_KEY }),
  },
})
```

**What Crombolo decides, whatever the provider:**

- **What is indexed, and as what text.** The indexer works out each item's
  documents exactly as above, with `searchable`, the `site-search` levels and
  the blocks rules, and hands them over: `write(item, entries)`. The item
  carries its key, kind, content type alias, path of node ids, and trashed flag.
- **When.** The queue stays the outbox. A provider outside the database is
  written before the claim's transaction, so a slow service holds no write
  lock. If it fails, the database's own index is written all the same and the queue
  row stays for that provider alone, behind the items it has not missed. Nothing more is
  asked of it until the next run (story `596`).
- **What a delete takes away.** Deleting a page, media item or member for
  good writes a `search_removal` row (migration 063) in the delete's own
  transaction. The indexer gives each to the providers outside the database,
  `remove(item)`, until each succeeds. The database's own rows go by cascade.
- **Moves.** With a provider outside the database, a move queues the moved
  branch, so the provider is given the new paths it filters on. With only the
  database, a move still queues nothing.
- **Who sees a result.** Site search's `query` is given the person's denied and
  allowed branches (`access`). A provider leaves out a page when the nearest of
  them on its path is denied: `openTo(path, access)` says so. Every hit is
  still read back from the published cache, and the dashboard drops hits for
  items that no longer exist.

**What a provider decides:** how it stores and ranks what it is given. The
contract is that every word of a query matches as a word prefix, folded as
`searchWords` folds, with the name above high, normal and low text.

**The queries that join.** Tree search, member search and "find content by its
properties" filter in SQL. The database provider gives them its full-text
match to join (`sqlMatches`), so nothing changes there. Any other provider is
asked for `matches(query, { kinds, limit })`, ids and scores best first. The
query then filters with them as a table of values, at most `search.matchLimit`
(default 1,000). Past the limit a total may be capped; the first time that
happens a process logs it.

**The rest of the interface:**

- `query`, for the Search indexes screen;
- `stored(index, key)`, optional: what it holds for one item, for **Show fields**. Without it
  a result has no fields to show;
- `stats`, for its numbers (`pending` still comes from the queue);
- `clear`, optional, called before a rebuild;
- `health`, shown on the status check;
- `filters` and `counts`, on a site search provider: which of `tags` and `published` it
  knows, and whether it answers counts. A search using what a provider does not declare is
  refused before it is called, never answered unfiltered, so a provider written before these
  existed keeps working;
- `countsPublished`, for one that counts by date too;
- `writeAll`, for many pages at once; `prepared`, `refill` and `filled`, for one that has to be
  filled before it can answer, and fills a new index beside the old;
- `synonyms` and `synonymsDiffer`, for one that takes [synonyms](#synonyms);
- `access.inside` on a query: the allowed nodes inside each denied one, for a provider that filters in
  a query language and knows only ids;
- `SiteSearchUnavailable`, thrown by a provider that cannot answer. Any error, or no answer in time,
  is taken the same way;
- `matched` on a site search hit, optional: the words of the page that matched, for the
  excerpt to mark where they are not the query's own.

**Status:** the **Search** group of the status checks names each provider and
says whether it answers. Troubleshooting lists them as "Back-office search" and
"Site search".

**Conformance.** `searchProviderConformance({ backoffice, site, item })` runs
the checks every provider is held to and answers a report:

- writing, replacing and removing;
- prefix matching, kinds and the limit;
- the dashboard's fields and paging;
- culture, content types and access;
- ranking, and totals;
- tags, publish dates and counts, for a provider that declares them.

`item` makes the items it writes, real ones where a provider reads its own
store. `tests/search-providers.test.ts` runs it against both database providers
and an in-memory one (`tests/support/memory-search.ts`).
