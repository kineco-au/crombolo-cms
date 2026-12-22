# Writing components

A component is a function that takes props and returns markup. Templates and
the components they import are ordinary `.tsx` files under `components/`, written
in JSX the way a React component is, but rendered once, on the server, to HTML.
[`adding-a-page.md`](adding-a-page.md) walks through making a page;
this is the cookbook for what goes inside one.

Every example below is a real file. Together they make the page at the end, and
`tests/docs-components.test.ts` renders that page from the blocks in this
document, so they stay correct.

## A component, and its props

```tsx
// components/shared/badge.tsx
import type { Child } from '@crombolo/crombolo'

interface BadgeProps {
  tone?: 'info' | 'warning'
  children: Child
}

export function Badge({ tone = 'info', children }: BadgeProps) {
  return <span class={`badge badge--${tone}`}>{children}</span>
}
```

- **Props are typed like any function's.** Give the props an interface, and every
  `<Badge>` is checked against it: a missing `children`, or `tone="error"`, is a
  type error.
- **`Child` is anything that renders:** text, numbers, markup, an array of them,
  `null` or `false` for nothing, or a promise of any of those.
- **`class` or `className`, `for` or `htmlFor`.** Both spellings work; HTML's are
  shorter.
- **Text is escaped.** `{children}` cannot inject markup; see "Raw HTML" for when
  markup is what you have.

## Lists and conditions

```tsx
// components/shared/card-list.tsx
import type { PublishedContent } from '@crombolo/crombolo'
import { Badge } from './badge.tsx'

const WEEK = 7 * 24 * 60 * 60 * 1000

export function CardList({ pages }: { pages: PublishedContent[] }) {
  if (pages.length === 0) return <p>Nothing here yet.</p>
  return (
    <ul class="cards">
      {pages.map((page) => (
        <li>
          <a href={page.url}>{page.name}</a>
          {Date.now() - page.updateDate.getTime() < WEEK && <Badge>New</Badge>}
        </li>
      ))}
    </ul>
  )
}
```

A list is an array: `map` over the items. `false`, `null` and `undefined` render as
nothing, so `condition && <Element />` shows the element only when the condition
holds. There is no `key` to give a list item; it is accepted and ignored.

## A module

Code that several components share and that draws nothing goes in a plain `.ts` file beside them:
a list of values, a date format, a small calculation. In the back office it is **Module** in
Settings' create menu, or the `components/` folder on disk, and it is imported as any file is:

```tsx
import { formatDate } from '../shared/dates.ts'
```

A module is listed, edited, renamed and carried in a bundle as a component is, and changing one
rebuilds the views. It is never a template, a block or something to place on a page, and it has
no Insert menu, which writes markup.

## Styles and SVG

```tsx
// components/shared/hero.tsx
import type { Child } from '@crombolo/crombolo'

export function Hero({ image, children }: { image?: string; children: Child }) {
  return (
    <section
      class="hero"
      style={{
        backgroundImage: image ? `url(${image})` : undefined,
        minHeight: 320,
        '--hero-gap': '2rem',
      }}
    >
      {children}
    </section>
  )
}
```

```tsx
// components/shared/arrow-icon.tsx
export function ArrowIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden={true}>
      <path
        d="M3 8h10M9 4l4 4-4 4"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
```

- **A `style` object is CSS.** `minHeight: 320` is `min-height:320px`: a number
  gets `px` where React would add it, and not on unitless properties like
  `opacity` or `zIndex`. A property set to `undefined` or `null` is left out.
  Custom properties (`--hero-gap`) are written as they are. A plain string works
  too: `style="color: red"`.
- **SVG attributes are written in camelCase** and come out as SVG spells them:
  `strokeWidth` is `stroke-width`.
- **`aria-*` and `data-*` take booleans** and write them as `"true"` and `"false"`.

## Raw HTML

Rich text is stored as HTML, so it is written out as HTML, not escaped:

```tsx
<div>{model.html('body')}</div>
<div setInnerHTML={{ __html: markdownToHtml(model.text('notes')), dangerously: true }} />
<div dangerouslySetInnerHTML={{ __html: markupFromElsewhere }} />
```

`model.html()` is the short way for a property. `setInnerHTML` escapes unless
told `dangerously: true`, so forgetting the flag fails safe. React's
`dangerouslySetInnerHTML` is accepted as React writes it, verbatim. Never pass a
visitor's input to either.

## Forms, and ids

```tsx
// components/shared/newsletter-form.tsx
import { useId } from '@crombolo/crombolo'

export function NewsletterForm({ topics }: { topics: string[] }) {
  const email = useId()
  const topic = useId()
  const notes = useId()
  return (
    <form method="post" action="/newsletter">
      <label for={email}>Email</label>
      <input id={email} name="email" type="email" required />

      <label for={topic}>Topic</label>
      <select id={topic} name="topic" defaultValue={topics[0]}>
        {topics.map((name) => (
          <option value={name}>{name}</option>
        ))}
      </select>

      <label for={notes}>Notes</label>
      <textarea id={notes} name="notes" rows={3} defaultValue="" />

      <label>
        <input type="checkbox" name="updates" defaultChecked /> Send me updates
      </label>
      <button type="submit">Subscribe</button>
    </form>
  )
}
```

- **`useId()` gives an id unique within the page**, so two of these forms on one
  page do not share their labels' targets.
- **React's form props work.** `defaultValue` and `defaultChecked` are an input's
  `value` and `checked`; a `<textarea>`'s value is its text; a `<select>`'s
  `value` or `defaultValue` marks the matching `<option>` selected (a list, for
  `multiple`). The select can see only options written directly inside it, or
  inside an `<optgroup>`: one returned by another component has been written
  already, so put `selected` on it instead.
- A form built in the backoffice's form designer is rendered with
  [`<Form>`](forms.md) rather than by hand. Its markup is its own component,
  `components/forms/<alias>.tsx`, typed from the form's file: `{fields.email}`
  places a field, and its `label`, `input` and `error` place it in parts
  ([`forms.md`](forms.md), "A form's component").
- **A form that posts to the site's own code** posts to a server action: a function
  exported from a module under `components/actions/`, imported by its relative path and
  given as `<form action={newsletter.join}>`. It changes with the views that use it, keeps
  nothing between calls, and starts nothing as it loads ([`rendering.md`](rendering.md),
  "Server actions").

## Blocks

A Block List or Block Grid property is rendered with `<Blocks>`, and each block
with its own component, the file of its element type's alias under
`components/content-types/`:

```tsx
// components/content-types/landingPage.tsx
import { Blocks, type PageProps } from '@crombolo/crombolo'
import type { landingPage } from './landingPage.type.ts'

export default function LandingPage({ model }: PageProps<typeof landingPage>) {
  return (
    <main>
      <Blocks items={model.value('sections')} />
    </main>
  )
}
```

```tsx
// components/content-types/quote.tsx
// `crombolo components new --block quote` writes this.
import type { BlockProps } from '@crombolo/crombolo'
import type { quote } from './quote.type.ts'

export default function QuoteBlock({ content, settings }: BlockProps<typeof quote>) {
  return <blockquote>{content.text('said')}</blockquote>
}
```

- **A new kind of block** is one new file: every template that renders that
  property with `<Blocks>` picks it up.
- **To render a type differently in one place,** pass `components={{ quote:
  PullQuote }}`.
- **One block by name:** a block can be given an alias on the page, in the back
  office or a content file. `model.value('sections').byAlias('hero')` finds it,
  and each item's `alias` says it (null for none).
- **A block with no component** shows nothing to visitors, and in preview a
  note naming the file to create.
- **In a grid,** a block's areas arrive as `children`: put `{children}` where
  they belong. The grid's markup is Umbraco's, so its block-grid stylesheet
  applies ([`rendering.md`](rendering.md#blocks)).

## A gap in a template

When a template depends on something this site does not have, such as a call to
a service or a component from a package, mark the place with `<Gap>` instead of
deleting the part or leaving it broken:

```tsx
import { Gap, type PageProps } from '@crombolo/crombolo'

export default function Product({ model }: PageProps) {
  return (
    <main>
      <h1>{model.text('title')}</h1>
      <Gap reason="The shop has not moved yet" was="Commerce.Basket()">
        <p>Call us to order.</p>
      </Gap>
    </main>
  )
}
```

- **Visitors** see its children, or nothing when it has none. The page carries no
  trace of the `Gap`.
- **An editor's preview** shows a grey box where it sits, sized by its children,
  or 96px high with none:

  ```text
  ┌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┐
  ╎ Missing: The shop has not moved yet   ╎
  ╎ Was: Commerce.Basket()                ╎
  ╎ Visitors don't see this box.          ╎
  ╎ Call us to order.                     ╎
  └╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┘
  ```

- **`reason` is required;** `was` names what used to be there, when there is
  something to name.
- **The work left is a command away.** `crombolo components gaps` lists every gap
  with its file, line, reason and `was`, and `crombolo components check` lists
  them too. A reason worked out in code shows as `(set in code)`, so write
  it as a string.
- **A gap is never an error.** A site with gaps checks, builds and serves.
- **A `'use client'` file cannot use it,** as `@crombolo/crombolo` runs only on the
  server. Put the `Gap` in the template, around or in place of the island.

## Async components

A component can wait for something: another service, a file, a slow query.

```tsx
// components/shared/upcoming-events.tsx
import { usePage } from '@crombolo/crombolo'

interface UpcomingEvent {
  title: string
  startsAt: string
}

export async function UpcomingEvents({ feedUrl }: { feedUrl: string }) {
  const { signal } = usePage()
  let events: UpcomingEvent[] | undefined
  try {
    const response = await fetch(feedUrl, { signal })
    events = response.ok ? ((await response.json()) as UpcomingEvent[]) : undefined
  } catch (error) {
    if (signal.aborted) throw error
  }
  if (!events) return <p>Upcoming events can't be shown right now.</p>
  return (
    <ol class="events">
      {events.map((event) => (
        <li>
          <time datetime={event.startsAt}>{event.startsAt.slice(0, 10)}</time> {event.title}
        </li>
      ))}
    </ol>
  )
}
```

- **The page waits for it** before anything is sent. Async components side by
  side start together; to wait for two things inside one, start both and
  `await Promise.all([...])`.
- **Pass `signal` to what you wait on.** It aborts when the page runs out of time
  (10 seconds by default) or the visitor leaves. `usePage()` hands it to any
  component without it being passed down.
- **Decide what a failure looks like.** An error a component throws fails the
  page. Catch the ones that should leave the rest of the page standing, and let an
  abort through.

## Searching the site

`search()` finds the site's published pages by what they say, best match first.
It's what a search results page is written with:

```tsx
// components/content-types/searchPage.tsx
import { type PageProps, search } from '@crombolo/crombolo'

export default async function SearchPage({ request }: PageProps) {
  const query = new URL(request.url).searchParams.get('q') ?? ''
  const results = query ? await search(query, { take: 10 }) : { total: 0, items: [] }
  return (
    <ol>
      {results.items.map((item) => (
        <li>
          <a href={item.url}>{item.name}</a>
          <p>{item.excerpt.map((s) => (s.match ? <mark>{s.text}</mark> : s.text))}</p>
        </li>
      ))}
    </ol>
  )
}
```

- **Options:** `culture` (the page's own by default), `types` (content type
  aliases), `skip` and `take` (10, at most 100).
- **Filters:** `tags`, by the alias of a Tags property (`{ topics: ['Ferries'] }`): a page has
  one of the tags given for each. `from` and `to`, dates or their text: when the page was last
  published. A blank value narrows nothing, so a form's values can be passed as they come; a
  date that cannot be read finds nothing. `counts` (`type`, a Tags property, or dates as
  `published:2026-01-01..2026-06-30`) needs a search provider that gives them
  ([`search.md`](search.md#typesense)).
- **Each item** is the published page as `content`, with its `url`, `name`,
  `score`, and an `excerpt`: the text around the words searched for, in
  segments, with `match` set on each word that matched. Render the segments as
  above, rather than as HTML.
- **`unavailable`** is `true` when search could not be answered, with no items: say so, rather than
  that nothing was found. It happens only where search runs outside the database.
- **`total`** counts every match the person searching may open, for paging.
- **Members-only pages** are left out unless the signed-in member may open
  them.

What is searchable, and how much each property counts, is set in the schema
(`site-search`, [`schema-as-code.md`](schema-as-code.md)). The starter template's
`content-types/searchPage.tsx` is a complete results page, with paging.

## Context: values without props

Any component can read the page being rendered with `usePage()`, and a template's
own values can be handed down with a context:

```tsx
// components/shared/breadcrumbs.tsx
import { usePage } from '@crombolo/crombolo'

export function Breadcrumbs() {
  const { model, nav } = usePage()
  const trail = nav.ancestors(model).reverse()
  if (trail.length === 0) return null
  return (
    <nav aria-label="Breadcrumbs">
      {trail.map((page) => (
        <a href={page.url}>{page.name}</a>
      ))}
      <span aria-current="page">{model.name}</span>
    </nav>
  )
}
```

```tsx
// components/shared/theme.tsx
import { type Child, createContext, useContext } from '@crombolo/crombolo'

export const Theme = createContext<'light' | 'dark'>('light')

export function Panel({ children }: { children: Child }) {
  return <div class={`panel panel--${useContext(Theme)}`}>{children}</div>
}
```

A provider sets the value for what it renders, and **takes its children as a
function**:

```tsx
<Theme.Provider value="dark">
  {() => <Panel>Dark, without a prop.</Panel>}
</Theme.Provider>
```

React renders the tree after building it, so a provider there runs before its
children. This runtime renders as it goes, so `<Panel>` written plainly would
render before the provider had set its value; the function holds it back.
Plain children are a type error. [`rendering.md`](rendering.md), "Context",
has the detail.

## A layout

```tsx
// components/shared/layout.tsx
import { asset, type Child, SeoHead, usePage } from '@crombolo/crombolo'
import { Breadcrumbs } from './breadcrumbs.tsx'
import { Theme } from './theme.tsx'

interface LayoutProps {
  theme?: 'light' | 'dark'
  children: () => Child
}

export function Layout({ theme = 'light', children }: LayoutProps) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <SeoHead {...usePage()} />
        <link rel="stylesheet" href={asset('/css/site.css')} />
        <link rel="icon" href={asset('/favicon.ico')} />
      </head>
      <body class={`theme-${theme}`}>
        <Breadcrumbs />
        <Theme.Provider value={theme}>{children}</Theme.Provider>
      </body>
    </html>
  )
}
```

The layout is a component the page imports. It takes its children as a function
because it provides a context to them, as any provider must. A page that starts
with `<html>` gets `<!DOCTYPE html>` in front of it. A template can instead name
its layout with `export const layout = 'shared/site'`; that layout renders
around the finished page, so it cannot provide a context to it.

## The page

```tsx
// components/content-types/showcasePage.tsx
import type { PageProps } from '@crombolo/crombolo'
import { ArrowIcon } from '../shared/arrow-icon.tsx'
import { CardList } from '../shared/card-list.tsx'
import { Hero } from '../shared/hero.tsx'
import { Layout } from '../shared/layout.tsx'
import { NewsletterForm } from '../shared/newsletter-form.tsx'
import { Panel } from '../shared/theme.tsx'
import { UpcomingEvents } from '../shared/upcoming-events.tsx'
import type { showcasePage } from './showcasePage.type.ts'

export default function ShowcasePage({ model, nav }: PageProps<typeof showcasePage>) {
  return (
    <Layout theme="dark">
      {() => (
        <main>
          <Hero>
            <h1>{model.value('title')}</h1>
            <a href="#events">
              Upcoming events <ArrowIcon />
            </a>
          </Hero>
          <Panel>{model.html('body')}</Panel>
          <CardList pages={nav.children(model)} />
          <section id="events">
            <UpcomingEvents feedUrl={model.text('feedUrl')} />
          </section>
          <NewsletterForm topics={['News', 'Events']} />
        </main>
      )}
    </Layout>
  )
}
```

`PageProps<typeof showcasePage>` types the page from its type's file, so `model.value('title')` is a `string` and a misspelt alias
is a type error.

## An extension's components

An installed extension may bring components of its own (story 312). They stay in
its package and render in its own process, never in the site's: the page, its
layouts and the site's own components render here, and only the extension's
component crosses.

- **As a page's template:** a page type the extension brings is drawn by the
  component it offers under the type's name (story 498); the site's own
  `components/content-types/<alias>.tsx` wins over it. The page renders inside the site layout chosen
  for it when it was installed: its `layout` setting, changed in Bundles →
  Installed or locked in `crombolo.config.ts`. With none, the page renders on its
  own.
- **In a site component:** `<Extension use="<id>/<component>" />` puts one in
  place. It is given the page's props and these, and its children render here
  first and go to it as HTML.

```tsx
import { Extension } from '@crombolo/crombolo'

export default function Page() {
  return (
    <main>
      <Extension use="brochures/card" heading="This season">
        <p>Our pick of the range.</p>
      </Extension>
    </main>
  )
}
```

- **As a block:** the template an extension offers under an element type's name, from
  its own `components/content-types/`, renders that type's blocks where the site has none
  of its own (story 520).
- **The site's own wins:** a component in the site's `components/` with the same
  path is used instead.
- **It reads the page live,** over the channel: `model`, `nav`, `media()`,
  `menu()`. Each read is a call to the site, so an extension's component awaits
  what it reads, and a value put straight into its markup may be a promise.
- **It renders nothing** where the extension is not granted `templates`, or its
  render fails or takes too long. The page still renders, and the site's log says
  why. A page with a signed-in member and an extension's component is not shared
  between visitors.
- **It carries no browser code:** an extension's component using islands,
  `'use client'` or deferred parts is refused when the extension starts.

## Server code, coming from Next.js

A page can read the request, load data as the visitor and end early with a
redirect or a refusal, with the App Router's names (story 206;
[`rendering.md`](rendering.md), "Server code"):

```tsx
import { cookies } from '@crombolo/crombolo/headers'
import { notFound, redirect } from '@crombolo/crombolo/navigation'
import { site } from '@crombolo/crombolo/server'

export async function generateMetadata({ searchParams }: PageProps) {
  return { title: `Photos: ${(await searchParams).folder}` }
}

export default async function Photos({ member, searchParams }: PageProps) {
  if (!member) redirect('/sign-in')
  const { folder } = await searchParams
  if (typeof folder !== 'string') notFound('Choose a folder')
  const theme = (await cookies()).get('theme')?.value ?? 'light'
  const photos = (await site().media.children(folder)).unwrap()
  return <ul class={theme}>{photos.map((photo) => <li>{photo.name}</li>)}</ul>
}
```

| Next.js | Crombolo |
|---|---|
| `app/…/page.tsx` | a page type's template, the file of its name: `components/content-types/<alias>.tsx` |
| `params` | none: the address comes from the content tree, the content is `model` |
| `searchParams` (a promise) | the same prop, the same shape |
| `cookies()`, `headers()` from `next/headers` | the same, from `@crombolo/crombolo/headers` |
| `redirect`, `permanentRedirect`, `notFound`, `forbidden`, `unauthorized`, `unstable_rethrow` | the same from `@crombolo/crombolo/navigation`, `rethrow` for the last; plus `foundAt`, `movedPermanentlyTo`, `seeOther`, `badRequest`, `gone`, `unprocessableContent` |
| `not-found.tsx`, `unauthorized.tsx`, `error.tsx` | pages in the content tree named by `pages` in the config, reading `usePage().outcome` |
| `export const dynamic`, `revalidate` | the same; caching is inferred from reading the request as in Next.js |
| `generateMetadata` | the same, for what `<SeoHead>` writes |
| `'use client'` | the same: an island, mounted in the browser with React (story 209) |
| fetching in a server component | `site()`, the site's services as the visitor, returning `Result`s you `unwrap()` |
| `middleware.ts` | `middleware` in the config, by stage; `fromNextMiddleware` runs a Next.js one ([`rendering.md`](rendering.md#middleware)) |
| `app/api/…/route.ts` | `routes` in the config, `route(path, { GET, POST })` from `@crombolo/crombolo/routes`; `fromRouteModule` takes a `route.ts` as it is ([`rendering.md`](rendering.md#route-handlers)) |
| server actions | modules under `components/actions/`, each export one, as a `'use server'` file's ([`rendering.md`](rendering.md#server-actions)) |

A page that awaits `searchParams` or reads `cookies()` or `headers()` is never
shared by a cache; one that reads none is kept as the site is configured.

### Actions in the back office

The Actions row of Components lists each module under `components/actions/`, with its
actions and the templates and components that use each (story 645). Clicking the row opens
every action the site has, with what uses it, what it has intercepted off the live site and
whose rule says where (story 728, below), and its "…" and "+", and each folder's, make a **New action** or a **New
folder…**; a folder and a module are renamed and deleted from their own "…" (story 713). A new
action opens in the editor as a working one, `send`, which reads the form and answers with what
it was sent, and its file is written when it is saved; `crombolo components new
actions/<name>` writes the same. A name holds only letters, digits, `-` and `_`, and two modules
of one folder cannot share it (`cart.ts` and `cart.tsx`). Renaming or deleting one that a
template or component uses first names what uses it: its imports are not rewritten, so the
views before it keep serving until they are. A module opens in the
code editor and is saved with the Code permission, never while `CROMBOLO_CODE=locked`; the
save is audited and recorded as a change, as a template's is. A type's Template tab lists
"Actions it uses", each linked to its module, and the same names in the code are links
(Ctrl or Cmd and click). The links follow the template's imports from `actions/`: a
namespace import's `cart.add`, or a name imported by itself.

A workspace holds its own copy of the actions (story 722): in one, the Actions row lists the
workspace's modules, made, saved, renamed and deleted there under the same rules, each it has
not changed following Main's; folders are made in Main. A workspace's preview renders with its
own modules, so a template importing one it made compiles, and its merge carries them (story
723). A form on its site or in its preview posts to the workspace's own action (story 724), so a
field added to a form and to the action that reads it are tried together before the merge. The
action is told `preview` and `workspace` in its context. What it writes through
`site().content` is one of the workspace's changes; everything else it does, an email, a job, a
member's change, a payment, is real ([`workspaces.md`](workspaces.md), "Posts to its actions"),
unless it is wrapped.

An operation wrapped in `interceptable` from `@crombolo/crombolo/server` is performed on the
live site and intercepted everywhere else: on a workspace's site, in its preview and in Main's
preview (story 725). Wrap it once, where it is made, and every action, route, template, job
and event handler that calls it is safe:

```ts
// components/lib/mail.ts
import { interceptable } from '@crombolo/crombolo/server'

export function sendMail(to: string, subject: string, html: string) {
  return interceptable('Send an email', () => transport.sendMail({ to, subject, html }), {
    shows: { to, subject },
    whenIntercepted: () => ({ messageId: 'intercepted' }),
  })
}
```

`does`, the first argument, says what it would have done, and `shows` what the page lists
beside it; `whenIntercepted` answers in place of the service, and is required where the code
reads what it answers. After the post, the page lists each one under "Intercepted, not
performed", to whoever posted, once. Nothing the action does not wrap is held back, and Main's
preview now intercepts what is wrapped, where it used to perform it ([`rendering.md`](rendering.md#performed-only-on-the-live-site)).

A whole action can be wrapped instead (story 726): `export const register =
interceptable(async (form, { site }) => …)`. Off the live site, what it writes through `site()`,
a page made, changed, published, unpublished or deleted, a member registered, changed or
deleted, a job queued, is kept in the tester's visit's scratch store and listed on the card;
each is checked as the real write is and refused in its words. A later post of the same visit
finds it by key, and the visit sees a page the store changed, made or took down at its address.
A scratch store does not cover lists and counts (`children`, navigation, search, named queries,
which answer the live site's), the site's own tables (a named query that writes, writes), the
cart, which really changes, an operation that is not `site()`'s and is not wrapped itself, and a
read that costs or is counted. It lasts an hour after the visit's last request, and Exit
preview, a merge or a discard ends it ([`rendering.md`](rendering.md#a-whole-action-and-its-scratch-store)).

A tester can follow the steps after it (story 733). A member the store holds signs in with the
site's own sign-in form for that visit alone, resets their password by the link in an e-mail the
card opens with *See the email*, and is `member` in pages and actions. An action that is not
wrapped changes them in the store too. What an operation of your own would have made is kept with
the `scratch` its `whenIntercepted` is handed, for a later post to read:

```ts
whenIntercepted: ({ scratch }) => scratch.put('payment', id, { id, amount, state: 'paid' })
// and in the operation that reads it
whenIntercepted: ({ scratch }) => scratch.get('payment', id)
```

A `File` in what is put is kept too, and its `url` shows it to that visit. A real page, member or
job that would refer to a temporary one is refused, naming it; a query of your own that writes
one's key is not checked ([`rendering.md`](rendering.md#following-a-journey)).

Where either is intercepted can be replaced (story 727): give `interceptIn`, a function told
`preview`, `workspace`, `workspaceKey` and `workflows` and answering `true` to intercept, to one
operation's options, to `interceptable(action, { interceptIn })`, or for the whole site as
a top-level `interceptIn` in `crombolo.config.ts`; the nearest wins. It is asked on the live
site too, so write it to answer `false` there: `({ preview, workspace }) => preview ||
(workspace !== undefined && workspace !== 'UAT')` lets a workspace named UAT send for real,
where `workspace !== 'UAT'` would stop the live site's email. A start, each new generation,
`crombolo components check` and `crombolo status` warn of one that would intercept on the live
site ([`rendering.md`](rendering.md#where-to-intercept-a-rule-of-your-own)).

**What each action has intercepted** is shown before anyone posts to it (story 728), since one
that wraps nothing sends real email from a preview. The Actions list has a row for each action:
"Site and cart" where it is wrapped whole, each operation it reaches by its `does`, or
"Nothing"; and under Rule, "Default", or "Its own" where the action or an operation gives
`interceptIn`. A module's panel says the same of its actions, each operation linked to the file
it is wrapped in, and the tree marks a module with something intercepted. `crombolo components
list --actions` prints the same columns.

It is read from the code, never by running it: the action's own function, the functions of its
module it names, and what it imports from files under `components/` by a relative path, as far as
they lead. So write `does` as a plain string: one worked out in code is shown as "An operation".
A name is followed wherever it is written, so an operation behind an `if` is listed; one reached
through an object handed in, a dynamic `import()` or an alias from `tsconfig.json` is not. It
says what is wrapped, not what was forgotten: a `fetch` beside a wrapped operation is real.

**Try one before posting to it** with `intercept` from `@crombolo/crombolo/testing` in a test
([`testing.md`](testing.md#testing-a-sites-own-actions)), or from the command line:

```sh
crombolo components intercept account.register email=ada@example.test name=Ada
```

`crombolo components new actions/<name> --workspace <name>`
writes one into a workspace. A change that
adds, changes or removes one lists it apart from its templates, as an endpoint anyone can
post to ([`changes.md`](changes.md)). `crombolo components list` names each module as
`action`, with its ids.

## An e-mail

A form's Send email workflow can name a component as its e-mail design, with
`template: 'emails/receipt'` in its settings or the "E-mail design" picker in
the forms designer ([`forms.md`](forms.md#an-e-mail-template)). The component
takes `EmailProps` rather than a page's props: the form, its fields in order,
`value(alias)`, the entry, the site and the subject. The picker offers the
components in `components/emails/`, other than layouts.

```tsx
// components/emails/receipt.tsx
import type { EmailProps } from '@crombolo/crombolo'

export const layout = 'emails/shell'

export default function Receipt({ form, fields, value }: EmailProps) {
  return (
    <>
      <h1>{form.name}</h1>
      <p>Thanks{value('name') ? `, ${value('name')}` : ''}. This is what you sent us.</p>
      <table>
        {fields
          .filter((field) => field.answered || field.leftOut)
          .map((field) => (
            <tr>
              <th>{field.caption}</th>
              <td>{field.leftOut ? 'Not included in e-mail' : field.values.join(', ')}</td>
            </tr>
          ))}
      </table>
    </>
  )
}
```

```tsx
// components/emails/shell.tsx
import type { EmailLayoutProps } from '@crombolo/crombolo'

export default function Shell({ site, subject, children }: EmailLayoutProps) {
  return (
    <html lang="en">
      <head>
        <title>{subject}</title>
      </head>
      <body style={{ fontFamily: 'sans-serif' }}>
        {children}
        <p>
          <a href={site.url}>{site.name}</a>
        </p>
      </body>
    </html>
  )
}
```

- **One shell serves every form.** `export const layout` works as it does for a
  page: the layout gets the same props plus `children`, the finished template.
- **There is no page.** No route, no member, no navigation, so `usePage()` and
  `search()` throw and say so. `useId()` and context work as they do on a page.
- **The text part is written for you**, from the HTML: headings and paragraphs
  as lines, table rows as one line each, links as "text (address)".
- **A field left out** is a sensitive one on a workflow without
  `include-sensitive = true`: `leftOut` is true and `values` is empty, so the
  answer cannot reach an inbox by accident.

## Interactive parts

A page is static HTML. Code that runs in the browser goes in a component whose
first line is `'use client'`, as in Next.js; a template uses it like any other
(story 209; [`rendering.md`](rendering.md), "Islands"):

```tsx
/** @jsxImportSource react */
'use client'
import { useState } from 'react'

export default function Counter({ start, children }: { start: number; children?: React.ReactNode }) {
  const [count, setCount] = useState(start)
  return <button type="button" onClick={() => setCount(count + 1)}>{count} {children}</button>
}
```

```tsx
import Counter from '../shared/counter.tsx'

export default function Page() {
  return (
    <Counter start={2} load="idle" fallback={<p>Loading…</p>}>
      <span>votes</span>
    </Counter>
  )
}
```

- **React** runs it in the browser, and the site installs it (`react`,
  `react-dom`). The `@jsxImportSource react` line makes TypeScript and the
  build read its JSX as React's. Crombolo's own JSX types accept it in a
  template, with `load` and `fallback` as well as its own props.
- **Its props travel as JSON,** so they are data: a function, a class instance,
  a `Date` or a cycle is a template error naming the prop. The one function it
  may be given is one of the site's server actions, which it calls as a
  function from the browser ([`rendering.md`](rendering.md), "Server actions"):
  `<Enquiry send={enquiries.send} />`, typed in the component as
  `send: ClientAction<typeof send>` from `@crombolo/common`.
- **`children`** are rendered on the server, shown until the component mounts,
  and passed to it as `children`. **`fallback`** shows instead until it
  mounts, and never reaches it.
- **`load`**: `visible` (the default, as it scrolls into view), `idle`, or
  `load` for at once.
- **The boundary:** browser code cannot import
  `@crombolo/crombolo/server`, `/headers` or `/navigation`, a module under
  `components/actions/`, or anything else that runs only on the server. The build refuses it, naming both files, and
  `crombolo components check` says so too.

**Other frameworks.** `<Island name="species-map" props={{ speciesId }} />`
mounts `components/client/species-map.ts`, whose default export is
`mount(element, props)`, returning an optional unmount. That is how a Vue or
Lit component, or plain TypeScript, joins a page. A `fallback` is cleared before
`mount` runs, for the module to draw its own; children are kept, for it to
enhance what the server rendered, so a form still works without JavaScript
(`crombolo commerce add`'s plain parts do this).

**By hand**, as a last resort: render an element with its props, and add your
own bundled script with `<script type="module" src="/scripts/…">`. A page that
does this needs no islands at all.

## Personalised parts

A part that shows the signed-in visitor, such as a greeting or an account
link, goes in a component whose first line is `'use deferred'`. It is fetched
for each visitor after the page loads, so the page around it is shared
(story 263; [`rendering.md`](rendering.md), "Deferred parts"). A view that
mentions `member` anywhere else makes every page using it each member's own.

The back office helps (story 264):

- **A page's Info tab** says whether its copies are shared, for how long, and
  which files make it each member's, each a link to its editor.
- **The view editor** notes each line that mentions the member in a file that
  does not load separately.
- **Insert → A personalised part** picks a part, or makes a new one from the
  starter, and writes its tag with a `fallback` and its import. **Insert →
  Partial view** writes a view's tag and import too.
- **New partial view from snippet** offers "Personalised part" and
  "Interactive part", each a working starter saying which to use when.
- **Preview** has a visitor switch, for anyone who previews (story 443): signed
  out, or a member of the groups they choose. The page's code sees a stand-in
  member, "Preview member", whose `roles` are those groups' names, with no
  username, e-mail or properties and a key (the empty UUID) that is nobody's: a
  part that looks the member up shows what it would for a member the site does
  not know, and nothing can be written as it. Preview still shows the page
  whatever its Public Access; the groups change only what its code sees. Each
  choice is in the audit log, as `preview as groups` or `preview signed out`.
  The choice is kept by group key in a cookie signed for that user
  (`crombolo-preview-member`), so a renamed group still previews and a deleted
  one is dropped; the live site never reads it.

## The development loop

`bun run dev` serves the site and restarts it when `crombolo.config.ts`, or
code it imports, changes. Open pages keep up by themselves (story 214):

- **They reload** when you save under `components/` (on disk or in the back
  office's template editor, islands included), change `schema/`, publish,
  unpublish or delete content, or the server restarts. A burst of changes is
  one reload.
- **A template error** answers the error page with the message, the file and
  line, the code around that line with it marked, the components that were
  rendering (`homePage › Layout › Card`), and the stack. Fix the file and the
  page reloads.
- **Type errors** are checked in the background after each save
  (`crombolo components check`'s `tsc`, when the site has `typescript`
  installed). They are printed in the terminal, and a banner on open pages
  shows how many there are and the first one, until they are fixed. A type
  error never stops a page rendering.
- **The Tailwind stylesheet** is generated again as a view or `css/tailwind.css`
  changes, and pages reload with it (story 452). A `css/tailwind.css` that doesn't
  compile shows a banner at the top of open pages with the file, line and error, and
  the last good stylesheet keeps being served until it compiles
  ([`rendering.md`](rendering.md#styling-with-tailwind)).

### Editing in the back office

The template editor reads a view as a developer's editor would (story 455):
- **Colours like VS Code's,** in light and dark, following the back office's theme: types,
  functions, constants, variables, components (`<Layout>`) apart from HTML tags (`<div>`),
  attribute names and values, the braces around an expression in markup, numbers, regular
  expressions, template strings and their `${…}`, and punctuation. Every code editor in the
  back office has them; the high-contrast themes are Umbraco's own.
- **Tailwind's classes by kind,** in `class` and `className` values and `clsx`/`cn` calls:
  layout, colour, type, effect, and the site's own `@utility` and `@theme` classes. Variants
  (`md:`, `hover:`) are coloured apart, a colour class has a swatch before it, and a class
  Tailwind doesn't know keeps the string's colour.
- **Completion and hover** for Tailwind's classes, from story 452.

Names are coloured by the grammar, not by TypeScript's own reading of them: a capitalised
name is a type, a name called or given an arrow function is a function, and an
`UPPER_CASE` one is a constant.

Pages carry a small script, `/crombolo/dev/live.js`, served as a file so a
strict `script-src 'self'` still holds. It listens on `/crombolo/dev/events`.
`CROMBOLO_LIVE_RELOAD` turns this on or off. It is on in development, and off
in production and under `bun test`, where pages carry nothing and both paths
answer 404. The error page's details follow `CROMBOLO_SHOW_ERROR_DETAILS` as
before.

## When something is refused

| Written | Why it fails | Instead |
| --- | --- | --- |
| `onClick={…}`, or any function as an attribute | nothing in the browser runs it | a script mounted on the element |
| `<Theme.Provider value="x"><Child /></Theme.Provider>` | `<Child />` rendered before the value was set | `{() => <Child />}` |
| `{someObject}` as a child | it has no text of its own | render its fields, or `JSON.stringify` it |
| a React component imported from a library | it needs React itself | a `'use client'` island ([Interactive parts](#interactive-parts)) |
| `usePage()` at the top of a module | there is no page outside a render | call it inside the component |
| `<select value="x">` with its options from another component | they were written before the select could mark them | `selected` on the option |
