# 581 — Media that varies by language

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** XL · **Release:** 0.113.0
**Depends on:** 277

## Story

As an editor of a site in several languages, I want a media item to have its own name,
file and alt text in each language, so that a brochure, a screenshot or a photo with text
in it shows each visitor the one in their language, picked once on a page rather than once
per language.

## Context

Umbraco is building it for 20 (due June 2027) as "Variant Media", checked 2026-12-15: the
feature branch `v20/feature/variant-media` (PR #24745) and nine stacked PRs, #24857 to
#24866, with acceptance tests in #24946, none merged yet. Umbraco 19 does not have it, so
the move to Umbraco 19's client (story `277`) does not bring the editing UI; Umbraco 20's
client would.

**What Umbraco does.**
- A media type, and each of its properties, may vary by culture and by segment, as a
  document type does. Member types may not.
- Media has no publishing, so culture-variant media is **available in a culture when it has
  a name in that culture**; invariant media always is. A save needs every mandatory
  language.
- Each culture's upload is a file of its own. Their fix (#24859) is for two cultures'
  files of the same name sharing one stored path.
- **Rendering and the Delivery API** (#24861): media pickers, the URL pickers and the tree
  picker in media mode leave out media not available in the culture shown. The media
  endpoints read `Accept-Language` and `Accept-Segment`, answer 404 for an item not
  available in the culture asked for, and vary their output cache by both. A crop takes a
  culture, reading that culture's file, crops and focal point. A rich text image with no
  file in the culture gets an empty source, never another culture's.
- **Language permissions** (#24862): values in languages a user's groups cannot edit are
  kept, as for documents.
- **Search** (#24863): media is indexed per culture and segment.
- **The back office** (#24866): an upload, or a new folder, creates the mandatory
  languages; a language switcher; read-only languages; segments in the variant selector.

**What we have, read 2026-12-15, not run.**
- Media is stored in the document tables, with `property_value.language_id` and
  `segment`, so names and values per language have somewhere to go.
- A media type's file takes `variesByCulture` and `variesBySegment`: `MediaTypeDefinition`
  shares `TypeDefinition` with page types (`packages/crombolo/src/schema.ts`). Nothing
  refuses it, and nothing honours it end to end.
- Each upload is placed in a folder of its own, a random eight hex characters
  (`MediaFiles.place`, `packages/server/src/media-files.ts`), so the clash #24859 fixes
  does not arise here.

**What assumes one file per item.**
- `mediaFileOf` (`packages/core/src/documents.ts`) reads the first `umbracoFile` value,
  whatever its language. A save deletes the file it says was replaced
  (`media-operations.ts`), so a second language's file could be deleted or kept wrongly.
- The Delivery API's media routes take no language.
- Media pickers, rich text images, crops, `site()` queries and typed templates read the
  media item's file, not a language's.
- Protected media (story `196`) and site search's media are keyed by the item and
  its file.
- Content transfer, `site export`, `pull` with `--lazy-media` and `media fetch` list media
  files as one per item.
- Our back office's client (18.2.0) has no language switcher on media.

## Decisions

Taken 2026-12-18, each asked on its own. In 1.0 because it changes shapes 1.0 promises: the
Delivery API's media answers, `site()` and typed templates' media, and the bundle and remote
protocol's media files.

1. **Our own editing UI now:** media's language switcher, an upload with its languages and
   read-only languages are built in our client, drawn on a design board first, rather than waiting
   for Umbraco 20's (June 2027).
2. **By language alone:** a media type or property that varies by segment is refused, naming why.
   Segments may be added later as an optional widening.
3. **A language with no file, chosen per media type:** each media type says whether an item not
   available in a language falls back to the default language's file, alt text and crops (photos),
   or is left out there (documents, screenshots), as Umbraco leaves it out. A rich text image left
   out has an empty source; the Delivery API answers 404.
4. **Our own Delivery API shape, as content's:** a media item answers in the language asked for
   (`Accept-Language`), with `cultures` naming the languages it is available in. If Umbraco 20
   differs, theirs is mapped when the client moves.
5. **Old bundles read as one file for every language:** a bundle, export or remote from before
   581 has its file taken as the item's only file, in the default language for a type that now
   varies, so pulling from a site on the release before still works.
6. **Off unless a media type opts in:** media does not vary by language unless its type says so
   (`variesByCulture`), and then only the properties marked to; Crombolo's own Image, File and
   Folder types, and every type a site has today, stay as they are. The fallback choice
   (decision 3) is offered only on a type that varies. Within such a type a property is All
   languages unless it is marked to vary: one value for every language, said so beside it. The
   file and the words that describe it, such as alternative text, are what usually vary; a credit,
   tags or a date usually do not. The design board shows it so (2026-12-18).
7. **Where each language's file goes.** In a transfer bundle nothing moves: each file stays at
   `media/<key>`, its store key, already its own for each language's upload, and its entry in
   `media.json` gains `culture`; an entry without one is the item's only file. In a site's content
   files the language goes in the file's name, beside the default and its `.ts`:
   `bottle-the-cove.jpg`, `bottle-the-cove.de-DE.jpg`, `bottle-the-cove.jpg.ts`; a type that does
   not vary is written as today.
8. **One language choice for Content, Media and Library** (2026-12-25): the picker leaves the
   content tree for the menu under Site, after the workspace selector with a divider between them.
   The tree, the list and the open item follow it in all three. Where a language makes no difference
   (Components, Translation, Workspaces) it says *All languages* and is disabled, so nothing beside
   it moves, and the language chosen is kept for the way back. It is not shown on a site with one
   language, and it shows with workspaces off. The default
   language is first in its list, tagged *Default*. The menu's order becomes Content, Media,
   Library, Components, Translation.
9. **The name field holds no second choice** (2026-12-25): it says *Languages* in place of the
   language's name, for pages, media and Library items. Its list says which languages the item has
   and opens two side by side; choosing one there changes the picker, which today it does not. In
   split view each side names its language.
10. **A shared field is tagged *All languages*** (2026-12-25) on pages and Library items too, where
    it says *Shared* today, as History already does.

The design board, seven screens, was approved 2026-12-25. It ships in 0.113.0, its build starting once 0.112.0 is out. The
context above was read before the move to Umbraco 19's client (story `277`): check it against the
code first.

## Acceptance criteria

- [x] The picker is in the menu under Site and nowhere else, one choice for Content, Media and
      Library: changing it in any of them, or in an item's *Languages* list, moves the trees, the
      lists and the open item. An item with no name in the language shows its default language's in
      brackets, in the media and Library trees as in the content tree, and media says *Not in* the
      language. (No command: which language a screen shows is the browser's own; `--culture` is
      the command line's.)
- [x] In Components, Translation and Workspaces the picker says *All languages* and is disabled;
      back in Content, Media or Library it is on the language chosen before.
- [x] Shared fields are tagged *All languages* wherever a type varies.
- [x] A media type, and its properties, declared to vary by language in their file are
      kept so through `schema check`, `generate`, a sync and an export; a member type that
      tries is refused, naming why.
- [x] An editor gives a media item a name and a file in each language, in the back office
      and with `crombolo media` commands (`--culture`). A save needs every mandatory
      language, and an upload creates them.
- [x] Each language's file is its own: replacing or clearing one language's file deletes
      only that file, and deleting or emptying the item deletes every language's.
- [x] An item is available in a language when it has a name in it. Pages render, in each
      language, the file, alt text and crops of that language, and leave out media not
      available in it (or fall back, per decision 3). Pickers, rich text images, block
      values and `site()` queries all behave alike.
- [x] The Delivery API's media endpoints take `Accept-Language`, answer 404 for an item
      not available in it, leave it out of lists and queries, and vary their caching by it.
      Pickers in content answers follow the request's language.
- [x] A user whose groups cannot edit a language cannot change its name, file or values,
      and what is stored for it is kept.
- [x] The back office's search and the Management API's find media by each language's name and text. (Site
      search is pages only and always has been, so it finds no media in any language.)
- [x] Protected media protects every language's file alike.
- [x] Content transfer, `site export|import`, `pull`, `pull --lazy-media` with `media
      fetch`, and the remote protocol carry every language's file.
- [x] Media that does not vary behaves, renders, is stored and is served as it does today,
      and an existing site upgrades with nothing to do.
- [x] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`: `media show`, `list` and `find` take `--culture` and say which languages
      an item is available in; `media update --culture` sets a language's name, alt text
      and values; `media import --culture` gives a language its file, on a new item
      or one there already, and a command takes one language's file away; `media export`
      and `media fetch` carry every language's.
- [x] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [x] Every case under Tests has a test, on SQLite and Postgres, and each one found on the way is
      added there; what a person does through the command line or between two sites is an
      integration test too. Closing the story names the test for each case.
- [x] Before anything is changed, tests pin how media behaves today in each place under "What
      assumes one file per item", and they pass unchanged at the end.
- [x] Unit tests on SQLite and Postgres, and the integration test for a lazy pull's media
      (`remote-deploy.integration.ts`) extended to a second language's file.
- [x] `docs/data-model.md`, `docs/delivery-api.md`, `docs/rendering.md` and
      `docs/features.md` say what varies and how.

## Tests

Asked for 2026-12-25: as many edge cases as can be thought of, since this changes how media works.
U is a unit test, I an integration test, B a browser test in CI.

**Which language is chosen**
- [x] U: nothing remembered, a remembered language, one remembered that has since been deleted, and
      storage that cannot be read: the default language where there is no other.
      *`media-language-backoffice`; storage that cannot be read is Umbraco's own to handle, not tested*
- [x] U: the picker for each place under Site: a choice in Content, Media and Library; disabled and
      *All languages* in Components, Translation and Workspaces, the choice kept; none on a site with
      one language; there with workspaces off, and for someone who may open one place alone.
      *`media-language-backoffice`; workspaces off is by reading alone*
- [x] U: the list's order, *Default* and *Read-only*, and both on one language.
      *`media-language-backoffice`*
- [x] B: German chosen in Media is German in Content and Library, in the tree, the list, the open
      item and its address, and after a reload; an item's *Languages* list moves the picker, and
      the picker moves the item.
      *seen working by hand; `browser/media-languages` covers what it can, in CI*
- [x] B: changing language with unsaved changes asks first; staying leaves the picker where it was.
      *seen working by hand; `browser/media-languages` covers what it can, in CI*
- [x] B: a link to an item in a language opens in it, whatever was remembered, and the picker agrees.
      *seen working by hand; `browser/media-languages` covers what it can, in CI*
- [x] B: split view keeps both sides when the picker changes, and closing one leaves the other's
      language chosen.
      *seen working by hand; `browser/media-languages` covers what it can, in CI*
- [x] U: a second language added, and the last but one deleted, while the back office is open.
      *`media-language-backoffice`; seen working live too*

**Names and availability**
- [x] U: an item in every language, in some, in the default alone, and in all but the default.
      *`media-language-names`*
- [x] U: a name with no file, a file with no name, an empty or blank name, the same name in two
      languages, and a name in brackets of its own.
      *`media-language-names`, `media-language-rendering`, `media-language-delivery`, `media-language-backoffice` (the brackets)*
- [x] U: an item that does not vary, and a folder, in every language; varying and not in one folder;
      a varying item inside a folder.
      *`media-language-names`, `media-one-file`*
- [x] U: lists, filters, sorting and pages of results by the name in the language, with items
      missing from it, and past one page.
      *`media-language-names`, `media-language-delivery`*

**Files**
- [x] U: a first upload makes every mandatory language and no other; an upload while a language that
      is not the default is chosen; several files at once, one of them refused.
      *`media-language-names`; several at once, one refused, is Umbraco's own upload, seen by hand and not tested*
- [x] U: replacing, clearing and removing one language's file leaves the others', in the store too;
      two languages uploading files of the same name; one store key held by two languages.
      *`media-language-files`*
- [x] U: a different kind of file in each language (a photo and a PDF), and each one's size,
      dimensions, extension, crops and focal point.
      *`media-language-files`, `media-language-rendering` (crops)*
- [x] U: a save that fails, or is refused for a missing mandatory language, deletes no file and
      leaves none behind; two people saving two languages at once keep both.
      *`media-language-files`, `media-language-names`*
- [x] U: the recycle bin, a restore, deleting for good, emptying the bin and copying, each with
      every language's files; a file a workspace or a copy still needs is kept (an earlier version's is not).
      *`media-language-files`, `media-language-changes`; media has no copy of its own, so two items holding one file stand for it*
- [x] U: each media store: on disk, S3 and Azure.
      *`media-language-stores` (S3, Azure); every other test is on disk*
- [x] U: found on the way: a workspace that replaces a file leaves the one Main shows, which a save
      there deleted until now. *`media-language-files`*
- [x] U: found on the way: a save that fails once it is saved, in what it tells others or by a lost
      connection, keeps its file. *`media-language-files`*
- [x] U: found on the way: a file held twice by one save, for two languages, is placed once.
      *`media-language-files`*

**A type or the languages change**
- [x] U: a type with items starts to vary: each item keeps its name, file, address and crops, in the
      default language; workspaces and earlier versions too.
      *`media-language-changes`*
- [x] U: a type stops varying: the default language's file is the item's; the others are kept, and
      are back if it varies again; an item with no file in the default language.
      *`media-language-changes`*
- [x] U: one property starts or stops varying alone, the file or another; a composition brings it.
      *`media-language-changes`; the composition, `media-language-definition`*
- [x] U: the fallback choice changed on a type with items reaches rendered pages at once.
      *`media-language-changes`, from its file and in the back office*
- [x] U: a language added; made mandatory with items lacking it; the default moved to another;
      a language deleted, whose names, values and files go and nobody else's.
      *`media-language-changes`*
- [x] U: varying by segment, and a member type varying, refused, naming why.
      *`media-language-definition`*
- [x] U: found on the way: `crombolo languages remove` is refused while media is in the language, and
      deletes the files kept in it otherwise. *`site-definitions-edit`*
- [x] U: found on the way: an item deleted while its type no longer varies takes the files kept for
      its languages; the shared file replaced meanwhile is not brought back. *`media-language-changes`*

**What a visitor sees**
- [x] U: for each of a media picker, several picked, a crop, a rich text image, a URL picker, a tree
      picker, a block, a block inside a block, `site()` and a typed template: in the language, missing
      and left out, missing and falling back, and not varying.
      *`media-language-rendering`, `media-one-file`*
- [x] U: falling back takes the default language's file, alternative text and crops together, never
      one from each; missing from the default too is left out.
      *`media-language-rendering`*
- [x] U: a required picker whose only item is left out; a list left empty; a gap in an ordered list.
      *`media-language-rendering`*
- [x] U: a shared picker on a page that varies, and a page that does not vary, on a site in several
      languages: which language its media is in.
      *`media-language-rendering`: in the language of the address asked for*
- [x] U: a kept page or fragment in one language is never served for another, and one language's
      new file refreshes it.
      *`media-language-rendering`, `media-language-delivery` (a held answer)*
- [x] U: protected media: each language's file refused alike, at its old address too.
      *`media-language-access`*
- [x] U: search in each language, a name found in its own language alone, and one cleared no longer
      found; where an item is used, whichever language shows it.
      *`media-language-access`*
- [x] U: found on the way: an item in the bin serves none of its languages' files.
      *`media-language-access`*

**The Delivery API**
- [x] U: `Accept-Language` missing, exact, in another case, `de` for `de-DE`, several with weights,
      `*`, one the site lacks, and one that is not a language.
      *`media-language-delivery`*
- [x] U: item by id and by path, lists, filters, totals and pages of results, 404 when left out,
      `cultures`, expanded pickers, and `Vary`; two languages asked in turn never share an answer.
      *`media-language-delivery`*
- [x] U: a site with no media that varies gives the same answers, byte for byte, as before.
      *`media-one-file`*
- [x] U: found on the way: an `ETag` held for one language is never a `304` for another.
      *`media-language-delivery`*

**Who may**
- [x] U: someone limited to German cannot change, clear or delete the English name, file or values,
      by the back office, the API, the command line or `--profile`; what they send of it is refused or
      kept as it was, as for pages.
      *`media-language-access`, `media-language-cli` (the command line and `--profile`)*
- [x] U: someone without *Fields every language shares* cannot change those; deleting an item that
      has languages they may not edit.
      *`media-language-access`*
- [x] U: found on the way: a language sent back as it was, by someone who may not edit it, is no
      change and is not refused. *`media-language-access`*

**Workspaces, scheduling and history**
- [x] U: a file changed for German in a workspace shows there alone, and merges without touching
      English; English changed in Main meanwhile is no conflict, German is.
      *`media-language-history`*
- [x] U: a workspace discarded removes its uploads and no others; a merge undone puts back each
      language's file.
      *`media-language-history`*
- [x] U: history says which language changed, and rolling one back leaves the others.
      *`media-language-history`*

**Moving between sites**
- [x] I: a round trip in every language, comparing each file's bytes: `site export` and `import`, a
      transfer bundle, `pull`, `pull --lazy-media` then `media fetch`, a deploy and a sealed file.
      *`media-language-bundles` (an export open and sealed, a package), `media-language-remote` (a pull, a push, media by reference), `media-language-changes-moved` (changes, staging), as unit tests; `remote-deploy.integration` (a lazy pull, and a deploy of each language's file)*
- [x] I: 0.112.0's bundle, export and site into this version, and a pull from a site still on it:
      one file, the default language's. This version to one on 0.112.0 refuses what varies, or says
      what it leaves out; it never drops a file in silence.
      *`media-language-bundles` and `media-language-remote`, with a bundle in the shape 0.112.0 writes and a site that answers as it does; 0.112.0 itself is tried by the release's `beside` jobs, with media that does not vary*
- [x] I: the other site lacks a language, has another default, or its type does not vary; one
      language's file missing or damaged on the way.
      *`media-language-bundles`, `media-language-changes-moved`, `media-fit`, as unit tests*
- [x] U: content files: `name.de-DE.jpg` read and written, a file name that already looks like that,
      `zh-Hant-TW`, a language the site lacks, a language's file with no default beside it, and one
      renamed or deleted between two syncs.
      *`media-language-content-files`*
- [x] I: each `crombolo media` command with `--culture`, without it, with a language that is not
      there and on a type that does not vary, here and with `--profile`, exit codes included.
      *`media-language-cli`, against a site folder and a hosted site, as a unit test*

**Upgrading**
- [x] I: a site from 0.112.0 with media in use upgrades with nothing to do: every address, file, page
      and answer as before, on SQLite and Postgres; a server on 0.112.0 beside it in the meantime
      loses nothing.
      *`media-language-upgrade`, `media-one-file` on SQLite; the release's own `beside` jobs try the rest*
- [x] U: a type that already said `variesByCulture` before this release, which was not refused: what
      its items hold is kept and shown.
      *`media-language-upgrade`*
- [x] U: found on the way: an item of such a type that was named in no language is the default
      language's. *`media-language-upgrade`*

## Implementation

Built in three stages, all done: the server, the back office, and moving between sites with the commands.

**Where the language goes**

- **Which language is shown** is decided in one place, `packages/core/src/media-languages.ts`:
  `mediaInCulture` answers an item as one language's whole view (name, file, facts, words and
  crops), falling back to the default's whole view or leaving the item out. `mediaViewOf` is for
  whoever looks after an item rather than visits: the default's, else the first there is.
- **What a save writes** is decided in `media-save.ts`: a language named in a save is written
  whole and the rest are left as they are; a blank name takes a language away; names for no
  language go to every mandatory one.
- **Storage:** names are in `document_culture_variation`, as a page's; values are rows by language.
  `content.file_url` is one file still, the default language's; `media_file` (migration 172) holds
  every file an item answers for, so any of them finds the item and its protection.
- **Files:** a replaced, cleared or deleted file goes only when `filesNotNeeded`
  (`media-access.ts`) finds nothing holding it: another item or page, another language, a language
  kept while its type does not vary, or an open workspace. A transaction that fails takes back what it
  placed (`MediaFileStore.whole`), unless something saved names it: a write may be in though its connection
  was lost. Once it has committed, nothing that fails after touches the file.
- **Rendering:** `MediaCache` keeps an item once and a view of it for each language. Pickers, rich
  text, URLs, blocks and `site()` ask it with the page's language; a page that does not vary, with
  the language of the address asked for.
- **Delivery API:** `negotiatedCulture` reads `Accept-Language`. `Vary: Accept-Language` is on media answers
  only where some media type varies.
- **Lists and trees** choose, sort and count names in SQL (`media-listing.ts`), by the same query as
  before where no media type varies.
- **Search:** the back office's index has an entry for each language an item is named in.
- **Changes:** a type starting or stopping to vary moves values as a page type's does, a language's
  own kept for its return (`language-setting.ts`). A deleted language takes its names, values and
  files (`media-language-removal.ts`).

**Moving between sites**

- **Formats:** a bundle is format 11, and a change format 3, only where it holds media in languages; otherwise 10 and
  2, as before, so an older site takes them. A site says 11 only where one of its media types varies, with the capability
  `media-languages`.
- **Fitting** (`media-fit.ts` in `core` and `transfer`) is one rule for imports, changes and staging: nothing that would
  lose a language is written. An import never takes a language away; a whole site's replacement does.
- **Content files:** `seed/media-files.ts` groups files by the language in their names.
- **Commands:** `media-library.ts` in the server answers them all, here and over the remote. A hosted site without
  `media-languages` is refused before anything is sent. `import` and `export` have no `--profile`, as before; there,
  `media update --culture --file` gives a language its file.
- **The live site's item** (`remote-published.ts`) says each language's name and file; its screen shows the default's.

**The back office** is Umbraco's own media parts, extended in the plugin with no change to the fork:
`docs/backoffice-hosting.md`, "Media by language".

**Deliberately unchanged**

- Media that does not vary, in storage, on pages, in answers and at its addresses.
- Replacing a file deletes it even where an earlier version names it, as before: rolled back that far, an
  item has its words and no file. (Decided 2026-12-25; the list of files kept is what an item, a workspace or
  another language still holds.)
- The bin and deleting ask nothing about languages, as for pages.
- A workspace's own site shows Main's media until the workspace is merged.
- Site search indexes pages, and no media.
- A language's name with no file falls back like a missing one; a type that leaves items out shows
  it by its name.
