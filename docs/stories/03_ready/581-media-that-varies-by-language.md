# 581 — Media that varies by language

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L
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

Open, to be asked one at a time before building:

1. **The editing UI.** Wait for Umbraco 20's client, a second client move after `277`, or
   build media's language switcher in our fork now, as a change kept on Umbraco's code.
2. **Segments.** Media that varies by segment as well as by language, as Umbraco does, or
   by language alone, since segments are inert here (`roadmap.md`, "Segments").
3. **A language with no file.** Following Umbraco, an item not available in a language is
   left out of pickers and rich text in that language, never shown in another language.
   Or fall back to the default language's file, which a site may prefer for photos with
   no text.

## Acceptance criteria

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
