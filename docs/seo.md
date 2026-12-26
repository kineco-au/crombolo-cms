# Search & sharing

How a page appears in search results and when it is shared, built into core. In
Umbraco this comes from a community package (SeoToolkit); here it ships with the
CMS and is on by default, because nearly every site needs it and the parts only
work together: the head tags, the sitemap and the editor's preview all read the
same fields through the same fallbacks.

What is included:

| Part | Where |
| --- | --- |
| Per-page fields: title, description, sharing image, preferred address, hide from search engines, hide from sitemap | the `seoFields` composition, shipped as a system content type |
| `<SeoHead>`: `<title>`, description, canonical, Open Graph, Twitter card, `hreflang` alternates, `noindex` | `@crombolo/render`, exported by `@crombolo/crombolo` |
| `/sitemap.xml` and `/robots.txt` | the server, before the renderer; with a published Product catalogue, `/sitemap.xml` is an index of `/sitemap-pages.xml` and `/sitemap-products-<n>.xml` ([commerce.md](commerce.md#a-page-for-every-product), story 570) |
| Site-wide defaults: site name, title suffix, sharing image, robots rules, indexable, sitemap on/off | `crombolo.config.ts`, overridable in Settings → SEO & sharing |
| A chosen page for addresses nothing answers, served with a 404 | `crombolo.config.ts`, overridable in Settings → Content settings → URLs |
| `umbracoUrlAlias`, `umbracoRedirect`, `umbracoNaviHide` | the published cache and navigation |
| The editor's view of how a page will look in search results | a workspace view on every page whose type composes `seoFields` |

Not included, deliberately: a script manager (a template slot does the job
without letting editors inject script), a site audit crawler, and AI-written
meta. An analytics tool is the one script Crombolo adds, and only one it knows:
a person chooses the tool and gives its site, and nobody pastes a script
([`analytics.md`](analytics.md)). Redirect management is the `simple-redirects` bundle
([`bundles.md`](bundles.md)).

## The `seoFields` composition

A site opts a type in by composing it:

```ts
import { pageType, seoFields } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Content Page',
  compositions: [seoFields],
  …
})
```

No file is needed for `seoFields` itself. Like the Folder, Image and File media
types ([`schema-as-code.md`](schema-as-code.md)) it is a **system type**:
shipped with the CMS, ensured at every boot by its fixed key, exempt from schema
retirement, not deletable, alias fixed.

Unlike them, a site may **extend** it. Adding a field in the backoffice writes
the site's own `seoFields` file, and a hand-written file with the same
alias and key does the same. What a site may not do is remove, re-alias or
retype a field the CMS ships with — `<SeoHead>` and the sitemap read those by
alias. The validator refuses such a file and names the field; the Management API
refuses the same change from the backoffice. Labels, descriptions, order and
culture variance may change. `crombolo types export` writes the file only once
it differs from what ships.

| Field | Alias | Data type |
| --- | --- | --- |
| Search title | `seoTitle` | `textstring` |
| Search description | `seoDescription` | `textarea` |
| Sharing image | `seoImage` | `imageMediaPicker` |
| Preferred address | `seoCanonical` | `textstring` |
| Hide from search engines | `seoNoindex` | `trueFalse` |
| Hide from sitemap | `seoSitemapHide` | `trueFalse` |

The fields ship **invariant**. A value is stored by its property's own variance,
not masked by the composing type's, so a culture-varying field on a type that does
not vary would split one page's value by language. A multilingual site turns
variance on in its own `seoFields` file, and the validator then requires every
type composing it to vary by culture as well.

## Fallbacks

`effectiveMeta(content, context, overrides)` is the one place they live. Each
value carries where it came from — `metadata`, `page`, `type`, `template`, `site`,
`name` or `none` — which is what the editor's view shows.

| Value | Order |
| --- | --- |
| Title | the page's `seoTitle` → its type's setting → the template's `title` → the page name; then the template's `titleSuffix`, else the site's (`null` from the template drops it) |
| Description | the page → its type → the template → omitted |
| Sharing image | the page → its type → the template → the site's default |
| Preferred address | the page → its type → the template → the page's own URL — never an alias |
| `noindex` | the site not indexable → the page → the template |

A template's `generateMetadata` (story 206) wins over all of these: a value set in
code is meant. Where it replaces a type's setting, the value says so (`over: 'type'`).

## Where a type's values come from

Story 317. A content type sets where its pages take their title, description,
sharing image and preferred address from when a page gives none, in an `seo`
object in its type's file:

```ts
seo: {
  title: '{heading} | {#site.name}',
  description: '{summary}',
  image: 'heroImage', // a media picker property, or a media item's key
  canonical: '',
},
```

- **A value** is fixed text, `{alias}` for a property of the page read as text in
  its culture, `{#key}` for a dictionary item's words in its culture, or a mix.
  `{{` and `}}` write a brace.
- **The page's own fields** take the same tokens: a `seoTitle` of `{heading} — offer`
  is that page's setting.
- **An empty value** is unset, and so is one whose tokens all read empty: the next
  source answers.
- **The validator** refuses an `{alias}` the type and its compositions don't have,
  and an image that isn't a media picker, naming the field.
- **The Search & sharing view** lets an administrator (the Settings section)
  change each value in place. Typing `{` offers the page's properties, and `{#`
  the dictionary. Saving asks:
  - **This page only:** the page's own field, saved as a draft and published with
    the page. The sharing image is picked in the page's fields instead.
  - **Every <type> page:** the type's `[seo]` table, written to its file and the
    database (`PUT <backoffice>/crombolo/api/seo/type`). Where the schema files
    are read-only, it is not offered: the view says the setting changes with a deploy.
  An editor sees the view read-only.
- **Other nodes** read a changed setting within ten seconds, as they do the site
  settings.
- **The view's preview** doesn't run the page's template, so it shows a value
  `generateMetadata` would replace as the type's. The page's head and the Delivery
  API say which wins.

A template supplies its fallbacks as props:

```tsx
import { type PageProps, SeoHead } from '@crombolo/crombolo'

export default function Layout(props: PageProps & { children?: Child }) {
  return (
    <html>
      <head>
        <SeoHead {...props} description={props.model.text('strapline')} />
      </head>
      …
```

When an app serves the site somewhere else, `seo.publicUrl` (or
`CROMBOLO_PUBLIC_URL`) names that address, and it replaces the request's origin
in preferred addresses, the sitemap, `robots.txt` and the backoffice preview —
never in anything the CMS itself answers, such as sign-in. The Delivery API hands
an app the same worked-out values with `seo=true`, and the sitemap as data
([`delivery-api.md`](delivery-api.md), "Search and sharing details"). Pages bound
to a hostname keep that hostname.

To make addresses absolute, `PageProps` carries `request` (`origin`, `url`), a
`urls` helper (`absolute`, `alternates`) and `seo`, the site-wide values. The
origin honours `X-Forwarded-Proto` and `X-Forwarded-Host`, so a site behind a
proxy writes the address visitors use.

Language versions are offered as `hreflang` only when a page has two or more with
an address, with the default language's as `x-default`.

What a page's head really says, and what is missing from it, is in Page tools' *Head* and in
`crombolo content inspect <page> --head` ([`rendering.md`](rendering.md#what-a-pages-head-says), story 807).

## Sitemap and robots

`/sitemap.xml` lists, for the requesting hostname, every published page that has
a template, has an address in the culture, is not hidden from the sitemap and is
not protected. A request on a hostname bound to a document lists that hostname's
pages; any other request lists the pages with no hostname. Each entry carries
`lastmod` and its language versions as `xhtml:link` alternates. Pages are in one
file. With a published Product catalogue, `/sitemap.xml` is an index of that file and
the product files, ten thousand products each (story 570); splitting pages past 50,000
is a follow-up.

`/robots.txt` is the configured rules plus the sitemap's address. A site that is
not indexable answers `Disallow: /` instead, serves no sitemap, and every page
gets `noindex` — the switch for a staging copy. Neither route exists on an `api`
node, which serves no public site.

## Site settings

Each setting resolves field by field: a value saved in Settings → SEO & sharing
(the not-found page in Content settings → URLs), then `seo` in `crombolo.config.ts` (or its environment variable), then
the default. Saved values are stored as JSON in `key_value` under
`Crombolo.Seo.Settings`; clearing one in the backoffice falls back to the config
again. A node trusts what it read for ten seconds, so a save on one node reaches
the others within that.

```ts
export default defineConfig({
  seo: {
    titleSuffix: ' | Acme',
    defaultImage: '/media/share.png',
    notFoundPage: [
      { document: '…', host: 'acme.dk' },
      { document: '…' },
    ],
  },
})
```

The settings and the preview are not part of the vendored contract, so they are
the framework's own endpoints at `<backoffice>/crombolo/api/seo/`: `settings`
(GET and PUT, Settings section) and `preview?document=&culture=` (GET, any
editor). The preview reads the last **saved** version, published or not.

Both the screen's routes and the command line read and save through
`readSeoSettings` and `saveSeoSettings` (`packages/server/src/seo.ts`), so they
share the same rules and refuse the same malformed values (story 360).

### From the command line

In a site folder, or on a hosted site with `--profile` and `--env` (story 852), with the
Settings section there:

- `crombolo seo show` lists each value and says where it comes from: "Saved
  here", "From the site's configuration" or "Default". The sharing image and the
  not-found page are named by their path and key, rules per hostname or language
  are listed as the configuration gives them, and the robots file follows in
  full. It also says when `pages.notFound` in the configuration chooses the page
  instead. `-o json` gives `{ where, effective, saved, sources }`, each source
  `saved`, `config` or `default`;
- `crombolo seo set <field> [<value>]` saves one, the field named as
  `crombolo.config.ts` names it, in any case or kebab-case (`site-name`,
  `robots-txt`). `indexable` and `sitemap` take on/off, yes/no or true/false;
  `defaultImage` a media item's path or key, kept as its key as the screen keeps
  it, or an address beginning with `/` or `http`; `notFoundPage` a page's path or
  key, used everywhere, replacing any rules per hostname or language, as the
  screen does; `robotsTxt` the rules, or `--file <path>`, read on this machine;
- `crombolo seo unset <field>` removes the saved value, so the configuration or
  the default applies again. With nothing saved it changes nothing.

Each begins with the site and environment it was on, `where` in JSON. `set` and `unset`
are audited as the screen's save is, on the site they change: category `settings`, action
`Save`, entity `SeoSettings`, the field as its key.

- **What travels between sites**, `siteName`, `titleSuffix`, `defaultImage`, `notFoundPage`
  and `holdingPage`, goes into a workspace with `--workspace <name>`, opened if there is none
  of that name. It is refused in Main where Main takes changes only from a workspace or a
  workflow covers settings, and refused altogether on a site whose content is locked.
- **What is the site's own**, `indexable`, `sitemap` and `robotsTxt`, is saved at once,
  whatever workspace is named, and on a locked site too.

One command sets one value, so it is never half done.

A hosted site takes a change from `CROMBOLO_REMOTE_ACCESS=content` up, and shows its values
from `read`. Opening a workspace there also needs the Content section. The routes are in
[remote-protocol.md](remote-protocol.md#search-settings-seo-settings-optional); the folder
and the server run the same code (`packages/server/src/seo-changes.ts`).

A value every copy of a site should start with belongs in `crombolo.config.ts`, which
travels with the code. A running site picks up a change made in its folder within ten
seconds, and one made with `--profile` at once on the server that took it.

## The not-found page

After route resolution, the alias finder and the redirect lookup have all failed,
the chosen page renders with status 404. With rules per hostname and language,
the most specific match wins: hostname and language, then either, then neither. A
page that fails to render leaves the plain `Not Found`, rather than a second
error.

`pages.notFound` in `crombolo.config.ts` names the page by path instead, and
wins when set. It also answers a page's own `notFound()`, with the message that
call gave ([`rendering.md`](rendering.md#status-pages), story 206).

## Reserved properties

These work on any type that declares them, as in Umbraco; none is part of
`seoFields`.

| Alias | Effect |
| --- | --- |
| `umbracoUrlAlias` | comma-separated extra addresses, relative to the site root or to the hostname that roots the page. Claimed after every real route, so an alias never takes an address a page already answers on; the canonical stays the real URL |
| `umbracoRedirect` | a content picker: the page answers `302` to the picked page's address, keeping the query string. One hop |
| `umbracoNaviHide` | `content.isVisible` is false, and `nav.children(page, { visibleOnly: true })` and `nav.root({ visibleOnly: true })` leave the page out. Plain `children()` is unchanged |
