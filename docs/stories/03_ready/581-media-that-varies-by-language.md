# 581 — Media that varies by language

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** XL · **Release:** 1.0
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

The design board, seven screens, was approved 2026-12-25. The build starts once 0.112.0 is out. The
context above was read before the move to Umbraco 19's client (story `277`): check it against the
code first.

## Acceptance criteria

- [ ] The picker is in the menu under Site and nowhere else, one choice for Content, Media and
      Library: changing it in any of them, or in an item's *Languages* list, moves the trees, the
      lists and the open item. An item with no name in the language shows its default language's in
      brackets, in the media and Library trees as in the content tree, and media says *Not in* the
      language. (No command: which language a screen shows is the browser's own; `--culture` is
      the command line's.)
- [ ] In Components, Translation and Workspaces the picker says *All languages* and is disabled;
      back in Content, Media or Library it is on the language chosen before.
- [ ] Shared fields are tagged *All languages* wherever a type varies.
- [ ] A media type, and its properties, declared to vary by language in their file are
      kept so through `schema check`, `generate`, a sync and an export; a member type that
      tries is refused, naming why.
- [ ] An editor gives a media item a name and a file in each language, in the back office
      and with `crombolo media` commands (`--culture`). A save needs every mandatory
      language, and an upload creates them.
- [ ] Each language's file is its own: replacing or clearing one language's file deletes
      only that file, and deleting or emptying the item deletes every language's.
- [ ] An item is available in a language when it has a name in it. Pages render, in each
      language, the file, alt text and crops of that language, and leave out media not
      available in it (or fall back, per decision 3). Pickers, rich text images, block
      values and `site()` queries all behave alike.
- [ ] The Delivery API's media endpoints take `Accept-Language`, answer 404 for an item
      not available in it, leave it out of lists and queries, and vary their caching by it.
      Pickers in content answers follow the request's language.
- [ ] A user whose groups cannot edit a language cannot change its name, file or values,
      and what is stored for it is kept.
- [ ] Back-office search and site search find media by each language's name and text.
- [ ] Protected media protects every language's file alike.
- [ ] Content transfer, `site export|import`, `pull`, `pull --lazy-media` with `media
      fetch`, and the remote protocol carry every language's file.
- [ ] Media that does not vary behaves, renders, is stored and is served as it does today,
      and an existing site upgrades with nothing to do.
- [ ] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`: `media show`, `list` and `find` take `--culture` and say which languages
      an item is available in; `media update --culture` sets a language's name, alt text
      and values; `media import --culture` gives a language its file, on a new item
      or one there already, and a command takes one language's file away; `media export`
      and `media fetch` carry every language's.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests on SQLite and Postgres, and the integration test for a lazy pull's media
      (`remote-deploy.integration.ts`) extended to a second language's file.
- [ ] `docs/data-model.md`, `docs/delivery-api.md`, `docs/rendering.md` and
      `docs/features.md` say what varies and how.
