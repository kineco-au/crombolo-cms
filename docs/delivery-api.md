# The Delivery API

Umbraco's Content Delivery API v2, at `/crombolo/delivery/api/v2/**` wherever
the back office is mounted, and at Umbraco's own `/umbraco/delivery/api/v2/**`
for Umbraco's headless clients, so a site can
be read headless — from a static-site build, an app or any framework — with the
same requests and the same JSON an Umbraco site answers. Story `050`.

`packages/api-delivery` holds it, over the published cache: every page answer is
read from memory, and media is paged by the database and read through the media
cache (story 197), so it is served by the nodes that render the site (`all` and `web`,
never `api`) and scales with them, not with the backoffice. The contract is
vendored as `packages/contracts/DeliveryApi.json` — Umbraco generates its spec at
runtime and commits none, so this is the integration suite's expected generic
contract at `release-18.2.0`: eight operations, content and media.
`bun run coverage:api` counts it in `docs/api-coverage.md` by sending each
operation to the handler.

The research behind every rule here, with Umbraco file references, is in
[`stories/05_completed/050-research/`](stories/05_completed/050-research/).

## Settings

On by default, serving the published pages anyone may see (story 348). A page a visitor
can open as HTML can be read as JSON too: no key, no setting, from any origin. Members-
only pages still need their member's token, drafts a preview token, and an unpublished
page is never served. `enabled: false`, or `CROMBOLO_DELIVERY_API=false`, turns it off.
Umbraco's `DeliveryApi:Enabled` is off by default; here a site does not have to ask for
what it already shows.

```ts
// crombolo.config.ts
export default defineConfig({
  deliveryApi: {
    enabled: true,
    publicAccess: true,          // false: every request needs the key
    apiKey: process.env.DELIVERY_KEY,
    disallowedContentTypeAliases: ['settings'],
    media: { enabled: true },
    cors: { allowedOrigins: ['https://app.example.com'] },
    preview: { url: 'https://app.example.com/preview?path={path}&token={token}' },
    memberAuthorization: {
      clientCredentialsFlow: {
        enabled: true,
        associatedMembers: [{ userName: 'shop', clientId: 'shop', clientSecret: process.env.SHOP_SECRET! }],
      },
      authorizationCodeFlow: {
        enabled: true,
        loginRedirectUrls: ['https://app.example.com/callback'],
        logoutRedirectUrls: ['https://app.example.com/'],
        loginPage: '/login',
      },
    },
  },
})
```

| Setting | Default | Environment |
| --- | --- | --- |
| `enabled` | `true` | `CROMBOLO_DELIVERY_API` (`false` turns it off) |
| `publicAccess` | `true` | `CROMBOLO_DELIVERY_API_PRIVATE=true` makes it `false`: every request needs the key |
| `apiKey` | none | `CROMBOLO_DELIVERY_API_KEY` |
| `allowedContentTypeAliases` / `disallowedContentTypeAliases` | none | — |
| `media.enabled`, `media.publicAccess` | `false`, `true` | `CROMBOLO_DELIVERY_API_MEDIA` |
| `cors.allowedOrigins` | any origin (`*`) while public; none while private | `CROMBOLO_DELIVERY_API_CORS_ORIGINS`, comma separated |
| `preview.url` | none | `CROMBOLO_DELIVERY_API_PREVIEW_URL` |
| `preview.urls` | none — per content type alias, winning over `url` | — |
| `preview.tokenMinutes` | `60` | `CROMBOLO_DELIVERY_API_PREVIEW_TOKEN_MINUTES` |
| `memberAuthorization.*` | both flows off | — |
| `memberAuthorization.timeoutMinutes` | `20` | — (Umbraco's `Global:TimeOut`) |

## Access

As Umbraco's `ApiAccessService`: content needs `enabled` and either
`publicAccess` or the exact `Api-Key` header; media needs `media.enabled` too and
both public flags, or the key. A refused request, including one to a disabled
API, is a **401 with an empty body**; so are 403 and 404. A `Preview: true`
request needs the key or a preview token, and reads drafts ("Preview" below).

## Preview

A `Preview: true` request reads every page as an editor last saved it, published
or not: a page never published, the newer draft of one that is, and the pickers
and blocks pointing at either. Story `053`.

- **Who may.** A request carrying the API key, as in Umbraco — for a server, since
  a key cannot be kept out of a browser — or a **preview token** in
  `Preview-Token`, for an app in the browser. Without either, `Preview: true` is a
  401, even on a public API. A token without `Preview: true` reads what is
  published, like any request.
- **A token** is issued by the backoffice's Preview button to the editor who
  pressed it, and lasts `preview.tokenMinutes`. It reads only what that editor may
  read in the backoffice — the Content section, their start nodes, Read on the
  page (`canReadDocumentAt`) — checked page by page: any other page is answered as
  if it were not there, and keeps only its route in a picker. Who the editor is
  is checked again on every request, so locking them out, unapproving them or a
  change of password (their security stamp) ends every token they hold. One issued in a
  workspace reads that workspace's drafts, while it is open and its editor may preview in it,
  and what the workspace has not changed as it would go live (story `827`). A token
  is signed, not stored (`packages/server/src/preview-tokens.ts`, its key in the
  database as `crombolo/previewTokenKey`).
- **What changes.** Item, items, path and query requests read the drafts.
  `item/preview-<key>` answers a page by key, Umbraco's preview address, only in
  preview. Members-only rules still apply; with a member's token as well, the app
  sees what that member would. Search stays published, because its index is;
  media has no drafts. A preview answer is `Cache-Control: no-store`.
- **The draft cache** is a second published cache over every page's latest saved
  version (`DocumentRepository.loadDrafts`), built on the first preview after a
  change and dropped whenever the published cache is, so a site nobody previews
  never holds it. A save on another node announces nothing, but always adds a
  version, so each preview request compares the newest version id
  (`latestContentVersionId`) with the one the cache was built at. Moves, sorts,
  deletes, publishes and restores announce themselves as content instructions.

### The Preview button

With `preview.url` set — or `preview.urls` for the page's content type alias —
the backoffice's Preview button opens the app in the preview window, with *Page tools*
beside it (story `827`, "Click to edit in an app" below). *Preview in app in a new tab*, in the
button's menu, opens the app on its own; Umbraco's own preview is there too. Without either
address, nothing changes: the manifest of both options (`plugin/app-preview/`,
`Crombolo.AppPreview`) is not served.

- **In the preview window,** provider `cromboloAppPreview`: `GET document/{id}/preview-url` answers
  the window's own address with `in=app`. Its frame asks for the page with that too, and is sent on
  (303, never kept, no referrer) to the app's address with a new token, for an editor in preview who may
  read the page's draft and nobody else.
- **In a tab,** provider `cromboloAppPreviewTab`: the app's address, `isExternal: true` and no preview
  cookie, with a new token on every click.
- **An app that cannot be shown there** opens in the window itself, in place of the back office's. The
  browser does not tell a page that its frame was refused, so the app is known by its script: nothing
  of the frame is seen until the script answers, and where a loaded page has not answered in two seconds,
  or none has loaded in twenty, the window goes to the app. That covers an app that refuses to be
  framed, one without the script, and one whose preview is not on in a frame.

The address fills `{path}` (the page's path, as its route's), `{id}`,
`{culture}` and `{token}`, each escaped:

```
https://app.example.com/preview?path={path}&token={token}
```

The app reads the token and sends it, with `Preview: true`, on every request
while it shows the preview. An address without a scheme and host is said at boot
and never used. A page whose type has no address answers a message the
backoffice shows instead of opening anything.

### Click to edit in an app

In the preview window, a click on a part of the app's page opens its field beside it, as on a page Crombolo
draws ([`rendering.md`](rendering.md#page-tools), story `827`). *Edit*, *Data* and *Head* are there; the tools
that look inside Crombolo's own drawing are not. Saving loads the app's page again, where it is.

**What the app adds** is one script from the CMS, while it shows a preview:

- Next.js: `<PageTools crombolo={crombolo} />` from `@crombolo/next-integration/components`, in the root layout. It
  renders nothing outside Draft Mode. `address` names the back office where the browser reaches it at another address
  than the app's server does.
- Another app: `placePageTools('https://cms.example.com')` from `@crombolo/delivery-client`, or
  `<script async src="https://cms.example.com/crombolo/page-tools.js"></script>`.

The address is the back office's own, as an editor opens it: the script answers no other.

**What the app must allow.** Name the back office's address and nothing wider:

| Where the app sends | It must have |
| --- | --- |
| `Content-Security-Policy` with `frame-ancestors` | `frame-ancestors 'self' https://cms.example.com` |
| `X-Frame-Options` | none in a preview: it cannot name another site, so use `frame-ancestors` |
| `Content-Security-Policy` with `script-src` | `https://cms.example.com` in it |

The back office frames the origins of `preview.url` and `preview.urls` alone, and who may frame Crombolo is unchanged.

**The app's preview cookies** are for a frame on another site: `SameSite=None; Secure; Partitioned`, which keeps them to that
frame, so the live site in another tab stays live. `previewHandler` sets them so; an app with a handler of its own does the
same, for Next's `__prerender_bypass` too. Chromium takes them, also with third-party cookies blocked. By their
documentation Firefox does from 141 and Safari from 26.2; an older Safari shows the live site in the frame, without the
script, so the preview opens in the window itself. An app that keeps its token in the tab, as the single-page one does, needs no
cookie.

**How a part is matched.** The script reads the page's words and pictures and looks up what the page's fields say:

- **The same words** as a field, whole, open it, also where a link splits them. A picture is known by its file's address,
  also through Next's image optimiser.
- **Words the app altered** open the block they are in, or else the page's editor.
- **The same words in two fields** are the nearest block's; where that is still unclear, the block's.
- **Another page's words,** or the settings' or a Library item's, offer to open that. It looks in what the page picks, the
  site's settings, the pages above it and those below, 200 in all, and what the app names. A page past those is not matched.
- **The app can name them** where a match is unclear: `data-crombolo-field="heading"` on an element, by the field's alias, and
  `data-crombolo-item="<id>"` round what a block, a Library item or another page draws, by its `id` in the API. On `html`, `body`
  or `main` the item is the page itself, for an app whose addresses are not the CMS's.
- **Never matched:** a field whose name says it holds a secret, a figure of three digits or fewer, and what the Delivery API leaves out.

**What each side may say.** The script does nothing unless it is framed by the back office it came from, and watches nothing
until that has answered. Each side checks the other's exact origin and window, and names the origin it speaks to. The app says
its path, its head, what it named and the number of the part clicked. Crombolo looks each up, for the person signed in
(`POST …/crombolo/api/preview/app-page`, kept nowhere), and shows words as text. The app is told the numbers and the words of
what that person may open alone, and no field's name.

`packages/server/src/app-page-script.ts` is the script, `app-page-tools.ts` what it is told, `packages/render/src/fields-said.ts`
what a page's fields say, and `packages/backoffice-host/plugin/app-preview-frame.js` whether the app is shown.

### A workspace's site

Both addresses answer a workspace's site exactly alike ([`workspaces.md`](workspaces.md)): on the
workspace's host, or with its link in the address, its `Crombolo-Workspace-Link` header or its
cookie, every read (pages, settings, the dictionary, analytics) is the workspace's, answered only
to a member or a link's holder, `private, no-store`, never indexed, with analytics every field
`null`. So `@crombolo/delivery-client` or a front end pointed at the workspace's host shows the
workspace. Anything else under the back office's path is never a workspace's. Until story `711`,
Crombolo's address answered Main there.

## Requests from another origin

An app served from another origin — `https://app.example.com` calling the CMS at
`https://cms.example.com` — can call the API from the browser. While the API is public,
any origin may by default (story 348): its public answers are what anyone can already
read, no credentials are allowed, and member and preview tokens travel in headers that a
page elsewhere cannot borrow. Listing origins in `cors.allowedOrigins`, in
`crombolo.config.ts` or `CROMBOLO_DELIVERY_API_CORS_ORIGINS`, narrows it to them; code
wins when both are set, and an empty list closes it. A private API allows none unless
listed. Story `051`; `packages/api-delivery/src/cors.ts`.

- An origin is a scheme and host, with a port if it has one and nothing after:
  `https://app.example.com`, `http://localhost:5173`. Anything else — no scheme,
  a path, a query — is said at boot and ignored. Origins compare without case.
- `*` lets any origin in, and is ignored, with a warning, while `publicAccess` is
  off: a private API is opened with a key, and a key must not be usable from any
  page on the web.
- A listed origin's request is answered with `Access-Control-Allow-Origin`
  naming it, on every answer — including the API's empty 401, 403 and 404, so
  the app can read the status. Every answer on these paths gets `Vary: Origin`.
  Credentials are never allowed: the key and member tokens travel in headers,
  never cookies.
- A pre-flight (`OPTIONS` with `Access-Control-Request-Method`) answers `204`.
  For a listed origin it allows `GET, HEAD` on content, media and search, `POST` as well
  on a form, `POST` on `token` and `revoke`, and `GET, POST` on `userinfo`, with the headers the
  API reads: `Accept-Language`, `Api-Key`, `Authorization`, `Content-Type`,
  `Crombolo-Workspace-Link`, `Preview`, `Preview-Token` and `Start-Item`, cached for ten minutes. Any other origin gets a
  bare `204`, which the browser treats as a refusal.
- `authorize` and `signout` have no CORS headers: an app navigates to them, it
  never `fetch`es them. The Management API and the backoffice stay same-origin.

## Output

Umbraco's shapes, camelCase, nulls written, dates ISO in UTC. A page:

```json
{
  "contentType": "page", "name": "Story",
  "createDate": "2026-10-15T09:12:44.123Z", "updateDate": "2026-10-15T10:00:00.000Z",
  "route": { "path": "/news/story", "queryString": null,
             "startItem": { "id": "…", "path": "home" } },
  "id": "…", "properties": { "title": "Story title" }, "cultures": {}
}
```

- `route.path` is relative to the page's root, whose own segment is
  `startItem.path`; the first root is `/`, another root `/<segment>` when the top
  level is hidden ([`rendering.md`](rendering.md), "URLs"). Paths follow this
  site's own URLs, so they have no trailing slash — Umbraco's
  `AddTrailingSlash = false`. A right-to-left culture keeps the page's segment first.
- `cultures` holds each culture's route; an invariant page has `{}`.
- Pickers are references — `properties` stays `{}` unless expanded. Media
  picker, multinode tree picker and multi URL picker are always arrays. Blocks
  and elements always carry their properties. A block given an alias on its
  page has `"alias"` beside `content` and `settings`, Crombolo's own (story 253). A
  Single Block is its one item, `{ content, settings }` as a list's are, or `null`
  (story 345). A block's `content` and `settings` are `{ contentType, id, properties }`,
  with no `name`, as Umbraco's are; a grid area is its `alias` and its spans from the data
  type, and `areaGridColumns` the block type's own or the grid's (story 456). A block whose
  element type varies by culture answers in the request's culture, and a block not
  exposed in it is left out. Rich text is a tree of elements
  ("Rich text", below). A member picker is `"(unsupported)"`, as in Umbraco.
  An empty property is `null`.
- Media answers `path` (names, lowercased, root down, with a trailing slash, as
  Umbraco builds it), `url`, `extension`, `width`, `height`, `bytes`,
  `focalPoint`, `crops`, and its properties other than the `umbraco*` ones.

`expand` and `fields` take v2's grammar — `properties[$all]`,
`properties[picker[properties[$all]]]`, `fields=properties[title]`. `$all`
expands one level; `fields` never expands. Bad syntax is a 400 problem naming it
(Umbraco answers 500).

### Blocks as Umbraco's

Our block output is compared, field by field and in field order, with Umbraco's for
the same content (story 456): `tests/fixtures/umbraco-delivery/` holds Umbraco's
Delivery API output written by hand from its documentation — a Block List, a Block
Grid with areas, spans and settings, rich text with blocks, blocks within blocks, a
Single Block, and a block that varies by culture read in English and in Danish — each
file citing the page it follows, and `tests/umbraco-delivery-golden.test.ts` compares
ours with it. Umbraco's documentation prints the list, grid and rich text examples
(the property expansion page, the same for 13 and 17); it prints none for nesting, a
Single Block or a varying block, so those three are derived from its documented item
shape and its own behaviour, and say so in their header.

The differences, each deliberate:

| Where | Umbraco | Crombolo | Why |
| --- | --- | --- | --- |
| Rich text | `{ markup, blocks }` by default; the tree with `RichTextOutputAsJson` | always the tree, `blocks` beside it | story 216, below: one form, no switch. Its `blocks` match Umbraco's |
| A block given an alias on its page | no such field | `"alias"` beside `content` and `settings` | story 253; only where a block has one |
| A segment | a block's values for the requested segment | the culture's, or the invariant ones | segments are not served ([Not built](#not-built)) |

Umbraco 13 has no Single Block and no block level variance (a block list varies only as
a whole there), so those files name 17 alone.

### Rich text

Every rich-text value is a tree, Umbraco's `RichTextOutputAsJson` form, always
on: there is no HTML form, no setting and no per-request switch (story `216`).
Rich text inside blocks and expanded items is the same tree, and an empty one is
`null`.

```json
{
  "tag": "#root", "attributes": {},
  "elements": [
    { "$type": "RichTextGenericElement", "tag": "p", "attributes": {}, "elements": [
      { "$type": "RichTextTextElement", "text": "Read ", "tag": "#text" },
      { "$type": "RichTextGenericElement", "tag": "a", "attributes": {
          "destinationId": "eed5fc6b-…", "destinationType": "article", "linkType": "Content",
          "route": { "path": "/news/story", "queryString": null, "startItem": { "id": "…", "path": "home" } }
        },
        "elements": [{ "$type": "RichTextTextElement", "text": "the story", "tag": "#text" }] }
    ] },
    { "$type": "RichTextGenericElement", "tag": "umb-rte-block", "attributes": { "content-id": "…" }, "elements": [] }
  ],
  "blocks": [{ "content": { "id": "…", "contentType": "quote", "properties": {} }, "settings": null }]
}
```

As Umbraco's `ApiRichTextElementParser` writes it:
- **`$type`** is on every element below the root, and not on the root.
- **Comments are dropped,** and so is text that is empty or only line breaks;
  whitespace between inline elements stays.
- **`data-*` attributes** lose their prefix, unless an attribute of that name is
  already there.
- **A link to a page** loses `href` and gains `destinationId`,
  `destinationType`, `linkType: "Content"` and its `route`, whose `queryString`
  holds any anchor or query the link had. **A link to media** has `href` set to
  the media's URL, with `destinationId`, `destinationType` and
  `linkType: "Media"`. A local link to something that is gone loses `href`.
- **An image from the media library** has `src` set to the media's URL, keeping
  its query (a crop or width), and loses `data-udi`.
- **A block** is `umb-rte-block` or `umb-rte-block-inline` with `content-id`,
  its entry in `blocks`.
- **Text and attribute values keep their entities** (`&amp;`, `&nbsp;`) as
  stored; `decodeEntities` in `@crombolo/delivery-client` turns them into
  characters.

The contract describes the tree as `RichTextRootElement`,
`RichTextGenericElement` and `RichTextTextElement`, added to Umbraco's
(`DELIVERY_CONTRACT_ADDITIONS` in `packages/contracts`). `@crombolo/delivery-client`
types it as `RichTextValue`, with `a`, `img` and the block tags' attributes
typed, and `walkRichText(tree, visitors)` folds it into whatever an app renders.

## Items and paths

- `item/{id}`, `item/{path}` and `items?id=…`: unknown or disallowed ids are
  omitted from `items`, duplicates once; one members-only item the caller cannot
  open answers 401 or 403 for the whole `items` request, as in Umbraco.
- A path resolves segment by segment, case-sensitively, ignoring trailing
  slashes; with the top level hidden, under any root, first match wins.
  `Start-Item` (a root's id or segment) resolves under that root; one that names
  no root is a 404 saying so.
- `Accept-Language` is used only when it is a single culture name; otherwise the
  default language. Domains are not consulted for the culture.

### Media by language

Story 581. A media item whose type varies by language answers in `Accept-Language`: its name,
address, file, crops, focal point and properties are that language's, and `cultures` names each
language it is in. The media endpoints read the header as HTTP does: several languages with
weights, `de` for `de-DE`, `*`, and the default language where none fits.

- **Missing from the language,** an item answers with the default language's name, file and words
  together, or, where its type leaves it out, `404` by id or path and nothing in a list, a filter or a `total`.
- **Pickers and rich text in a content answer** follow the content's language, by the same rule: an item
  left out is not in the list picked, and a rich text image has an empty source.
- **`Vary: Accept-Language`** is on media answers where some media type varies, and an `ETag` is of
  one language's answer.

Media that does not vary answers as it did.

## Queries

`GET content`: `fetch` (`ancestors:`, `children:`, `descendants:` an id or a
path; `children:00000000-…` is the roots; absent is everything, or the
Start-Item's descendants), `filter` (`contentType:`, `name:` — values OR, `!`
negates, filters AND — and `createDate`/`updateDate` with `:`, `>`, `>:`, `<`,
`<:`; an unparsable date is dropped), `sort` (`createDate`, `updateDate`, `level`,
`name`, `sortOrder`; ascending only when the direction starts with `asc`), `skip`
(0), `take` (10). An unknown option is Umbraco's 400 problem —
`Selector option not found`, `Filter option not found`, `Sort option not found`.
An unresolvable target is an empty page. Without a sort the order is the tree's.

`GET media`: `fetch=children:` is required (`/` for the roots, an id, or a path of
names), filters `mediaType:` and `name:`, and the last sort wins — Umbraco's own
media rules.

**Paged by the database** (story 197). The media library is not held in
memory, so a listing is two indexed queries over `node` (`MediaListingRepository`,
`server/src/delivery-media.ts`): a count of the parent's children that pass the
filters and the caller's access, and the page of their keys, in Umbraco's order
— `sort_order`, then the node id — after any `sort`. The items are then read
through the media cache, and their paths of names in one more query. `item` by
path walks the names a level at a time, in any case. Only the tables a filter
or sort reads are joined, and `ix_node_parent_sort` (migration 051) serves the
order, so a page near the end of a folder of a million files is a few
milliseconds. The documents are the same as when the tree was built in memory.
Access is decided in SQL from the rule above the folder, any child's own rule
and each item's own setting, so `total` counts only what the caller may read.

**Protected media** (story 196) follows the same rules as `/media/`
([`rendering.md`](rendering.md), "Protected media"), with a member's token as
their cookie. A protected item is left out of `media` and `media/items`, and
not counted, for a caller who cannot read it; `media/item` answers **401** to
a caller who is not signed in and **403** to a member not allowed, as for
pages. A media picker, or a multi-node tree picker naming media, in a page's
properties keeps only the item's `id` and `name` for such a caller. The rules
are read once per request (`MediaAccessRepository.allRules`): one per folder
given permissions, so few.

## Search

`GET search?term=…` is a Crombolo addition; Umbraco's Delivery API has no search.
It answers published pages matching every word of `term`, best first, as content
items with two more fields: `score`, and `excerpt`, which is HTML with each
matching word in `<mark>` and everything else escaped. `contentType` (repeatable)
keeps to those types. `tag=<property>=<value>` (repeatable) keeps to pages with that tag in
that Tags property: any of several for one property, and one for each property named. `from`
and `to` keep to pages last published in that range, a day alone taking in the whole day.
`count` (repeatable: `type`, a Tags property, or dates as `published:<from>..<to>`) adds `counts` to the answer, where the
site's search provider gives them; the built-in one answers 400. A tag that is not a pair and
a date that cannot be read answer 400 too. `skip` (0) and `take` (10, at most 100) page through; the
culture is `Accept-Language`. `total` counts only what the caller may open: a
members-only page is left out unless the bearer token's member may see it, and so are pages of a type
the API is set not to serve and those below a page that is not published (story `995`), from `counts` as
well. An empty `term` answers no items. Where search runs outside the database and is not answering, it is
503 with `Retry-After`, never kept by a cache. How the index works is in
[`search.md`](search.md#site-search-for-visitors).

## Caching

Answers carry `Cache-Control`, an `ETag` and, optionally, purge tags, as the
site's pages do: nothing is kept unless the site sets a lifetime, a list takes
the shortest of its pages', and an answer to a member's token or from a
non-public API is `private, no-store`. A preview stays `no-store`. Story `057`;
[`operations.md`](operations.md), "Behind a CDN".

## Typed apps

An app types the API's JSON from the site's own schema, and reads it with
`@crombolo/delivery-client`. Story `052`.

```sh
bunx crombolo generate --delivery --out ../app/src/cms-types.ts
# another repository: point at a checkout of the site
bunx crombolo generate --delivery --schema ../site/schema --out src/cms-types.ts
```

```ts
import { createDeliveryClient, isExpanded } from '@crombolo/delivery-client'
import type { DeliveryTypes } from './cms-types'

const cms = createDeliveryClient<DeliveryTypes>({ baseUrl: 'https://cms.example.com' })

const page = await cms.item('/news/story', { expand: 'properties[related]' })
if (page?.contentType === 'article') {
  page.properties.title            // string | null
  const related = page.properties.related
  if (related && isExpanded(related)) related.properties  // typed once expanded
}
```

**The generated file** (`packages/schema/src/generate-delivery.ts`) is read from
the site's definition files, as `crombolo generate` is, so it needs no running site. It holds
one properties interface per page type, element type and media type, with
compositions published, and `DeliveryTypes`, the map the client takes as its
generic. Running it again on an unchanged schema writes the same file. A page
type the API does not serve (`allowedContentTypeAliases` /
`disallowedContentTypeAliases`) is left out. Every property is `| null`, because
an empty value is written as `null`. Each editor is typed as "Output" above
describes it: a content picker as a page reference, the media picker as an array
with crops, blocks with the element types the data type allows (a Single Block as
one `ApiBlockListItem`), a multinode tree
picker narrowed by its start node and `filter`, a member picker as
`'(unsupported)'`, and the form picker as `ApiPickedForm`, a reference with the form's fields where it was
expanded ([Forms](#forms)). `forms` has what each form asks, by alias, as `sendForm` takes it: a choice is one
of its words, and only what is always asked must be there. A form that cannot be read refuses the command.

**References or expanded.** A picker's target carries its properties only when
`expand` names it, so references are typed with properties that may be empty,
and `isExpanded()` narrows one that came back expanded. Typing the answer from
the `expand` string itself was rejected as too fragile to keep right. A request
with `fields` types every property as possibly missing.

**The client** has `item`, `items`, `content` (queries), `mediaItem`,
`mediaItems`, `media`, `search`, `route`, `menu`, `sitemap` and `form`, with `checkForm` and `sendForm`
([Forms](#forms)). It sends `Api-Key`, `Accept-Language`,
`Start-Item` and a member's bearer token from its options, each overridable per
request; answers `undefined` for an item that is not there; and throws a
`DeliveryError` carrying the status and body for anything else refused. Story
208 added what an app framework needs:
- `preview`, which sends `Preview: true` and the editor's token;
- `seo: true` per request;
- `onAnswer`, which reports each answer's content keys (`contentKeysIn`), purge
  tags and ETag;
- `conditional`, a store of copies revalidated with `If-None-Match`
  (`memoryConditionalStore`). A member's and a preview's answers are never kept.

It has no dependencies and is published as built JavaScript with declarations,
as `@crombolo/next-integration` and `@crombolo/common` are, and every other crombolo package is not ([`packaging-and-upgrades.md`](packaging-and-upgrades.md),
"Releasing to npm").

## Search and sharing details

`seo=true` on any content answer — an item, items, a query, search, a route —
adds a `seo` object to each page, worked out by `effectiveMeta`, the function
`<SeoHead>` renders from, with the site's settings. Story `055`.

```json
"seo": {
  "title": "About us | Acme", "description": "Who we are.",
  "image": { "url": "https://www.acme.com/media/…/share.png", "width": 1200, "height": 630 },
  "canonical": "https://www.acme.com/about", "robots": "noindex",
  "alternates": [], "xDefault": null, "siteName": "Acme"
}
```

- It is what `<SeoHead {...props} />` writes for the page with no template
  fallbacks, tested side by side: a template's own `title` or `description`
  props have no equivalent here.
- The image carries a size when it is a media item — the page's own, or a site
  default given by key — and `null` sizes otherwise.
- Left out unless asked for, so default answers stay the size Umbraco's are.

**The sitemap as data.** `GET sitemap?host=…` answers `{ total, items }`, each
`{ id, url, lastmod, alternates }`, exactly the pages `/sitemap.xml` lists for
that hostname (members-only pages and hidden ones left out), so an app can serve
its own. A `404` when the site serves no sitemap or is not indexable.

**The public address.** A site an app serves sets `seo.publicUrl`
(`CROMBOLO_PUBLIC_URL`), such as `https://www.acme.com`; preferred addresses,
`/sitemap.xml`, `robots.txt`, this sitemap and the backoffice's search preview
then use it instead of the CMS's own host ([`seo.md`](seo.md)).

## Menus

`GET menus/{alias}` answers a menu built in the Library, in the request's
culture: `{ alias, items }`, each item `{ label, kind, id, url, route, target,
children }`. A page has its `route`, as a content item's; media and external
links have a `url`; a label has neither. A page the caller may not open, or of a
type the API does not serve, is left out with the items below it. A `404` when no
published menu has that alias. Story `141`; [`rendering.md`](rendering.md),
"Menus". `@crombolo/delivery-client` has it as `menu(alias)`.

## Dictionary

`GET dictionary` answers every dictionary item in the request's culture as one
map of key to text, `{ "ReadMore": "Read more", … }`. Each falls back through
the culture's fallback languages as a template's `dictionary()` does, and is
`''` where none has it. `?keys=ReadMore,Back` narrows it; a key with no item
answers `''`. Its purge tag is `crombolo-dictionary`. Story `058`;
`@crombolo/delivery-client` has it as `dictionary(keys?)`.

## The shop's listings

On a site naming a shop ([`commerce.md`](commerce.md)), `GET commerce/listing?collection=<handle>`
answers a collection's products and `GET commerce/search?q=<words>` the shop's own search,
each with the filters the shop offers and the address's choice marked, as a template's
`listing()` and `search()` read them: filter values by name (`?size=1-kg`), `sort`, `after`
for the next page, and `first` (1 to 100, 24 unless given). In the request's culture and its
market, never kept (`no-store`); a `404` for a collection the shop does not have, or a site
with no shop. Story `571`; `@crombolo/delivery-client` has them as `listing(handle, options)`
and `productSearch(words, options)`.

## The shop's cart

A front end built apart keeps the cart's id itself, in a cookie of its own, and the site
keeps nothing (story `576`, [`commerce.md`](commerce.md#the-cart)):

- `GET commerce/cart?id=<id>`: the cart, or a `404` once the shop has forgotten it (paid
  for, or expired).
- `POST commerce/cart/add` with `{ id?, lines: [{ variantId, quantity }] }`: starts a cart
  when `id` is left out or forgotten, so the answer's id is the one to keep.
- `POST commerce/cart/update` with `{ id, lines: [{ id, quantity }] }` (0 takes a line out),
  `commerce/cart/remove` with `{ id, lineIds }`, and `commerce/cart/discount` with
  `{ id, codes }`.

On a workspace's site, and for a `Preview: true` request (with the key or a preview token, as for a
page; `@crombolo/delivery-client` sends it on reads and changes alike), the cart's `checkoutUrl` is
Crombolo's own, which makes a temporary order in place of the shop's
([`commerce.md`](commerce.md#checking-out-off-the-live-site), story `738`). For a `Preview: true`
request, and one with a workspace's link in its header, that address carries a pass, used once
within 10 minutes, which lets the visitor's browser in to the order's page and nothing else
([`commerce.md`](commerce.md#from-an-app), story `756`): read the cart as its page is drawn, and
link to `checkoutUrl` as it is given.

A change answers `{ cart }`, `null` once the shop has forgotten it; a `400` for a body that
is not a change, and a `503` with `{ message }`, in words for the visitor, when the shop is
not answering. Every answer is `no-store`, in the request's culture and its market, and
needs the API key where the API is not public. The posts are allowed from the API's CORS
origins, so a single-page app calls them from the browser. `@crombolo/delivery-client` has
them as `cart.read`, `cart.add`, `cart.update`, `cart.remove` and `cart.discount`, a change
answering `{ ok: true, cart }` or `{ ok: false, status, message }`.

## Site settings

A content type marked `siteSettings: true` holds a site's settings: a phone
number, social links, a banner ([`schema-as-code.md`](schema-as-code.md)). Its
page is a direct child of the site's root and has no address: it is not routed,
and is left out of navigation, menus, the sitemap and search.

`GET settings` answers that page as a content item, `expand` and `fields`
included, with `route.path` `#`. The root is the `Start-Item`'s, else the one
the request's host serves, else the first; a `404` when that root has none.
`content/item/{id}` answers it by key as well. With two under one root the first
in the tree's order counts, and Settings → Health → Site → Site settings names
the other, and any settings page deeper in the tree, which no site reads. Story
`058`; `@crombolo/delivery-client` has it as `settings()`, typed by the site's
settings type from `crombolo generate --delivery`.

## Analytics

`GET analytics` answers the analytics tool a front end built apart places, so the tool and its ID
are set once, in Settings, Analytics (story `626`; [`analytics.md`](analytics.md#a-front-end-built-apart)):

```json
{ "tool": "plausible", "name": "Plausible", "id": "example.com",
  "script": "https://cms.example.com/crombolo/analytics/3f9c0a1b2d4e5f60.js", "consent": "banner" }
```

- **Which website:** the one `Start-Item` names, a root's id or segment, as for the other answers;
  without it, the site's tool, counting for every website not left out. A website left out, a
  site with no tool counting, and a workspace's site answer every field `null`. A `Start-Item`
  that names no root is a `404`.
- **What it holds:** the tool, its first ID (the site in Plausible, the measurement ID in Google Analytics), the script's absolute address
  on the CMS (`/crombolo/analytics/<hash>.js`, the script Crombolo's own pages load) and `banner`
  or `always`. Never a key, nor whether one is set.
- **Who may read it:** as content, `enabled` and either `publicAccess` or the `Api-Key`; a refusal
  is the empty `401`. Allowed from the API's CORS origins.
- **Not in a preview:** `Preview: true` answers every field `null`, `no-store`.
- **Kept** as the other answers are, under the purge tag `crombolo-analytics`. Its ETag is its
  body, never the published content's, since the setup changes without a publish.

`@crombolo/delivery-client` has it as `analytics({ startItem })`, with `placeAnalytics(client)` and
`countPage()` for a single-page app; `@crombolo/next-integration` as `crombolo.analytics()` and
`<Analytics>`.

## Forms

An app on another site draws a form itself from `GET forms/{key}`, by its key or alias, and sends it
to `POST forms/{key}`, which the form's action runs. Story `748`; `packages/api-delivery/src/forms.ts`,
`packages/server/src/app-forms.ts`.

```ts
const form = await cms.form('tableBookings')            // its fields, to draw
await cms.checkForm(form, answers, ['name', 'email'])   // some of them, for a form in steps
const sent = await cms.sendForm(form, answers)          // or a FormData
if (sent.ok) show(sent.message ?? 'Thank you')
else for (const { field, message } of sent.errors) showAt(field, message)
```

- **What it holds:** `id`, `alias` and `name`; `fields`, in order; and `submit`. A field has its `alias`,
  the kind of `input` (`text`, `textarea`, `email`, `number`, `date`, `checkbox`, `dropdown`, `radios`,
  `checkboxes`, `upload`, `password`), `caption`, `help`, whether it is `mandatory`, its messages,
  `regex`, `choices`, limits, `accept` and `condition`: what its type says, in the form's own words where
  it gives them ([`forms.md`](forms.md#a-forms-type-story-740)). The words and choices are the request's
  language's, a choice's source resolved. What is not said is left out.
- **A field an extension makes** (story `750`) has `extension` too: its `name`, `acme-forms/postcode`, what it `stores`,
  which `input` says as well, and its `settings`. The app draws an input of its own, and the extension checks what
  is posted. A form with one whose extension is off or gone is a 404.
- **Never** its action, `maxEntries`, `minimumSubmitSeconds` or which answers are sensitive; and, over a
  type editors also use, no property the form does not name.
- **No layout.** The button's words, the thank-you, steps, rows and placeholders are the app's.
- **Any form.** Whoever may read this API may fetch any form and send it, one shown only on a page that not
  everyone sees included. An action that is for some people checks who is asking, `await member()`.

**Sending one.** `submit` is `{ action, method, fields, honeypot, check }`. Post the answers to `action`
(absolute, on the CMS) as multipart or URL-encoded form data, with `fields` as they came and the field
`honeypot` names empty. Files go as multipart parts under their field's alias.

| Answer | |
| --- | --- |
| `200 { ok, entryId, message, redirectTo, intercepted }` | Each but `ok` only where there is one: the entry kept, what `entry.accept({ message, redirectTo })` says, and, off the live site, what was not done |
| `422 { ok, errors, message }` | What is wrong, `{ field, message }` each. A full form has a `message` and no errors |
| `403`, `404`, `429` | The signed field is missing, changed or another form's; the form is gone; too many posts. `detail` has the words |

- **It is a page's post.** The same checks, spam guards, cap and upload rules, and the same
  [action](forms.md#sending-a-form-to-its-action-story-742). One judged spam is answered `{ ok, entryId }`:
  it cannot have the action's `message` or `redirectTo`, which only the action's code gives.
- **One step at a time.** `check` names a field to post once for each field to check, by its alias, with
  every answer so far. It answers `{ ok: true }` or the 422, and stores nothing.
- **Who is asking** is the member token, `Authorization: Bearer …`, and never a cookie: a browser sends
  its cookies for any website that asks. Those that come with a post are left out before anything reads them,
  the action's `cookies` included, and one the action sets is not sent back.
- **From another origin,** the Delivery API's origins only ("Requests from another origin"). A post from
  another is refused with 403, as a browser sends a plain form's post without asking first. A server sends no
  `Origin`, and is let in as any read is.
- **`fields`** are signed for this form, when it was drawn, its language, and whether it was a preview's or a
  workspace's. A page's form is not taken here, nor an app's at `/crombolo/actions`.
- **Never kept** (`no-store`): the signature carries the moment the form was drawn, and a copy kept for an
  hour would let a robot past the timing guard.
- **In a preview,** drawn or sent with `Preview: true`, its action is a preview's: the entry is a
  temporary record and `intercepted` lists what was not done.
- **On a workspace's site** ("A workspace's site") the form is the workspace's, over its type, and its action
  is run there. Its post needs the same way in, such as the `Crombolo-Workspace-Link` header.
- **A form picker** is a reference, `{ id, alias, name }`; expanded (`expand=properties[signUp]`) it is the
  form as above, and the answer holding it is `no-store`.
- **An app hands a form no values,** as a page may (story `749`).

## Route lookup

`GET route?path=…&host=…` is a Crombolo addition: what the site would answer at
a visitor's address, so an app's router behaves as the rendered site does and
old links keep working. Story `054`. `path` is required; `host` defaults to the
request's own and picks the root and culture as the site's domains do — the
published cache's `resolve`, which the renderer uses.

| Answer | Status | Body |
| --- | --- | --- |
| A page | 200 | `{ kind: 'page', culture, item }`, `item` as `item/{path}` writes it |
| A redirect | 200 | `{ kind: 'redirect', location, statusCode, permanent }` |
| Nothing | 404 | `{ kind: 'notFound', item }`, `item` the site's not-found page or `null` |

- **In the site's order.** A page answers first, so a redirect never hides live
  content. A page whose `umbracoRedirect` names another is a `302`. Then the
  redirect rules, as `PublishedCache.redirect` tries them for the rendered site:
  rules from `crombolo.config.ts`, then the URL tracker's, then the ones
  administrators type in Settings (the `simple-redirects` bundle), all one table.
  Then the not-found page chosen in Settings → Content settings → URLs.
- A redirect answer is `no-store`, as the site's redirects are, so renaming a
  page back cannot strand anyone. A page answer is kept as its page is.
- Members-only pages answer `401` or `403`, as the item endpoints do. With
  `Preview: true` and a key or preview token, drafts answer as pages; redirects
  and the not-found page are always the published ones.
- `@crombolo/delivery-client` has it as `route(path, { host })`, which returns
  the answer for a `404` rather than throwing.

## Files

A File in the content tree (story 450, `docs/rendering.md`, "Files in the content
tree") is an item of type `fileItem`, listed and fetched as any item; a Folder
is one of type `fileFolder`, with no properties. A File's `body` property
describes it rather than holding it:

```json
{
  "path": "/docs/agents.md",
  "contentType": "text/markdown; charset=utf-8",
  "size": 1432,
  "url": "/umbraco/delivery/api/v2/file?path=%2Fdocs%2Fagents.md"
}
```

`size` is in bytes; a folder File's `body` is `null`.

`GET file?path=…&host=…`, a Crombolo addition, answers a File's bytes with its
content type, `nosniff`, and `Content-Security-Policy: sandbox` for HTML, SVG and
XML. `path` is its address, resolved as the site resolves it; anything that is not
a File with a body is `404`. The API key and Public Access apply as to the item:
a members-only File answers `401` or `403`. A public answer carries an ETag and
the lifetime a page of its type has; with `Preview: true` the draft's bytes
answer, never kept. An upload is read from the site's file store, and this route
and the File's own address are the only ways to it.

## Members-only pages

The nearest protected ancestor governs, as on the site: a member is let in by
user name or by a group, both in any case, and must be approved and not locked
out. The check is the site's own (`memberMayOpen` in `@crombolo/core`). An item endpoint answers **401** to a caller who is not signed in and
**403** to a member not allowed. A members-only page is **never listed** in a
query for a caller who cannot open it — Umbraco lists them when member sign-in
is off. An expanded reference to one keeps its route but not its properties.
The rules are read once per request (`PublicAccessRepository.allRules`).

## Member sign-in

Under `/crombolo/delivery/api/v1/security/member/` (Umbraco's
`/umbraco/delivery/api/v1/security/member/` answers too; still v1 in Umbraco 18.2),
whether or not the content API is on. `packages/server/src/delivery-members.ts`.

- **Client credentials**, for a server reading members-only content on its own
  account: `POST token` with `grant_type=client_credentials`,
  `client_id=umbraco-member-<id>` and its secret (form or HTTP Basic). An access
  token only, no refresh. Those members show as kind `Api` in the backoffice,
  derived from the config.
- **Authorization code with PKCE**, for an app a member signs in to: `GET
  authorize` with `client_id=umbraco-member`, a registered `redirect_uri`,
  `response_type=code`, an **S256** `code_challenge`, and `scope` of `openid`
  and `offline_access`. A member not signed in is sent to `loginPage` with a
  `returnUrl`, signs in through the site's member login, and returns; the app
  gets `?code=…&state=…&iss=…` and exchanges it at `token` with the verifier.
  Refresh tokens roll: each is spent on use.
- `signout` clears the member's site session **and ends their tokens**; a
  `post_logout_redirect_uri` must be registered. `revoke` ends one token;
  `userinfo` describes the member.

Tokens are random and opaque; only their SHA-256 is stored
(`delivery_member_token`, migration 037). An access token lasts a quarter of
`timeoutMinutes`, a refresh token all of it, a code five minutes. A token is
accepted from the `Authorization` header only — never `?access_token=` — and an
invalid or expired one counts as anonymous. It is checked against the member as
they are now, so locking a member out, unapproving, deleting or regrouping them
takes effect at once.

Errors follow Umbraco and OpenIddict: authorize and sign-out refuse with plain
`error:` / `error_description:` lines and never redirect; the token endpoint
answers JSON, `invalid_client` with 401.

A misconfigured flow — no or relative redirect URLs, no login page — is said at
boot, and the flow is off, as Umbraco turns it off.

## A Next.js front end

`crombolo init --template next` scaffolds an empty site with a Next.js App
Router app in `web/`. `--next` adds the same app to any template, and
`demo/harbourstone-next` is Harbourstone built that way. `bun run dev` starts
the CMS on `:8080` and the app on `:3000`. The CMS starts as `bun start` starts it, so
the first run adds the template's content and every run prints the sign-in; a change to
`crombolo.config.ts` takes a restart. Story 208;
`packages/next-integration`, `packages/cli/next-app`. Everything the package
offers, by entry point, is listed in [`next-integration.md`](next-integration.md).

`web/` is a TypeScript project of its own: the site's `tsconfig.json` leaves it out, and
the type check that `crombolo types check` and the server run leaves out any folder with
its own `tsconfig.json`, so the app is compiled only by its config.

```
my-site/
  crombolo.config.ts  server.ts  schema/  components/  content/ the CMS
  dev.ts               starts both, and makes the webhook that clears the app's cache
  web/                                                          the Next.js app
    lib/crombolo.ts      createCrombolo({ url, apiKey, cache: cache16 })
    proxy.ts             cromboloMiddleware(crombolo)
    app/[[...slug]]/page.tsx   every CMS address, generateMetadata included
    app/api/crombolo/…   preview, exit-preview, revalidate, sign-in, callback, sign-out, live
    app/media/[...path]/route.ts   media, with a member's token
```

**Reading pages.** `crombolo.page(path)` is the route lookup as a `Result`.
- **The answers:** a page is `Ok`; a redirect is `foundAt` (302),
  `movedPermanentlyTo` (301), `redirect` (307) or `permanentRedirect` (308); a
  miss is `notFound`; a members-only page is `unauthorized` or `forbidden`.
  This is 206's `Result`, copied into the package and kept identical by a test.
- **`resolvePage(path)`** ends the lookup with Next's own `redirect`,
  `permanentRedirect`, `notFound`, `unauthorized` or `forbidden`.
- **`metadata(item)`** is Next's `Metadata`, from the page's search and sharing
  details.
- **The rest:** `item`, `content`, `menu`, `search`, `form`, `checkForm`, `sendForm`, `sitemap` and
  `notFoundPage()`. The not-found page is `pages.notFound` when it is set, as
  the route lookup's is.

**Analytics.** `<Analytics crombolo={crombolo} />` in the root layout places the analytics
tool set up in Settings and counts each page the app moves to; nothing in Draft Mode
(story `626`, "Analytics" above).

**Caching** is hybrid:

| What is read | How it is kept |
| --- | --- |
| Public content | Kept in Next's cache, tagged with every content key the answer holds and the site's purge tags. The webhook clears exactly what holds a changed page and its ancestors, and any kept not-found, as a new page may answer one |
| `crombolo.fresh.*`, for a page rendered per request | Revalidated with `If-None-Match` against a kept copy on every call. A `304` reuses it. `revalidate: 'etag'` reads everything this way, for a site with no webhook |
| `await crombolo.member()`, and anything in Draft Mode | Never kept |

**The proxy** (`proxy.ts`; `middleware.ts` on Next.js 15) runs before a page:
- **Sessions.** It refreshes a member's session, since a page cannot set
  cookies.
- **Status.** It answers what a page can no longer change once Partial
  Prerendering has sent its status:
  - a CMS redirect keeps its exact status, 301 and 302 included;
  - a miss is rewritten to `app/crombolo/not-found` and answers 404;
  - a members-only page sends a visitor who is not signed in to sign-in.

  Each lookup is revalidated by ETag, so it is a `304` from the CMS.

**Preview.** `deliveryApi.preview.url` points the Preview button at
`/api/crombolo/preview`.
1. The handler checks the token with a route lookup, which answers 401 for a
   bad one.
2. It turns on Draft Mode and keeps the token in an http-only cookie, both `SameSite=None; Secure;
   Partitioned` outside development, for the preview window's frame ("Click to edit in an app" above).
   `<PageTools crombolo={crombolo} />` in the root layout lets a click there open its field.
3. Reads then send `Preview: true` with that token, and so does `crombolo.cart`, whose checkout
   makes a temporary order in place of the shop's ("The shop's cart" above, story 756).

**Revalidation.** A webhook posts Crombolo's payload (`--payload crombolo`,
[`webhooks.md`](webhooks.md)) to `/api/crombolo/revalidate`. A webhook is each
environment's own (story 708): `dev.ts` makes it locally once the CMS answers, and every
other environment makes its own with `crombolo webhooks new` (the command is in
`dev.ts`).
- Its `X-Crombolo-Secret` header is checked in constant time against
  `CROMBOLO_REVALIDATE_SECRET`.
- The item's and each ancestor's tags are cleared.
- In production, a front end on the same host or a private network needs
  `CROMBOLO_ALLOW_PRIVATE_ADDRESSES=true` on the CMS: a webhook
  sends to no private address otherwise ([`webhooks.md`](webhooks.md), "What a
  webhook may reach").

**Live reload** in development (story 214). `<CromboloLiveReload />` from
`@crombolo/next-integration/client`, in the root layout, refreshes the page's
server components when the CMS's content or schema changes, keeping client
state. Next.js already reloads the app's own code.
- It listens on `/api/crombolo/live` (`liveReloadHandler(crombolo)`). That
  route passes on the CMS's change stream, plus a `revalidated` event once the
  revalidate route has cleared what a webhook named, so the refresh after it
  shows the new content.
- Outside development the component renders nothing and the route answers 404.

**Members** sign in with PKCE through the CMS's member authorization.
- **Tokens:** the access and refresh tokens are sealed with AES-GCM under
  `CROMBOLO_NEXT_SECRET` (32 or more characters) in one http-only cookie.
- **Refresh:** the proxy refreshes them before they expire.
- **Sign-out:** it revokes the refresh token and ends the CMS session.
- **Media:** `/media/…` passes the member's token, so protected media reaches
  who may read it, `private, no-store`.

**Content.**
- `<RichText>` renders the tree: each tag as itself or through a component in
  `components`, a link to a page as a Next link to its route, and each block
  through the component for its element type in `blocks`.
- `<BlockList>`, `<BlockGrid>` and `<SingleBlock>` take a component per element
  type. An unknown block renders nothing, or a notice in Draft Mode.
- The image loader writes the CMS's imaging query, and `cromboloImage(media,
  { crop })` carries a crop or focal point.

**Settings.**

| Where | Setting | What it is |
| --- | --- | --- |
| CMS `.env` | `CROMBOLO_DELIVERY_API_KEY` | the API key the app reads with, for preview |
| CMS `.env` and `web/.env.local` | `CROMBOLO_REVALIDATE_SECRET` | the webhook's shared secret |
| `web/.env.local` | `CROMBOLO_URL` | the CMS's address |
| `web/.env.local` | `CROMBOLO_APP_URL` | the app's own address, for sign-in redirects |
| `web/.env.local` | `CROMBOLO_NEXT_SECRET` | seals members' sessions |
| `web/.env.local` | `CROMBOLO_HOST` | the hostname routes resolve for, when the CMS has several |

`init` writes them all, the secrets made fresh for each site.

**Keep a template per page type.** The sitemap, and so the pages built ahead,
and site search count only pages whose type has a template, as Umbraco does.
That holds even when the app renders them. Story `217` would lift that.

**Next.js 16 and 15.** The scaffold is for 16:
- `cacheComponents` and `partialPrefetching` on;
- `'use cache'` through `@crombolo/next-integration/cache-16`;
- `proxy.ts`.

A site on 15 needs four changes:
- import `cache15` from `./cache-15`;
- rename `proxy.ts` to `middleware.ts`;
- drop `cacheComponents` and `partialPrefetching`;
- keep TypeScript at 5, since Next.js 15 reads `next.config.ts` through
  TypeScript's JavaScript API, which TypeScript 7 has not got.

Next.js 15 tags a fetch before it runs, so there every answer is kept under the
site's tag and any change clears them all. `bun run smoke:next --next 15|16`
builds and runs a scaffolded app on either, as CI does.

**What a visit asks for, in the browser.** On 15, a page under `generateStaticParams`
is built ahead and may not read the request. That covers `searchParams`, cookies and
`crombolo.fresh`. One that does answers 500 with `DYNAMIC_SERVER_USAGE`, even inside
`<Suspense>`; 16's `cacheComponents` renders such a part per request instead. So the
Harbourstone asks for those parts from its own route handlers, in the browser, on
both majors (story `712`):
- the shop's listings for the address's filters, from `/api/shop`;
- the search's results, from `/api/search`;
- the contact form, drawn fresh for its token, from `/api/enquiry-form?path=`, which
  answers only a form a page places, and sends it on with `crombolo.sendForm`.

The rest of each page stays built ahead.

## A single-page app

`crombolo init --template demo/harbourstone-spa` makes Harbourstone with an app in `web/`
that runs entirely in the browser. Next.js builds it as static files (`output:
'export'`): one page, `index.html`, which reads whatever address it is opened at from
the site's APIs. Story 347; `sites/harbourstone-spa`.

```
my-site/
  crombolo.config.ts  schema/  content/          the CMS
  components/content-types/loginPage.tsx                 the one page the CMS still draws
  components/shared/appPage.tsx                          every other page: sent on to the app
  dev.ts  serve.ts  members.ts                   run both, serve the build, make Members members-only
  web/
    next.config.ts         output: 'export', CROMBOLO_URL written in at build
    components/app.tsx     the address, through the route lookup, to a page
    lib/cms.ts             createDeliveryClient: no key, a member's token, a preview token
    lib/cms-types.gen.ts   crombolo generate --delivery --out web/lib/cms-types.gen.ts
    lib/members.ts         sign-in with PKCE, refresh, sign-out
```

`bun run dev` runs the CMS on `:8080` and `next dev` on `:3001`, beside the
server-rendered Harbourstone on `:3000`. `cd web && bun run build` writes the app to
`web/out`, and `bun serve.ts` serves it as a static host would. In this repository,
`bun run site demo/harbourstone-spa` builds it, runs the CMS and serves the build.

**The config.** Nothing for reading: the API serves what the site publishes to any
origin, with no key (story 348), so no key is in the app.

```ts
const APP = process.env.CROMBOLO_APP_URL ?? 'http://localhost:3001'

export default defineConfig({
  deliveryApi: {
    preview: { url: `${APP}/preview?path={path}&token={token}` },
    memberAuthorization: {
      authorizationCodeFlow: {
        enabled: true,
        loginRedirectUrls: [`${APP}/signed-in`],
        logoutRedirectUrls: [`${APP}/`],
        loginPage: '/login',
      },
    },
  },
  seo: { publicUrl: APP },
})
```

The app's own setting is `CROMBOLO_URL`, the CMS's address, read when it is built.

**Analytics** (story `626`): `lib/analytics.ts` places the site's analytics script once,
with `placeAnalytics(cms)`, and calls `countPage()` each time the path changes; neither
while an editor previews ("Analytics" above).

**Routing is the app's.**
- Each address goes to `route(path)` ("Route lookup" above): a page is drawn by the
  component for its type, a redirect is followed, and a miss shows the app's own
  not-found, or the site's not-found page when it has one.
- A members-only page answers 401, and the app asks the visitor to sign in; 403 says the
  page is not open to their account.
- Links are followed with `history.pushState`, which Next's router follows, so Back,
  Forward and `usePathname` keep up and nothing is fetched but the page. `next/link`
  would ask the static host for each page's own files, which an export of one page
  has not got.

**The static host's fallback.** Every address that is not a file answers `index.html`
with a 200, and the app decides what it shows. On a CDN that is its single-page
fallback: on S3 and CloudFront the error document and a 404 to 200 rewrite to
`/index.html`, on Netlify `/* /index.html 200`, on nginx `try_files $uri /index.html`.
Files under `/_next/static/` never change name, so they can be kept for a year;
`index.html` should be revalidated.

**Members sign in from the browser,** with the authorization code flow and PKCE, as a
public client must ("Member sign-in" above).
1. The app keeps a random verifier and state in `sessionStorage` and sends the visitor to
   `authorize` with the verifier's S256 challenge.
2. The site sends a member who is not signed in to its `/login` page, the one the CMS
   draws, which signs them in on the site and goes back to `authorize`.
3. `/signed-in` checks the state and exchanges the code and verifier at `token`.
4. The access token is kept in memory and sent with each read; the refresh token is kept
   in `sessionStorage` for the tab, and renews the access token when it runs out or the
   page is opened again.
5. Sign-out revokes the refresh token, clears both, and goes to `signout`, which ends the
   member's session on the site and every token they hold, and back to the app.

Who may see a page belongs to the site and goes with no content file, so `members.ts`
makes the Members page members-only with the command line (`members groups new`,
`content access set`) once the site's content is in; `bun run dev` runs it.

**Preview.** The Preview button opens `/preview?path=…&token=…`. The app keeps the token
in `sessionStorage` for the tab, sends it as `Preview-Token` with `Preview: true` on every
read, and shows a bar to leave the preview. While it does, `placePageTools` lets a click in the
back office's preview window open its field ("Click to edit in an app" above).

**Search engines** get the one built page and nothing else until JavaScript runs; the
title is set once a page is read. A site that needs to be found is better served by the
server-rendered front end.

| | Server-rendered (`demo/harbourstone-next`) | Single-page (`demo/harbourstone-spa`) |
| --- | --- | --- |
| First paint | The page's HTML, from the server or its cache | The app, then the page once the browser has read it |
| Search engines | Every page as HTML, with its title and sharing tags | Only what runs JavaScript |
| Publishing | Shows once the webhook clears the app's cache | Shows at once, with nothing to rebuild |
| Hosting | A Node.js server for the app, beside the CMS | Static files on any host or CDN with a fallback |
| Members | A sealed session cookie only the app's server reads | Tokens in the tab: memory and `sessionStorage` |
| Preview | Draft Mode and a cookie, through the app's route handlers | The token in the address, then in the tab |
| What it costs | A server to run, scale and keep up; the API key and secrets it holds | Search, and the wait before each page; nothing to keep secret |

Choose the server-rendered app for a site people find by searching, and the single-page
app for one people sign in to, or one that must be hosted as files.

## Not built

`Accept-Segment`, and domain cultures in path resolution.
