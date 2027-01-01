# Data model

Umbraco's relational model, semantics preserved exactly, names in snake_case.
Verified against `Umbraco.Infrastructure/Persistence/Dtos/*.cs` (81 DTOs — NPoco
attributes make the DTOs *the* schema) and
`Migrations/Install/DatabaseSchemaCreator.cs`.

## Naming

Umbraco's prefixes are historical accident (`umbraco*` vs `cms*`) and carry no
meaning, so they are dropped. Singular, snake_case.

| Umbraco | Crombolo |
| --- | --- |
| `umbracoNode` | `node` |
| `umbracoContent` | `content` |
| `umbracoContentVersion` | `content_version` |
| `umbracoDocument` / `umbracoDocumentVersion` | `document` / `document_version` |
| `umbracoPropertyData` | `property_value` |
| `umbracoContentVersionCultureVariation` | `content_version_culture_variation` |
| `umbracoDocumentCultureVariation` | `document_culture_variation` |
| `cmsContentType` | `content_type` |
| `cmsPropertyType` / `cmsPropertyTypeGroup` | `property_type` / `property_type_group` |
| `cmsContentType2ContentType` | `content_type_composition` |
| `cmsContentTypeAllowedContentType` | `content_type_allowed_child` |
| `cmsDocumentType` | — (`content_type_template` dropped in migration 118, story 509) |
| `umbracoDataType` | `data_type` |
| `cmsTemplate` | `template` |
| `umbracoUser` | **`user_account`** — `user` is reserved in Postgres |
| `umbracoUserGroup`, `umbracoUser2UserGroup` | `user_group`, `user_group_member` |
| `umbracoUserGroup2Permission` | `user_group_permission` |
| `umbracoUserGroup2GranularPermission` | `user_group_granular_permission` |
| `umbracoUserGroup2App` / `2Language` | `user_group_section` / `user_group_language` |
| `umbracoUserStartNode` | none: dropped in story 339, a user works where their groups do |
| `cmsMember`, `cmsMemberType`, `cmsMember2MemberGroup` | `member`, `member_property_type`, `member_group_member` |
| `umbracoExternalMember` | `external_member` |
| `umbracoExternalLogin`, `umbracoExternalLoginToken` | `external_login`, `external_login_token` |
| `umbracoLanguage`, `umbracoDomain` | `language`, `domain` |
| `umbracoKeyValue`, `umbracoLock` | `key_value`, `lock` |
| `umbracoAccess`, `umbracoAccessRule` | `public_access`, `public_access_rule` |
| `umbracoRedirectUrl` | `redirect_url` |
| `cmsContentNu` | `content_cache` *(deferred)* |
| `umbracoDocumentUrl`, `umbracoDocumentUrlAlias` | `document_url`, `document_url_alias` *(deferred)* |

## Schema tables are a cache

`content_type`, `property_type`, `property_type_group`, `data_type`, `language`
and their join tables are populated from the site's definition files at boot
(`schema-as-code.md`). Their shape is Umbraco's plus two additive columns:
`since_version` (the deployment that created the row, for pending-element
gating) and `retired_at` (a property removed from its file is retired, never
deleted, so its values survive and return if it is reintroduced). The API no
longer writes these tables directly. `key` in a schema file is `node.unique_id` (unique in
Main and within each workspace since migration 101, story 436), which is why
tooling pins it before content can reference it.

## Values are append-only, and versions are events

This is the one place the model departs from Umbraco's tables, and it was
decided after story `005` was built on the Umbraco shape; story `011` replaces the value
layer. The outer contract — trees, publish, the version list, rollback,
`prevent-cleanup` — is unchanged and the backoffice cannot tell.

**A value never changes in place. Every change appends a version, tagged with
the schema state current at the time.** Rollback appends versions carrying the
old values — the same git-revert semantics Umbraco already has for whole
documents, taken down to the property.

```
content_version                      the EVENT: save | publish | rollback | migrate
  id, node_id, kind, version_date, user_id, prevent_cleanup, text

property_value                       APPEND-ONLY; one row per changed value
  id, node_id, property_type_id, language_id, segment,
  event_id        -> content_version(id)
  schema_state_id -> schema_state(id)      the deployment that wrote it
  is_current                               maintained on insert; the hot-path read
  int_value, decimal_value, date_value, varchar_value, text_value, sortable_value

schema_state                         a HISTORY, one row per sync or upgrade
  id, version, revision, hash, status ('prepared' | 'current'), synced_at, synced_by
```

Reads are "latest per key", where the key is `(property, culture, segment)`:

| Need | Query |
| --- | --- |
| current draft | `is_current` — no as-of query on the hot path |
| published | latest per key with `event_id <=` the published event |
| a document version | latest per key with `event_id <=` that event |
| **as of a schema state** | latest per key with `schema_state_id <=` it — what an older node reads |

What follows from it:

- **Publish stops copying.** Umbraco freezes the draft and forks a copy of every
  property. Here publish is an event row and the `document_version.published`
  pointer. `edited` is "any value with `event_id >` the published event", so
  the diff query that recomputed it is gone.
- **Rollback appends.** For each value in the target version, a new version with
  that value, under a `rollback` event. History is never rewritten. A rollback can
  be of one language or chosen properties (story 592); a shared block list whose
  blocks vary takes back one language's values and blocks alone
  (`block-languages.ts`).
- **What a version covered** (story 592): `content_version_language` holds the
  languages a publish or rollback covered, which write no values to say so.
  Cleanup keeps every version once live in any language, approved or named by a
  change, and leaves a `content_version_record` with its
  `content_version_record_change` rows for each save it removes.
- **Comments on a page** (story 583): `page_comment_thread`, with its page, workspace,
  property and language, or the item of a workspace whose rejection it is about (story 849), `page_comment`, `page_comment_told` and `page_comment_email`
  ([`comments.md`](comments.md)).
- **What visitors search for** (story 603): `site_search_phrase`, a count for each phrase,
  language and day ([`search.md`](search.md#what-visitors-search-for)).
- **Synonyms in site search** (story 596): `search_synonym`, a row for each group, its words as JSON
  ([`search.md`](search.md#synonyms)).
- **Translation** (story 585): `translation_source` holds, for an item and a language, the hash
  of each text's source when it was translated. `translation_job` and `translation_job_item` hold
  what was sent and what came back ([`translation.md`](translation.md)).
- **What a page served before a change** (story 594): `change_published_before` holds a
  row per language for each `content_transfer_change`, its event null where the
  language was not live. Cleanup keeps those versions.
- **A value migration appends a converted twin of each value under the *same*
  event, tagged with the new schema state.** This is the detail that makes
  as-of reads work: the published read is "latest per key with `event_id <=`
  the publish event", and a twin with the same `event_id` and a higher `id`
  wins that query for a node at the new state — while the `schema_state_id <=`
  filter hands an older node the original. A migration therefore versions
  *values*, not documents: no document event is written, `is_current` moves to
  the twin for current rows, and history converts everywhere it exists
  (`convertHistory`, story 599), one no converter takes staying as it was. A change of editor
  made by a sync or a save, with no upgrade between, converts the rows where they are (story `975`). That is
  what makes rolling back a deployment safe without restoring a backup.
- **Retirement needs nothing.** A retired property's versions sit untouched;
  revival reads the latest.
- **Writes are inserts**, apart from the `is_current` flip on one row, which
  makes concurrent editing friendlier than in-place updates.
- **Cleanup** prunes non-current versions by the same keep-all-newer-than and
  keep-latest-per-day policy, and never prunes a version that a publish event
  pinned with `prevent_cleanup` still needs — the snapshot that event resolves
  to. That predicate is the one part more involved than Umbraco's.

Storage grows with *changes*, not snapshots — usually less than Umbraco's
per-publish full copy, but a busy editor makes rows, and the cleanup policy is
what keeps it bounded.

**Workspaces** (story `375`) put their events and values in these same tables,
carrying `workspace_id`, null for Main. A workspace's rows are never current,
and every read of history above is filtered to Main's, so a query that forgets
the filter would show a workspace's work to everyone. [workspaces](workspaces.md)
has the rest.

### A version's names (story 917)

`content_version_culture_variation` holds an item's name in each language at each version, and `content_version.text` the default
language's, or the only one. `DocumentRepository.atVersion` answers with these, never with today's:

- **A language the version does not name** had the newest name from before it: in Main; for a workspace's own version, in the
  workspace, or in Main as the workspace began. With none it had no name then, and is left out.
- **A version naming no language,** from before its type varied, says its one name in the default language.
- **Media** names every language it is in at each version (story `581`), so nothing is looked for before it.
- **Rolling back** to a version restores the names it says, in Main and in a workspace (stories `899`, `921`). One naming no language
  leaves each language's name as it is, and the checks before media is restored read those (`restoring`, `media-operations.ts`).

## When a type changes

Story 599. A type can change under the values its items hold. `language-carry.ts` has the one
rule for reading values written while a property varied by language otherwise, and the restore,
the comparison, the live page, site search and a workspace's copy of a type all use it:

- **Main then, by language now:** each language has the shared text.
- **By language then, shared now:** the default language's value. A page or a draft falls back to
  the first language with one, so it never goes blank; a restore or a comparison doesn't.

**Changing the setting writes the values again**, in the transaction that saves the type
(`repositories/language-setting.ts`): the draft's and what is live, under the events that wrote
them. So nothing is published, unpublished or marked as edited by it, and the history lists no
change. What was there before stays, no longer current: changing the setting back, with the value
not edited since, gives each language its own text again.

- A live row for a language published before the shared text was is filed under that
  language's own publish, which is what it is read as of. An old version leaves such copies out
  (`writtenRows`).
- A draft that would go live with another language's later publish is filed under a version of its
  own, of kind `migrate`, and the page is marked as edited.
- `holdingItems` takes the content tree's lock for it, before the transaction as a page write
  does, and only where a setting changes. A sync to a prepared state leaves the setting until the
  cut-over, so older nodes go on reading and writing as they did.
- A workspace's copy of a page is read as of the version it began from, so it sees both what was
  there before and what the change wrote. A save there writes nothing over what was there before
  (story 929). Releases up to 0.115.0 wrote an empty value over it, which then read as the newest
  value of every language: `#workspaceView` passes over such a one.

**A type that starts varying by language gives each of its pages the default language first**
(story 628, `carryTypeLanguage` in the same file), so there is a language for the values to go to.
The page's name is that language's, and it is live in it where the page was live. A type that varied
before keeps each language's name; what was renamed, published or unpublished while it was shared is
the default language's. A page changed in a workspace is given the same there. Where the type varies
in a workspace alone, the workspace's row for the default language is made as the page is first
changed there (`#startedVarying`). Migration 130 gives a language to pages left with none before
0.103.0, and gives a page that lost its default language to another its name back as a draft.

Saving a type whose property changes, with 10,000 pages published in three languages
(`tests/load/language-setting.bench.ts`, 2026-12-15): starting to vary took 0.2 s on SQLite and
1.7 s on Postgres, and becoming shared 0.1 s and 1.0 s. The type itself starting to vary, its title
with it, took 0.2 s and 1.6 s (2026-12-17).

**Restoring a version** brings back its values as the type is now, and `rollbackPlan` says what
else it does before it is done:

| The property | What a restore does | Said as |
| --- | --- | --- |
| added to the type since | left as it is | `kept` |
| there, and empty in the version | emptied | `emptied` |
| shared then, by language now | the text goes to every language restored | `replaced`, where one had its own |
| by language then, shared now | the default language's value; with none, the value now stays. Restoring one language leaves it alone | `notRestored`, `shared-now` |
| its value is in a column its editor no longer reads | the value now stays | `notRestored`, `stored-differently` |
| removed since | not written; the comparison shows it, marked | |
| blocks the types now refuse | restored as they were | `refused` |

`property_type.after_version_id` (migration 127) is the latest version there was when a property
was made, which tells one added since from one that was there and empty. It is null for a property
from before the column. For those, and for one a type takes from a composition, a property counts as
having been there if any item of the type held a value for it by then.

Reverting a change (`crombolo revert`) asks for the page exactly as it was, so it empties what
was added since.

## Out of the recycle bin

Story 919. A page or Library item taken out of the recycle bin is a draft in every language, and so is everything below it. Publishing
one language publishes that one alone.

- `document.published` is the item's own flag, and `document_culture_variation.published` each language's. Moving an item to the bin
  clears both, as unpublishing does, and so does taking it out (`languagesDown`): an older server beside this one leaves the languages'.
- What was live is kept by the change that deleted it (`servedBefore`), read before the move, so reverting it publishes the same languages.
- Migration 178 (`RestoredAsDrafts`) clears the languages of each page and Library item that is not live itself, and those a workspace took from
  one. It changes nothing that is live. A page restored earlier and published since is live, and is left alone.
- Media is published in no language, and comes back as it was.
- **A Library folder** goes in and comes out with all below it (story 930). What was put in the bin by itself before the folder
  stays there. It has no `document` row, so `node.original_parent_id` and `node.trashed_date` say where it was and since when. One binned before
  0.116.0 has neither, and goes to the top level unless a place is given.
- `node.trashed` is set on every node of a binned branch. Earlier releases moved a folder out and left the marks, so it was in no list: migration 179
  (`AddFoldersInBin`) adds the two columns and clears the marks of Library items and folders that aren't under the bin.
- In a workspace the Library's folders and its bin are Main's, so a folder is taken out in Main only.

### Emptying the media bin

Story 961. Media over 5,000 items is emptied by a background job, up to 5,000 in a transaction. Each part asks again whether what it deletes is still in the bin, under the lock a restore takes, so what
was restored meanwhile stays, with its files and what is below it. So do the emptying of a smaller bin, `crombolo recycle-bin empty` and deleting one item. A folder of more than 5,000 restored between
two of its parts comes back with what was not deleted yet.

What a workspace made in a folder it took out of the bin is not Main's to delete (story `1132`). It goes to the workspace's top level, having lost its place, as [workspaces](workspaces.md) says of pages.

The files are dealt with once their items' deletion has committed: kept for a time where a revert may bring them back ([changes](changes.md#the-files-of-deleted-media-story-943), story 943), or deleted (`Crombolo.MediaFilesToDeleteNow:<id>`). They are noted in that transaction (`Crombolo.MediaFilesToDelete:<id>` in `key_value`, `files-to-delete.ts`), so those a stopped server left are dealt with when
its job goes on, at the next deletion from the bin, or within the hour.

## What a type is composed of, in order

Story 936. `content_type_composition.sort_order` is the order a type's compositions were saved in, which is the order its file names them and a form asks their
fields. Rows with the same number are read by the composition's id. Migration 180 (`AddCompositionOrder`) adds the column. SQLite had kept the order in its rows, so
the migration keeps it; Postgres had not, so there each row starts at 0 until the type is saved or its files are synced, a start with nothing else to
apply included. A server from before the upgrade, running beside a new one, also leaves 0, put right the same way.

## A media item's history

Story 846. Media keeps its versions as a page does, each with its file, and an earlier one can be
restored or deleted for good.

- **A file is kept while anything in Main names it**: any version of any item, in any language, or an
  open workspace's current value (`filesNotNeeded`). It goes, after the commit, when the last version
  with it is deleted or cleaned up, or its item is deleted for good. `media_file` lists the files an
  item answers for beside the one in `content.file_url`.
- **Restoring** writes a new version with the old one's file, crops, focal point, size, name and words,
  for one language or all. Restoring all takes away a language added since, unless it is one every item
  must have. A file no longer held is left out, and the item keeps the one it has (`file-gone`). Nothing
  in the recycle bin is restored this way.
- **A file replaced before 0.114.0** was deleted then. Its version is still listed, marked, and its words
  can be restored. The upgrade writes nothing.
- **An earlier file is no visitor's.** Its address answers 404 except to someone signed in to the back
  office who may open the item, `private, no-store`, whatever the item's own access: a member who may
  read the item reads its current file alone. In a bucket or behind a CDN with a public address, that
  address still answers whoever has it, as for [protected media](rendering.md#protected-media).
- **One version is deleted** in Main by someone who may delete the item. The current version stays, as
  does one an open workspace started from. The values later versions still read from it move to the next.
- **Clean-up** covers media when it is on, by the same days as pages. A version a recorded change needs
  to be reverted stays, as a page's does. The files left with nothing naming them then go, 200 at a time.
- **A workspace keeps its current file alone**: one replaced inside it goes at once, and its own earlier
  version shows no file. Selections, site exports and staging carry current files alone.

## Media by language

Story 581. A media type varies by language only where its file says `variesByCulture: true`, and
within it only the properties that say so too; every other has one value for all of them.

- **Names** are in `document_culture_variation`, a page's table. An item is available in a language
  when it has a name in it; media has no publishing.
- **Values,** the file among them, are `property_value` rows by `language_id`. Each language's file
  is an upload of its own, with its own address, facts, crops and focal point.
- **`content.file_url`** is one file, the default language's. **`media_file`** (migration 172) lists
  every file an item answers for, so any of their addresses finds the item and its protection.
- **`content_type.leave_out_where_missing`** says what a language an item is missing from shows:
  the default language's name, file, words and crops together (false, the default), or nothing.
- **A save** writes the languages it names and leaves the rest. A blank name takes a language away
  with its values and file. A new item needs every mandatory language.
- **A replaced file stays** with the versions that had it ("A media item's history", below).
- **A type starting to vary** gives its items the default language; one that stops shows the
  default's and keeps the others for its return. Deleting a language takes those with it.
- **A language in use is not deleted** (story `838`): `409`, or a refusal from `crombolo languages remove`, saying how many
  pages, Library items, media items, dictionary words and host names use it, and which user groups. Earlier
  versions, the recycle bin and open workspaces count. In a workspace it is taken out of the workspace's languages, and
  publishing asks for the loss to be accepted, then deletes it from Main (story `888`).
- **Segments** are refused on a media type, and a member type may vary by neither.

`packages/core/src/media-languages.ts` answers an item as one language has it, for everything that
shows media, and `media-save.ts` decides what a save writes.

## Deleting a language

Story `839`. A language in use is deleted with all it holds, for good, once an administrator has been shown what goes. The
Languages screen and `crombolo languages remove` ask; the Management API's own `DELETE language/{iso}` asks nobody, so it
refuses one in use, whoever calls it (story `838`). One nothing uses is deleted as before.

`languageHoldings` (`language-use.ts`) counts it: Main, earlier versions, the recycle bin and open workspaces, and what is
kept in it for a type or a property that no longer varies. With the counts comes `seen`, which stands for all of them and for
the newest value and name. The delete takes the counts again under its locks, and does nothing where `seen` differs: it
answers with the new ones. A file is counted, and deleted, only where no value of another language, version or workspace
names it.

`dropLanguage` (`language-removal.ts`) deletes it in one transaction, under the Schema, MediaTree and ContentTree locks and
with the language's row locked, so nothing is saved in it meanwhile:

- its values, names, versions' names, host names, dictionary words, comments and user groups' rows;
- its text inside a block a value shares between languages;
- what unsent workspaces keep in it: their items, staged changes and dictionary;
- the search index's rows for it, and the redirects kept by themselves as its pages moved;
- translations still out, which are cancelled, and page approvals waiting on it alone, which are withdrawn.

What was live in it alone is unpublished, and stays, with no language until it is given one. Files leave the store after the
transaction commits; one that can't be removed is logged. Every server drops its caches. Last, `languages.ts`, `domains.ts`
and the user groups' files are written without it, each recorded as a change.

**What stops it.** The default language, and one another falls back to. A workspace waiting for approval, approved or
scheduled that holds anything in it: what was approved is published as it was, so its rows are never changed, even where
only another language of the same page was edited. Its dictionary holds the language only where it changed that language's
words.

**What stays.** Synonyms, redirects a person wrote, form entries, what visitors searched for, the audit log and the history of
changes: none of it does anything without the language.

A site whose files can't be written keeps the language in them, and its next deploy adds it back, empty: take it out of the
files too. The same goes for content kept in files (`content/`) that names it.

## Only a node at the current schema state may write

Every write transaction reads the latest `current` row of `schema_state` —
`FOR SHARE` on Postgres, trivially atomic on single-writer SQLite — and aborts
with 409 if the database's revision is ahead of the node's. `upgrade` takes the
same row `FOR UPDATE` to advance it, so a write either commits before the
cut-over or is refused after it; there is no race. A node that is behind keeps
**serving reads as-of its own state**; on its next cache-instruction poll it
switches itself to read-only and reports unhealthy, so what people see is a
paused editor rather than a failed save.

`check --fix` inserts a `prepared` state and tags the elements it creates early
with it; nodes gate on the latest `current` state, so the old nodes stay
writable while editors fill those elements in. `upgrade` flips `prepared` to
`current`: that one-row update is the cut-over.

## Relations are derived, not stored

Umbraco keeps a `umbracoRelation` row per relation, written when content is
saved or trashed. Here relations are computed when asked for, so they cannot go
stale (`packages/data/src/relations.ts`, story `046`):

- **Related Document, Media, Member and Element** are the pickers' references:
  every key a current value names (`umb://<type>/<hex>` or a bare uuid), joined
  to the item it names. This is the same derivation as "referenced by" (story
  `041`), done as one scan.
- **Relate Parent Document On Delete**, **… Media Folder …**, and **… Element
  Container On Element Delete** pair a trashed item with the original parent it
  remembers (`document.original_parent_id`).
- **Relate Document On Copy** and **… Element Container On Container Delete**
  have no relations. A copy records no origin, and element containers are not
  trashed.

The relation types are Umbraco's nine, in code. Their keys are the name-based
UUIDs Umbraco derives from `alias____name`, so they match a real install's. A
relation's own key is derived the same way from its type and its two ends.

## The two load-bearing decisions we keep

**1. `node` is a universal polymorphic tree.** Documents, media, members, all
content types, data types, templates, relation types, member groups and folders
are *all* rows in `node`, discriminated by `node_object_type`. This buys uniform
permissions, recycle bin, relations and `path`-prefix descendant queries. It is
the single most structural choice in the schema and we keep it, materialised
`path` column included.

**2. Values are typed columns selected by `data_type.db_type`**, now on
`property_value` rather than `property_data`. Collapsing them to one JSON column
on SQLite is tempting and wrong: it loses the typed indexes behind
`sortable_value`, date-range queries and numeric sorting. The key
`(property_type_id, language_id, segment)` is a value's identity across its
versions.

## Content types

```
content_type
  pk, node_id FK node(id)          -- node holds name/parent/path
  alias, icon, thumbnail, description
  list_view uuid NULL              -- key of a data type used as the collection view
  is_element, allow_in_library, allow_at_root  boolean
  variations smallint DEFAULT 1

property_type
  id, data_type_id FK data_type(node_id), content_type_id FK content_type(node_id),
  property_type_group_id NULL, alias, name, sort_order, mandatory,
  mandatory_message, validation_reg_exp, validation_reg_exp_message,
  description, label_on_top, variations smallint, unique_id uuid

property_type_group
  id, unique_id, content_type_node_id, type smallint,  -- Group=0, Tab=1
  text, alias, sort_order
```

**Two distinct hierarchies**, and conflating them is the classic mistake:

- `node.parent_id` on a content-type node — the **folder/container tree**
- `content_type_composition(parent_content_type_id, child_content_type_id)` — the
  **composition graph**, many-to-many

A type's effective property set is its own properties unioned with those of every
composition ancestor. Note that property groups belong to a *single* content type;
an inherited tab is materialised as a separate row on each composing type
(upstream abandoned propagating tab renames via a parent id).

**Variance** is a flags byte on *both* `content_type.variations` and
`property_type.variations`: `Nothing=0, Culture=1, Segment=2, CultureAndSegment=3`.
Effective variance is the **intersection** — a property varies by culture only if
its type does. This gates whether `property_value.language_id`/`segment` are
populated and whether the culture-variation rows exist.

**A type items are made of is not deleted.** A page, media item or member of it,
in Main, a workspace or the recycle bin, keeps it: the delete answers 409 `InUse`.
A sync can retire it deliberately instead, keeping them; it is then in no list, and
nothing new is made of it ([schema-as-code](schema-as-code.md), "Removal is retirement").

## Users, permissions, members

Permissions come in three layers:

1. **Sections** — `user_group_section(user_group_id, section_alias)`
2. **Global permissions** — `user_group_permission(user_group_key, permission)`.
   In v18 these are verbs, not the old action letters: `Umb.Document.Read`,
   `Umb.Document.Update`, `Umb.Document.Publish`, `Umb.Document.Unpublish`,
   `Umb.Document.Delete`, `Umb.Document.Create`, `Umb.Document.Move`,
   `Umb.Document.Sort`, `Umb.Document.Rollback`, `Umb.Document.PublicAccess`,
   `Umb.Document.Permissions`, … Story 338 took out the folder, notification,
   blueprint and field-read verbs (`PRUNED_PERMISSIONS`); migration 075 rewrote
   what groups held.
3. **Granular, node-scoped** — `user_group_granular_permission(user_group_key,
   unique_id, permission, context, entity_id)`. `context` discriminates
   `"Document"` / `"Element"` / `"DocumentTypeProperty"`, so one table holds both
   per-document ACLs and per-property-type field-level security.

Start nodes are the groups' alone (story 339): single-value columns on
`user_group` (`start_content_id`, `start_media_id`, `start_element_id`,
`start_blueprint_id`; `-1` is the root, null none), unioned over a user's groups, the topmost of any that
nest (`unionStartNodes`). Umbraco also gives a user start nodes of their own,
which replace any group start node they overlap; crombolo dropped them and
their table, `user_start_node`, in migration 076, naming each user they had
held on the Upgrades and imports dashboard. The verbs on a node are
calculated per group — the nearest node on its path the group sets
explicitly replaces the group's defaults — then unioned over groups. A
document's explicit setting is one row per verb, or one empty verb for
"nothing here"; a property's is keyed by its content type, with the verb
written `<property type key>|<verb>`, exactly as Umbraco stores both.

Whether a group changes the fields every language of a page shares is
`user_group.changes_shared_fields` (migration 134, story `277`): any one of a
user's groups allows it.

A **member** is a node facet, exactly like a document: `node` + `content` +
`content_version` + `member`. Member groups are plain `node` rows with the
MemberGroup object type — no separate table. Custom member fields go through the
ordinary `property_type`/`property_value` machinery.

**Federated members.** `external_login` is deliberately polymorphic —
`user_or_member_key uuid` serves both back-office users and members, with
`UNIQUE (login_provider, user_or_member_key)` and a lookup index on
`(login_provider, provider_key)`. `external_login_token` holds per-login tokens.
`external_member` (new in 17.4) covers federated members that are *not* content
nodes. This is the whole of the "federated member catalog" requirement.

**Password hashing.** Umbraco stores ASP.NET Core Identity v3:
`base64(0x01 | prf | iterations | saltLen | salt | subkey)`, HMAC-SHA512, 100k
iterations, plus a long legacy verification chain. Since we are not reading
existing Umbraco databases, **use argon2id** (Bun has `Bun.password`), and keep
the `password_config` JSON marker column so the algorithm is recorded per row and
can be rotated. Table shape is unchanged.

### A conflict left unanswered

Migration 177 (story 907) adds `workspace_document.kept_bases`, null for most pages. Answering a conflict moves a page's
base (`base_event_id`) to Main's latest version, so any conflict not answered with it needs what it was compared with kept: as JSON, by field
as a publish names it, `{ "title|en-US|": { "base": "Hello", "property": 24 } }`.

- **Written** by `rebaseWorkspacePage` for each field still in conflict, whole each time, and null once none is. Who may
  see the page is kept in `base_access` instead, which moves only once it is answered.
- **Read** by `workspaceMergePages`, so what stands in the way of a publish, the comparison, *Update from Main* and an export all say the same.
  A page with anything kept is *changed in Main* still. The property's id finds its field under a new alias, and one that
  began or stopped varying by language is found in the default language (`keptFor`, `packages/data/src/kept-bases.ts`).
- **Goes** with the workspace's copy of the page: undone, discarded or published. A deleted language's goes with the language.
- **An older server beside this one** doesn't read it, and leaves it as it is. One that answers more leaves what a newer one kept still asked. One
  that publishes the page meanwhile settles the rest as the workspace has them, as it always did.

### A person's handle

Migration 176 (story 869) adds `user_account.handle`, what a person is mentioned by in a comment: *a* to *z*, small
letters, 2 to 30. The unique index `ux_user_account_handle` holds that no two are alike, so two people made at once
with one name both get one: the second insert finds it taken and tries the next. A service account's is null.

- **Made from the name:** its letters without accents, `Ada Lovelace` to `adalovelace`, the next one `adalovelaceb`, then
  `…c` to `…z`, `…aa`. A name with no such letters takes it from the sign-in name, without an e-mail's domain, and one with none
  either is `someone`.
- **Accounts there already** are given theirs in the migration, in the order they were made, so it comes out the same on SQLite and
  Postgres. It gives one only where there is none, so it can be run again.
- **An older server beside this one** makes accounts without. They are given one by the hourly background job, or sooner:
  when people are listed, looked up or offered for a mention, or a comment with an `@` is posted.

### A person's picture

Migration 175 (story 868) adds to `user_account`, beside the `avatar` Umbraco has:

| Column | What it holds |
| --- | --- |
| `avatar` | the picture shown: `/media/people/<32 hex digits>.webp`, a new address each time; null for initials |
| `own_picture` | the person, or someone for them, set or removed it, so a sign-in service's doesn't replace it |
| `service_picture`, `service_picture_from`, `service_picture_hash` | the picture a sign-in service gave, which service, and the hash of what it sent, so the same one isn't kept again |
| `picture_left` | files replaced and not deleted yet, as a JSON list |

What is chosen is made into a square of at most 512 pixels (`squarePicture`), turned as the photo says it is,
with nothing else of the file: no place, camera or date. The photo is not kept. A change compares
what was there as it writes, so two at once can't lose a file, and puts an instruction in the
cluster's inbox for every server to tell its open back offices.

**Pictures from before** are prepared by the site as it runs, not by the migration, which only adds
columns: it reads and writes files, may be slow, and must not hold up a start. Each server's
background jobs go through them at start and every hour, one person at a time, so it can stop
anywhere and go on later, and it finds one set by a server still on the release before. Until its
turn a picture is made plain as it is served. One that can't be read is left where it is, shown to nobody, and
named in the log once. `avatar` differing from `service_picture` counts as the person's own, which
is how a change made by an older server is known.

## Dialect strategy

Both dialects are implemented from day one behind one seam. The differences that
actually matter:

| | SQLite | Postgres |
| --- | --- | --- |
| Strings | `TEXT COLLATE NOCASE` — this is how Umbraco's pervasive case-insensitive alias/name comparison works | default collation is case-**sensitive**; use `citext` or `lower()` expression indexes on `alias`, `login`, `email`, `login_name`, `url_segment` |
| Booleans | `INTEGER` | `boolean` |
| UUID | `TEXT` (upper-case, as Umbraco does) | `uuid` |
| Timestamps / decimals | `TEXT` (`REAL` would be lossy for decimals) | `timestamptz` / `numeric` |
| Write locking | WAL + a single-writer queue | advisory locks |
| Transactions | one connection, so top-level transactions queue behind each other | one pooled connection each, waited for at most 15s (story 559) |
| Full text | FTS5 table over `search_document`, kept in step by triggers | generated `tsvector` column with a GIN index |

`lock` rows exist in both (Umbraco's `SqliteDistributedLockingMechanism` takes a
row lock per `Constants.Locks` id); they are the named-lock registry the lock
abstraction uses.

**On SQLite a named lock holds nothing between processes.** It is a queue inside one process, as is the
queue of transactions. Between a server and a command, or two servers on one file, only SQLite's own
write lock does, from a transaction's `BEGIN IMMEDIATE` to its end. On Postgres a named lock is an
advisory lock, which every process of the site waits for. So whatever is read before a transaction, a
file above all, may be old by the time it begins, `Schema` held or not: ask again inside it
(`definitionsOvertaken`, story `1097`), or read it there, as a publish does.

`Schema` is taken in these places. Those marked read or decide outside their transaction and don't ask
again, by reading alone, so on SQLite another process could change the files between:

- asked again in the transaction: `syncSchemaDirectory` (`schema.ts`), `savedWhole` (`adapters/schema-files.ts`, and
  through it types, languages, workflows, the address setting and folders), `crombolo upgrade` and `upgrade check --fix`
- read in the transaction: a publish and a revert (`workspace-schema.ts`, `workspace-merge-run.ts`)
- **not asked again:** an import (`bundle-install.ts`), which copies the folders before it takes `Schema`;
  what puts a note's files in place (`putFiles`, `main-files.ts`) and `savedFiles` beside it; the files a
  server brings level with the database (`schema-follow.ts`)
- not looked at one by one: `site-files.ts`, `site-packages.ts`, `prepared-files.ts`, `publish-journal.ts`,
  `staging-again.ts`, `change-transfer.ts`, `changes-api.ts`, `linked-workspaces.ts`, `workspace-copy.ts`,
  `hosted-groups.ts`, `releases.ts`, `node-operations.ts`, `server.ts`, `import-finish.ts`,
  `adapters/change-recording.ts`, `adapters/workspace-file-port.ts`, `languages.ts` and `older-files.ts`

### Looking on

SQLite has one connection that writes, and a publish waited for as a job lets go of the thread between two of its
statements with its transaction open (story 1257, `giving-way.ts`). Whatever else is sent to that connection waits
until the work has ended. A look at a job doesn't go there (`onlyLooking`, `looking.ts`):

- It has a **read-only connection of its own**, opened for it and closed with it. So it sees what is committed and
  nothing else, and a write tried through it fails.
- Signing in is part of a look, and is checked against what is committed: a token revoked or a person disabled is
  refused from the commit on. One revoked inside a transaction that is still open isn't known of yet.
- The file is in WAL mode: a reader isn't held up by the write, nor the commit by a reader. Each read of a look ends by
  itself, so it holds back no checkpoint.
- What its request would write is given to `besideLook`. That is written on the site's connection once the look is
  answered, waits as any write does, and is written once however many looks ask for it. Closing the database waits for
  it. It has to be a transaction, as those wait for one that is open. There are two such writes: a command-line token's
  use, with the audit line of its first; and a job whose server stopped, below.
- **A job is called failed only once that is written,** as its server may only be slow and could still commit. The look
  waits a second for it, says `running` where it takes longer, and is told the next time.

In memory there is no second connection, so there a look waits like the rest. On Postgres it is a request like any
other, on a connection of the pool.

## Building queries

SQL is built with [Kysely](https://kysely.dev) (story `221`). Kysely compiles;
the `Db` runs what it compiles, so transactions, the lock manager, snapshot
reads (`174`), read-only connections and the dialect seam are untouched.

- **`db.q`** is the query builder over a handle, made once per `Db`. Inside
  `db.transaction(async (tx) => …)`, build with `tx.q`: it runs in that
  transaction. Kysely's own `transaction()` refuses, pointing here.
- **Placeholders stay `?`** on both engines, and the `Db` renders them, so a
  wrapped or recording `Db` (the upgrade plan, statement counters in tests)
  sees Kysely's statements as it sees any other. A select, or a write with
  `RETURNING`, runs as `db.query`; anything else as `db.run`.
- **A write says how many rows it changed** (story `426`): one with no `RETURNING`
  goes through `Db.run`, which answers the count, so `numUpdatedRows`, `numDeletedRows`
  and `numInsertedOrUpdatedRows` are true on both dialects. Every `Db`, a wrapper
  included, has `run`. A count the code reads is covered by a test on both.
- **Types.** `CoreTables` in `packages/data/src/tables.gen.ts` is generated by
  `bun run db:types` (run in the test container, which has Postgres) from a
  freshly migrated SQLite and Postgres database. Where the engines answer
  differently the type says both: a `Bool` reads `boolean | number` (read it
  through `fromDbBool`, write `dialect.boolValue(…)`), a `Timestamp` reads
  `Date | string` (read through `DbDate.fromDb`, write `DbDate.toDb`). A test in
  the Postgres suite fails when the file is out of date.
- **Engine differences** stay behind the seam: `now(db)` for the database's
  clock, `.$call(rowLock(db, 'update' | 'share' | 'update skip locked'))` for
  row locks (Postgres only; SQLite has one writer), and the full-text and
  identity pieces of `dialect.ts`.
- **No hand-written SQL** outside the drivers and lock managers
  (`database.ts`, `locks.ts`), the dialect seam (`dialect.ts`) and released
  migrations.
  `bun run check:sql` (part of `bun run check`) enforces it.
- **Things to remember.** `where(col, 'in', [])` compiles to invalid SQL: return
  early on an empty list. Counts come back as numbers on SQLite and strings on
  Postgres: wrap them in `Number()`. A table that is not crombolo's own (the
  site's or a bundle's) is typed by its declaration, not `CoreTables`, and is
  reached through its owner's handle ([Custom tables](#custom-tables)).
- **New migrations** use `db.q.schema`, with column types from `dialect.types`
  (`sql.raw(db.dialect.types.textCi)`), in the usual `Migration` record.
  Released migrations stay as written.

## Custom tables

Tables the site or a bundle declares, as against crombolo's own (stories `062`,
`189`). Each **owner** — the site, or a bundle that declares tables — writes
steps with the declarative builder, ledgered in `migration_history` under its
id (`site` for the site), and queries them through a Kysely handle on a
connection that reaches nothing else. The builder, the rules and the ledger are
[`bundles.md` Part 4](bundles.md#part-4--tables-a-bundle-owns); this is where
the tables live.

**The site declares its own in its config:**

```ts
import { defineConfig, defineSiteTables } from '@crombolo/crombolo'
import * as observations from '#queries/observations.ts'

export const tables = defineSiteTables([
  {
    name: 'observations',
    release: '1.0.0',
    up: (s) => [
      s.createTable('species', { id: s.integer().primaryKey(), name: s.text() }),
      s.createTable('observation', {
        id: s.uuid().primaryKey(),
        species_id: s.integer().references('species'),
        counted: s.decimal(10, 2).default(0),
        seen_at: s.timestamp(),
      }),
    ],
  },
])

export default defineConfig({ database: { tables }, queries: { observations } })
```

A site's step may also be SQL, for what the builder cannot say — a view, a
trigger, an extension's index:
`{ name, release, kind?, removes?, sql: [...] | { sqlite: [...], postgres: [...] } }`,
run as written under the site's role and checksummed by its statements. The
builder does not follow it, so the tables a SQL step makes are changed by SQL
steps, and their types are declared by hand: `ShapeDatabase<Shape>` or
`Kysely<…>` beside `TablesDatabase<typeof tables>`. Bundles may not have one.
The site's steps are checked against the `version` in its `package.json`, when
it has one.

A SQL step that removes something is a `contract`, and `removes` names the earlier
step that added it, or each of several (story `1042`). The builder's own steps work this out
by themselves:

```ts
{ name: 'observed-view', release: '1.0.0', sql: ['CREATE VIEW observed AS SELECT id FROM observation'] },
{ name: 'no-observed-view', release: '2.0.0', kind: 'contract', removes: 'observed-view', sql: ['DROP VIEW observed'] },
```

One that names nothing, a step that isn't there, one from the same release or one that itself removes something is refused
as the tables are read, saying which.

### Made here, or written on the live site (story 549)

A table says who writes it on its step. One whose rows are made on the working copy —
a list of species, a price table — says so where it is made:

```ts
s.createTable('species', { id: s.integer().primaryKey(), name: s.text() }, { madeHere: true })
```

A released step cannot change, so an existing table is declared, or changes its mind, by a
later step: `s.alterTable('species', { madeHere: true })` (or `false`). It runs no SQL, and
a step saying what the table already is, or naming a table that does not exist, is refused.
Every other table is written on the live site — orders, bookings, sign-ups — and nothing
of it travels. The option is in a step's operations only when set, so a step without it
keeps the checksum it shipped with. `compileTables` answers `madeHere` on each table of its
`schema`. A table a SQL step makes is unknown to the builder, and cannot be made here.

### Rows in a change (story 549)

A made-here table's rows travel in a change as the settings do
([changes.md](changes.md#settings-in-a-change-story-544)): a file of keyed lines per table,
`data/<owner>/<table>.jsonl` (`site`, or the extension's id), one line a row, `{ key, row }`,
keyed by its primary key, in key order; dates as ISO text, JSON as it is, decimals as text.
The site's file kind is `table-rows-files.ts`, registered with the others in
`database-files.ts`.

- **Written from the rows.** The site's code writes the rows on this side as it always has.
  A change does not see a write as it happens: as a person's next edit opens, and before a
  publish, as at start-up, a table whose rows differ from the list's text is recorded as a
  change made outside the back office (`recordTableRows` in `site-files.ts`, run by
  `ChangeRepository.begin` through `beforeEditBegins`), which travels as any change does.
- **At the upgrade** a site lists its tables' rows as they are and records nothing
  (`Crombolo.SiteFiles.TableRowsTaken`); the next change a person makes carries each file
  whole (`file-levelled`), as 544's settings are levelled.
- **Published by row:** a row changed on one side comes through; one changed on both is a
  conflict. A locked site takes the change's rows, a finding to accept
  (`settings-overwritten`, naming the table and how many rows differ).
- **Applied touching only the rows it names,** after the pages, each owner's tables in the
  order they were made: a row the file names is inserted or updated by its key, one it drops
  is deleted, and one neither names is left. A table with no rows is an empty file, so
  deleting its last row travels too; a file that goes away — the table no longer made
  here, dropped, or its extension not running — deletes nothing. So reverting a change
  that brought a table's file in the first place leaves its rows. Applied in the publish's
  transaction on Postgres; on SQLite in the owner's own, committed just before it, as a
  step is.
- **A table the receiving site does not have** refuses the publish, naming it, until that
  site runs the code that makes it.
- **16 MB a table** (`DATABASE_FILE_LIMIT`). A table past it is left out: the site logs a
  warning naming it, once until it fits again, and every publish's plan carries a note that
  stops nothing (`rows-left-out`): "The species table has more rows than a change carries
  (16 MB), so they were left out."

### Custom tables (stories 549, 855)

The back office's *Custom tables* (Data before 0.114) lists each owner's tables (the site's, then each extension's
that has any) and opens a table as rows: newest first (by the first timestamp column whose name
says when a row was made, else the first timestamp, else the primary key, descending), 50 a page
and 100 at most, sorted by one column and filtered on one — text contains, case aside; a key, a
number or a yes/no equals; a time or JSON cannot be filtered. Each column a read names is
checked against the table's declared columns and never written into the SQL as given. Nothing
in it changes a row. Within each owner the tables are grouped by who writes them: made here,
or written on the live site.

- **Personal details** are the columns the owner's `anonymise` rules name. On every side they are hidden from whoever may
  not see them: the value is not in what the server sends, the column can't be sorted or filtered by, and where it is the
  table's key, rows with the same sorted value fall in order of what is shown. A read that shows them is in the audit log,
  *Personal details shown*, naming the person, the columns, the table and how many rows.
- **This side** shows this site's rows (`<backoffice>/crombolo/api/data/tables`, `…/data/tables/{owner}/{table}/rows`), a
  table with no rule whole, code in `site-tables.ts` and `data-api.ts`.
- **A made-here table's rows in a change** (above) are hidden the same way, line by line, wherever a change or a workspace
  answers a file's text: *Changes*, a workspace's differences and conflicts, a release, and the same over the remote protocol
  (`personal-details.ts`). Someone they are hidden from settles a conflict in them by choosing a side, not by a text of
  their own. A change sent to another site (`changes/{id}/bundle`) carries the rows as they are, as its transfer must.
- **The live side** shows the live site's, read as they are looked at over the remote protocol
  (`site-tables`, [remote-protocol.md](remote-protocol.md#the-sites-own-tables-site-tables-optional)).
  Nothing is copied. Personal details need the right to see them on both sites, and a table with
  no rule shows only its row count, as an anonymised export carries it empty.
- **The grant** is *Custom tables*, which no group holds to begin with, and its toggle,
  *See personal details* (`Crombolo.Tables.Personal`); the Sensitive data group and administrators
  hold the toggle too ([configuration.md](configuration.md#custom-tables-stories-549-855)).

### Where they live

| | Postgres | SQLite |
| --- | --- | --- |
| The site | schema `site` | `crombolo.site.sqlite` beside crombolo's file |
| A bundle | schema `bundle_<id>` (hyphens to `_`) | `crombolo.bundle.<id>.sqlite` |
| Owned by | a login-less role per owner | its own file |

**Role names are unique to the database** (story 189, decision 11): a role
belongs to the whole server, and a bundle's id is the same on every site that
installs it, so fixed names would let one database's CMS take a role owning
another's schema.

| Owner | Role | Example |
| --- | --- | --- |
| the site | `{site}_{hash}` | `crombolo_3fa9c2e1` |
| a bundle | `{site}_{bundle id}_{hash}` | `crombolo_acme_tasks_3fa9c2e1` |

`{site}` is `siteName` lowercased, letters and digits, at most 13 characters;
`{hash}` is the first eight hex characters of a SHA-256 of the database's name.
The name is worked out once, when the role is made, and recorded in `key_value`
(`Crombolo.Tables.<owner>.Role`), so renaming the site or the database moves
nothing. Each role carries the comment `crombolo custom tables for <database>`;
a role that already exists with another database's comment refuses the boot or
install by name rather than being shared.

### Provisioning

At the first boot of a node that owns the database (and when a bundle with
tables is first migrated) the CMS, as its own database user:

1. creates the role `NOLOGIN` and comments it;
2. grants it to itself, so it may `SET ROLE` to it;
3. creates the schema `AUTHORIZATION` the role.

Where the user lacks `CREATEROLE` (or `CREATE` on the database), boot stops with
`OwnerSetupNeededError`, printing those statements for an operator to run once;
the next boot checks the role's comment, the grant (`pg_has_role … 'SET'` on 16
and later) and the schema's owner, and carries on. There is no second
connection string and no stored password. A `web` node never provisions: it
reads the recorded name, and refuses to boot while the site's steps are pending.

#### A host that provisions roles itself

On a shared Postgres server a host need not give a site's database user
`CREATEROLE`, which before Postgres 16 lets a login take over any role that is
not a superuser. Instead it makes each owner's role and schema itself, as its own
administrator, before the site boots (story 321):

```ts
import { ownerSetup } from '@crombolo/crombolo/host'

const { role, schema, statements } = ownerSetup({
  siteName: 'Harbour Stone', // the name the site will boot with
  owner: 'site', // or an extension's `crombolo.id`
  database: 'harbour',
  grantee: 'harbour_app', // the site's database user
})
for (const statement of statements) await admin.unsafe(statement)
```

- `statements` are the ones `OwnerSetupNeededError` prints: both come from
  `ownerSetup`, which needs no connection.
- The site's owner is needed when its config declares `database.tables`; an
  extension's when its package asks for `data.tables` in `crombolo.permissions`.
- The boot then checks what it finds as above (the comment, the grant, the
  schema's owner), records the role's name and carries on.
- A name the database already recorded wins, so provision with the site name the
  CMS will boot with: one renamed afterwards moves nothing.

### Connections

- **Postgres:** `db.confine(role, schema)` is a handle on the same pool whose
  every transaction begins `SET LOCAL ROLE <role>` and
  `SET LOCAL search_path TO <schema>`, a statement on its own being a
  transaction of its own. The role drops back at commit, so it is safe behind a
  pooler. A migration step runs inside crombolo's own transaction with the role
  and path taken for it and given back, so the step and its ledger row commit
  together.
- **SQLite:** a connection to the owner's file, opened at boot and closed with
  the server; crombolo's file and the other owners' are never attached. In
  memory, an owner's database lives as long as crombolo's.
- **The handle** (`tablesDatabase`, `handle.ts`) is Kysely over that
  connection, typed from the steps (`TablesDatabase<typeof tables>`). Its own
  `transaction().execute(…)` holds one transaction until the callback settles.
  Values are made portable (`values.ts`): written dates become ISO text,
  booleans the dialect's, objects JSON; read columns are converted by their
  declared type, so a boolean is a boolean and a timestamp a `Date` on both.

What confinement guards against is mistakes and injected input: values are
always bound. A literal `RESET ROLE` or `ATTACH DATABASE` would escape, and
bundles are trusted in-process code (story 173), not sandboxed.

### Backups, exports and copies

- **The pre-upgrade backup** holds each owner's SQLite file beside
  crombolo's (`backupBefore`, story 637). On Postgres its `pg_dump` holds
  the database, schemas included; roles are the server's, not the database's,
  so a restore onto another server re-creates them at its first boot.
- **`crombolo export`** carries custom tables only with `--with-site-data`,
  sealed under a passphrase. Under `--anonymise` it is default-deny: the
  config's `database.anonymise` (and a bundle's `crombolo.anonymise` in its
  `package.json`) declares, table by table, what may travel — `'keep'`, or
  columns rewritten as `member`, `email` or `scrub` — and an undeclared table
  travels empty, named in the export's output. An import writes the rows back,
  and a pull carries them ([`content-transfer.md`](content-transfer.md#site-data)).

## Migrations

Umbraco tracks state as **a single GUID in `key_value`**, not a version number and
not a list of applied migrations: key
`Umbraco.Core.Upgrader.State+Umbraco.Core`, value = current state GUID. The plan
is a chain of `From(state) → To<Migration>(nextState)` transitions walked forward
to `FinalState`, each in a transaction, with branch/merge support. A fresh install
stamps the **final** state so no migrations then run.

We copy this design — it handles concurrent development branches far better than
sequence numbers — with our own initial GUID, and harden it with a ledger,
`--plan`, and enforced expand/contract (`packaging-and-upgrades.md`). Value
migrations are a separate step, gated on a pre-upgrade check that proves and
prepares the data before anything irreversible is written.

`DatabaseSchemaCreator._orderedTables` is a hand-maintained, FK-safe, 74-entry
creation order beginning `UserDto, NodeDto, ContentTypeDto, TemplateDto,
ContentDto, ContentVersionDto, MediaVersionDto, DocumentDto, ElementDto,
ContentTypeTemplateDto, DataTypeDto, …`. **Use that ordering verbatim for
migration 0.** Umbraco also derives DDL from the DTOs and offers a
`ValidateSchema()` self-check comparing live tables/columns/indexes against the
definitions — a pattern worth porting.

Seed data (`DatabaseDataCreator.cs`) creates: the `-1` root and `-20/-21/-22`
recycle bins, the `-92` label data type, one `lock` row per named lock, the admin
user (id 0), six built-in user groups (identity seeded at 6), their section and
permission rows, default data types, relation types, the `en-US` language
(identity seeded at 2), and the `key_value` migration stamp.

## Build order

**Tier 1 — the floor** for page edit + versioning + templates + users:
`node`, `content`, `content_version` (events), `document`, `document_version`,
`property_value`, `schema_state`, `content_type`, `property_type`,
`property_type_group`, `data_type` (without it you cannot decode a value),
`template`, `user_account`, `user_group` + `user_group_member`, `key_value`.

**Tier 2 — a credible CMS (+8):** `content_type_allowed_child`,
`content_type_template` (dropped since, story 509), `content_type_composition`, `user_group_permission`,
`user_group_granular_permission`, `user_start_node`, `language`, `lock`.

**Tier 3 — members (+3, +2):** `member`, `member_property_type`,
`member_group_member`, then `external_login` + `external_login_token`.

**Tier 4 — multilingual (+3):** `content_version_culture_variation`,
`document_culture_variation`, `domain`.

**Deferred as pure optimisation:** `content_cache` and
`document_url`/`document_url_alias`: the published cache is an in-memory snapshot
(story `086`). Of the load-balancing set, `server` and `cache_instruction` are live
(story `011`); `last_synced`, `repository_cache_version` and `distributed_job` are not
needed.

### The canonical "read a document" query

The draft is the set of `is_current` values; the published document is the
latest value per key at or before the published event:

```sql
-- draft
SELECT pv.* FROM property_value pv
WHERE pv.node_id = ? AND pv.is_current = true

-- published, as the published cache reads it
SELECT pv.* FROM property_value pv
JOIN (
  SELECT property_type_id, language_id, segment, MAX(id) AS id
  FROM property_value
  WHERE node_id = ? AND event_id <= (published event id)
  GROUP BY property_type_id, language_id, segment
) latest ON latest.id = pv.id
```

An older node adds `AND schema_state_id <= (its own state)` to the inner query
and reads exactly what was there for its version. The index that carries all
three is `(node_id, property_type_id, language_id, segment, id DESC)`.

## Columns added in story `011`

- `data_type.alias` — schema files reference a data type by alias; Umbraco has
  only a key and a name. Seeded for the built-ins; derived from the name on
  export for types created in the backoffice.
- `schema_state.hash` is rewritten after key write-back and after a backoffice
  save writes a file, so it always describes the files as they now are.
- `server` and `cache_instruction` are live: every node upserts its row at boot
  and on each poll; sync, publish and unpublish append instructions.

## Tables and columns added in stories `012`–`015`

- `migration_history(name, kind, from_state, to_state, applied_at, duration_ms,
  checksum, applied_by, note)` — the ledger: every framework step (`expand`,
  `contract`), every value migration and converter run (`value`), every
  cut-over (`upgrade`) and purge (`contract`).
- `since_version` on `content_type`, `property_type`, `data_type` — the
  file's explicit `since`, beside `since_state_id`.
- `change_report(run_id, source, scope, kind, code, subject_type, subject_key,
  subject_name, property_alias, culture, message, link, status, first_seen,
  last_seen, resolved_at)` — findings, upserted by
  `(code, subject, property, culture)` within their own `(source, scope)`; a
  stable shape the dashboard reads. Named `upgrade_report` until migration 018:
  the pre-upgrade check and content transfer share it, and because a run
  resolves whatever it no longer reports, `source` (`upgrade` | `transfer`) and
  `scope` (a bundle id, or null) are what keep one run's sweep out of another's
  findings.
- `schema_state.status = 'prepared'` is now written by `check --fix`; the
  cut-over marks that row `current` rather than appending a new one.

## A data type's settings

Since migration 131 (story 630) a data type's editor and settings are those of Umbraco 19, in Main
and in workspaces. `packages/core/src/data-type-format.ts` converts both ways: the migration, type
files as they load and `DataTypeRepository`'s saves use it, so nothing in the format before is
stored. What pages hold did not change.

| Editor | Was | Is |
| --- | --- | --- |
| `Umbraco.Integer`, `Umbraco.Decimal` | `min`, `max` | `validationRange: { min, max }` |
| `Umbraco.Slider` | `minVal`, `maxVal` | `validationRange` |
| `Umbraco.MultipleTextstring` | `min`, `max` | `validationLimit: { min, max }` |
| `Umbraco.MultiUrlPicker`, `Umbraco.MultiNodeTreePicker` | `minNumber`, `maxNumber` | `validationLimit` |
| a `Umbraco.BlockGrid` area | `minAllowed`, `maxAllowed` | `validationLimit` |
| `Umbraco.DropDown.Flexible` | `multiple` off, or left out | `Umbraco.DropDown.Single` |
| `Umbraco.MediaPicker3` | `multiple: false` | `Umbraco.MediaPicker.Single` |
| `Umbraco.MultiUrlPicker` | `maxNumber: 1` | `Umbraco.UrlPicker.Single` |
| `Umbraco.Slider` | `enableRange: true` | `Umbraco.Slider.Range` |
| `Umbraco.Label` | `umbracoDataValueType` | `Umbraco.Label.Integer`, `.BigInt`, `.Decimal`, `.DateTime`, `.Time`, `.Text`; `Umbraco.Label` for text |

- **0 is no limit,** and is dropped, but for a slider's minimum and a grid area's, where it is kept.
- **Two differences from Umbraco 19.** A dropdown of several keeps `multiple: true`, as one that
  does not say so has always been a dropdown of one. A `MediaPicker3` that does not say is a picker
  of several, as templates have always had it.
- **An editor UI of the site's own is kept.** Only the editor's usual one changes with it.
- **The Management API answers in this format** since story `277`, when the back office moved to 19. It
  still takes one in the format before. `dataTypeFor18` is left for the presets' flags and for reading
  a block's values as they were stored.

## Data added by the backoffice stories (Epic C onward)

- `document.original_parent_id` (migration 006) — where a trashed document
  came from.
- `user_group_permission` rows for the built-in groups (seed, and migration
  007 for older databases) — Umbraco's installer verbs, verbatim.
- `member_property_type` (migration 008) and the rich text editor UI fix
  (migration 009).
- **Migration 010, story `024`:** `content_schedule(node_id, language_id, action
  'Release' | 'Expire', date)`, the times pages and Library items had of their own. Empty since story `1122`,
  as is `workspace_schedule`: both stay for a server of 0.117.0 running beside this one;
  `user_notification(user_id, node_id, action)` for notification
  subscriptions, indexed by page and action; `content_notification`, the
  outbox those subscriptions are delivered from (story 045, migration 043): one
  row per person per change, with names as they were and no foreign keys, a
  delivery state, attempts, the last error and when it may run;
  `approval_request.schedule` (story 029, migration 044), the times an
  approval request asked to publish or take its page down, per culture, as
  JSON — null on a request that publishes on approval; `domain(node_id, language_id, domain_name, sort_order)` for
  culture and hostnames, names unique (the wildcard is `*<node id>`).
- **Migration 050, story `196`:** `media_access(node_id, public_read,
  new_read, new_write)` and `media_access_rule(media_access_id, member_group,
  can_read, can_write)`, a rule per media folder or item given permissions; on
  `content`, a media item's `file_url` (indexed, the `/media/…` path its file
  is served at, backfilled), `creator_member_key`, `read_policy` and
  `write_policy`; and `node_file(node_id, url)`, the files any other node's
  upload values name. `read_policy = 'members'` permits signed-in members,
  including members without groups. New files are created with null (inherit)
  policies and follow the nearest rule live, unless that rule sets an explicit
  new-file default (205). `rendering.md`, "Protected media".
- **Migration 051, story `197`:** `ix_node_parent_sort` on `node(parent_id,
  node_object_type, trashed, sort_order, id)`, which pages a folder's children
  in Umbraco's order in the database, and `ix_cache_instruction_checkpoint`,
  which a server that missed changes reads the instructions after its
  checkpoint by. `rendering.md`, "The media cache".
- **Migration 052, story `198`:** on `media_access`, `member_types` (the file
  types members may upload below the folder, a comma-separated list of names
  such as `jpeg,png`; null is none) and `member_max_bytes` (the largest such
  upload, or null). `rendering.md`, "What members may upload".
- **Migration 053, story `204`, release 0.36.0:**
  `media_access_member(media_access_id, member_key, can_read, can_write)` stores
  individual member grants alongside group grants. Its composite primary key
  allows one row per rule/member; deleting a rule cascades to these rows.
  Member keys travel with bundles without requiring people to be included.
- **Media and blueprints are documents** of their own object types. The
  document repository takes a `kind` (document, media, blueprint), which picks
  the object type, the recycle bin and the folder type; media and blueprints
  are never published. The `document` and `document_version` rows they carry
  hold versions, not publishing.
- **Version cleanup** follows the rule above: kept are the current draft, the
  published version, pinned versions, everything newer than keep-all days,
  and each day's latest for keep-latest days; a pruned version's value row
  that a kept version still reads is re-pointed at the earliest kept version
  after it, so every kept version reads what it did.
- **Tags** have no table: they are read from the current values of Tags
  properties.
- **Migration 011, stories `025` and `026`:** `user_group_language(user_group_id,
  language_id)` for the languages a group may work in; `user_data(key, user_id,
  data_group, identifier, value)` for the backoffice's per-user settings;
  `user_token(token_hash, user_id, purpose, expires_at)` for single-use
  invitation and reset links, stored hashed; `user_client_credential(client_id,
  user_id, secret_hash)` for API users; `dictionary_item(key, parent_key,
  item_key)` and `dictionary_text(dictionary_key, language_id, value)` (Umbraco's
  `cmsDictionary`/`cmsLanguageText`); and on `document_culture_variation`,
  `published_event_id` and `published_name` — the publish each culture went
  live with and its name then, so each culture's published values are read as
  of its own publish. It renames `user_account.is_disabled` to `is_locked_out`
  (a disabled user is one not approved, as in Umbraco) and moves Postgres'
  `user_group` identity past the built-in groups' explicit ids.
- The built-in groups and the super user seed with Umbraco's keys, so a fresh
  database names them as Umbraco does.
- **Migration 012:** `log_viewer_query(id, name, query)`, the log viewer's saved
  searches (Umbraco's `umbracoLogViewerQuery`), seeded with Umbraco's; a name is
  matched exactly, case and all.
- **Migration 013, story `030`:** `member` (Umbraco's `cmsMember` snake-cased, with the
  password columns nullable because a member who only ever signs in through a
  provider has none), `member_group_member` (`cmsMember2MemberGroup`),
  `external_login` and `external_login_token`. A member is a node facet exactly
  like a document, so the document repository gained a fourth `kind`: member,
  whose object type is Member, with no recycle bin and no folder type, because
  members are a flat list at the tree root.
- **Migration 014, story `030`:** `public_access(key, node_id, login_node_id,
  error_node_id, …)` and `public_access_rule(public_access_id, rule_type,
  rule_value)` — Umbraco's `umbracoAccess` and `umbracoAccessRule`. The rules are
  **values, not foreign keys**: a member group's *name* or a member's *username*,
  as Umbraco stores them, because a rule is evaluated against what a signed-in
  member carries. Renaming a group writes its new name wherever this site keeps the old
  one, in the same transaction ("A member group's new name", below). The three pages are foreign keys (story `816`):
  a page's rule is deleted with it (`deleteNodeRows`), and a page that another uses as
  its sign-in or no-access page is not removed. `repositories/access-pages.ts` asks it, for
  every removal and restore, inside the content tree's lock: a page in the tree needs both of
  its pages in the tree, one in the recycle bin needs both not deleted. `AccessPageError`
  holds the pages in the way; its own message names none, and `said` names those the reader may open.
  A caller that removes several pages as one asks `assertAccess` of all of them, then passes
  `accessChecked`; one that deletes them for good calls `dropAccess` first, as a page's sign-in
  page may go before it does.
- **A member group's new name** (story `850`, `packages/server/src/member-group-names.ts`): a
  rename in the back office, the API, or a members file, inside the content tree's lock, also
  rewrites `public_access_rule` and `media_access_rule`; the access each open workspace
  holds and the access it began from; a workspace's and the site's `settings/media-access.jsonl`;
  what an approval, a schedule, a mark or an answer was given for, so none lapses or is asked
  again; the changes recorded here, with the rules kept of what they deleted; the groups a sign-in service was given in the back office;
  and the groups of a tester's own copy of a member. It asks and tells no scheduled workspace, and
  every server drops its pages. A name is matched in any case, except where another group has
  that name in another case. Rights of two entries that become one group are joined.
  **Not rewritten:** the site's own files (a template that reads `member.roles`, a route's
  `members.groups`, the config's `members.groups`, `memberIdentityProviders` and
  `CROMBOLO_MEMBER_REGISTRATION_GROUPS`), which health names where the site can tell;
  what another site sent, kept as it came; the audit log and history; and files exported before.
- **Migration 015, story `042`:** `redirect_url` — Umbraco's `umbracoRedirectUrl`,
  widened for redirects a site declares in code rather than earns by being
  renamed. Umbraco's row is always an exact route pointing at a document; ours
  carries `match_kind` (`exact` | `prefix` | `regex`), `target_kind`
  (`document` | `path` | `url`), a `status_code`, a `sort_order` for the order
  configured rules are matched in, and `source` (`tracked` | `config`) so the API
  can refuse to delete a rule the config file owns. `root_key` scopes a rule to the
  document a hostname roots — Umbraco scopes by the domain's node id for the same
  reason, so that renaming the hostname leaves every redirect below it working.
  `match_hash` is a digest of everything the rule matches on, uniquely indexed: a
  unique index cannot dedupe over nullable columns, and a pattern is too long to
  index directly. Umbraco hashes its URL for both reasons. The effect of that index
  is that re-registering a route **replaces** where it points rather than stacking a
  row behind it, which gives Umbraco's "most recent wins" without the duplicates.
- **Migration 016, story `027`:** no table at all. An element is a node facet exactly
  as a document is — `node` + `content` + `content_version` — so the document
  repository takes `element` as a fifth `kind` and versioning, publishing, copy,
  move and the recycle bin are machinery that already existed. Its folders are
  `node` rows with the ElementContainer object type, which is why they worked
  before elements did. The migration adds one row: the Elements recycle bin at
  `-22`, with Umbraco's own id and object type
  (`Constants.System.RecycleBinElement`), so a database here numbers its bins as
  Umbraco's does.

  Two things about that one row were worth the trouble. It is a single guarded
  `INSERT … SELECT … FROM node … WHERE NOT EXISTS … LIMIT 1` rather than a read
  followed by an insert, because `crombolo upgrade --plan` runs every migration
  against a recorder whose `query` refuses to read — a migration that reads cannot
  be planned. And `FROM node` is load-bearing: a fresh database is seeded *after*
  migrations run, and `seedContent` only seeds while `node` is empty, so an
  unconditional insert here suppressed the entire seed, data types included, and
  left every content type unresolvable. The suite caught it as 40 failures.
- **No member session table.** A signed-in member carries a signed ticket in a
  cookie, naming the member, its expiry and the security stamp it was issued
  against; the stamp is checked on every request, so a password change or a
  lockout ends every session that member had. The signing key is a `key_value`
  row generated on first use, so every node in a load-balanced set agrees on it.
  Nothing per-session is stored.
- **Media bytes are not necessarily on disk.** Where they live is the
  `MediaStore` seam (file system, S3, Azure); the database holds only the path a
  value names, exactly as before, so moving the store moves no data model.
- **Migration 031, story `043`:** `search_document(node_id, culture, name, body,
  fields, field_count)` — the backoffice search index, one row per item and
  culture, with an FTS5 table beside it on SQLite and a generated `tsvector`
  column on Postgres — and `search_index_queue(node_id, generation)`, what a
  write leaves for the indexer. Both reference `node` with `ON DELETE CASCADE`,
  so deleting an item needs no index code. See [`search.md`](search.md).
- **Migration 032, story `043`:** `property_type.searchable`, default true:
  `searchable = false` in a schema file keeps a property out of search.
- **Migration 033, story `083`:** `audit_entry` — the audit log: who, what,
  when and from where, with the names of the user and the item copied in so an
  entry outlives both. No foreign keys, for the same reason. It starts empty;
  an item's versions answer for the time before it. See
  [`audit-log.md`](audit-log.md).
- **Migration 034, stories `047` and `090`:** `server.crombolo_version`, the
  Crombolo release each node runs beside the schema set version `server.version`
  holds, so the Servers health check can say when nodes disagree
  ([`diagnostics.md`](diagnostics.md)); and `form_entry_value.label`, what a
  visitor saw for a choice drawn from a source, so an entry still reads after the
  page or dictionary item behind it changes ([`forms.md`](forms.md)).
