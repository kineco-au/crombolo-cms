# Adding a page

A page on a Crombolo site is three things: a **content type** that says what an
editor fills in, a **component** that turns it into HTML, and the **content** an
editor creates from that type. The first two are files in the site and go through
source control; the third lives in the database.

This walks through all three for an events page: a title, an introduction, and a
list of upcoming events fetched from another service while the page renders.

```
components/content-types/eventsPage.type.ts   the content type
components/content-types/eventsPage.tsx       the page component, beside it
components/shared/layout.tsx          the layout it renders inside
```

## 1. The content type

`types new` writes the type file and the component beside it:

```bash
bunx crombolo types new content-type eventsPage --name "Events Page" --icon icon-calendar \
  --workspace "My changes" --new
bunx crombolo types property add eventsPage intro --name "Introduction" --type richtext \
  --workspace "My changes" --new
bunx crombolo types property add eventsPage feedUrl --name "Events feed URL" --type textstring --mandatory \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

A new type starts with a mandatory `title` on a Content tab. `--type` names a data
type by alias; the built-in ones include `textstring`, `textarea`, `richtext`,
`numeric`, `trueFalse`, `datePicker`, `contentPicker` and `mediaPicker`, and a site
can add its own under `components/data-types/`.

The result is `components/content-types/eventsPage.type.ts`:

```ts
import { pageType, richtext, textstring } from '@crombolo/crombolo/schema'

export const eventsPage = pageType({
  name: 'Events Page',
  icon: 'icon-calendar',
  tabs: [
    {
      name: 'Content',
      properties: {
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
        },
        intro: { type: richtext, name: 'Introduction' },
        feedUrl: { type: textstring, name: 'Events feed URL', mandatory: true },
      },
    },
  ],
})
```

No keys are written: the sync derives them from the aliases.

The type names no template: its page is drawn by the file of its name,
`components/content-types/eventsPage.tsx` (story 498).

**Say where it may be created.** A type is only offered where something allows
it. Add it to the parent's `allowChildren`, here the home page's:

```ts
// components/content-types/homePage.type.ts
import { eventsPage } from './eventsPage.type.ts'
…
  get allowChildren() {
    return [contentPage, eventsPage]
  },
```

or pass `--at-root` to `types new` (`allowAtRoot: true` in the file) for a page
that sits at the top of the tree. To share fields between types, such as the
Search & sharing tab, list them in `compositions: [seoFields]`.

The content type can also be built in the backoffice under Settings → Document
Types. In development, saving it there writes the same file.
[`schema-as-code.md`](schema-as-code.md) has the whole format.

## 2. The component

`types new` wrote a starter `components/content-types/eventsPage.tsx`. A component is a
function from the page's props to markup. `model` is the page being rendered, and
`model.text('alias')` reads a property as text. The component imports its type's
file, so the compiler knows the page's properties.

Replace the starter with one that renders inside a shared layout and
fetches the events:

```tsx
// components/content-types/eventsPage.tsx
import type { PageProps } from '@crombolo/crombolo'
import { Layout } from '../shared/layout.tsx'
import type { eventsPage } from './eventsPage.type.ts'

interface UpcomingEvent {
  id: string
  title: string
  startsAt: string
  venue: string
}

/** The feed's events, or undefined when it cannot be reached. */
async function upcoming(
  feedUrl: string,
  signal: AbortSignal,
): Promise<UpcomingEvent[] | undefined> {
  try {
    const response = await fetch(feedUrl, { signal, headers: { accept: 'application/json' } })
    if (!response.ok) return undefined
    return (await response.json()) as UpcomingEvent[]
  } catch (error) {
    // Out of time, or the visitor left: let the render stop.
    if (signal.aborted) throw error
    // The feed is down: render the page without it.
    return undefined
  }
}

async function EventList({ feedUrl, signal }: { feedUrl: string; signal: AbortSignal }) {
  const events = await upcoming(feedUrl, signal)
  if (!events) return <p class="events__unavailable">Upcoming events can't be shown right now.</p>
  if (events.length === 0) return <p>Nothing is scheduled yet.</p>
  return (
    <ul class="events">
      {events.map((event) => (
        <li>
          <time datetime={event.startsAt}>
            {new Date(event.startsAt).toLocaleDateString('en-AU', { dateStyle: 'medium' })}
          </time>{' '}
          {event.title}, {event.venue}
        </li>
      ))}
    </ul>
  )
}

export default function EventsPage(props: PageProps<typeof eventsPage>) {
  const { model, signal } = props
  return (
    <Layout {...props}>
      <h1>{model.text('title')}</h1>
      <div>{model.html('intro')}</div>
      <EventList feedUrl={model.text('feedUrl')} signal={signal} />
    </Layout>
  )
}
```

```tsx
// components/shared/layout.tsx
import type { Child, PageProps } from '@crombolo/crombolo'

export function Layout({ model, children }: PageProps & { children?: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>{model.text('title')}</title>
      </head>
      <body>
        <main>{children}</main>
      </body>
    </html>
  )
}
```

Some things to know:

- **`PageProps<typeof eventsPage>` types the page.** `model.text('feedUrl')` is
  checked against the type, so a misspelt alias is a compile error as soon as the
  type changes.
- **Only the component beside a type is a page.** Anything else under
  `components/`, like `shared/layout.tsx`, is reached only by an `import`. Create
  one with `bunx crombolo components new shared/layout`. A component may import
  code only from inside `components/`; a type-only import is the exception,
  because it is gone once the component is compiled.
- **A component may be `async`.** `EventsPage` itself is synchronous: `EventList`
  is async, and the page waits for it before it is sent. Async components side
  by side start together.
- **Pass `signal` to anything a component waits on.** It aborts when the render
  runs out of time (10 seconds by default, `CROMBOLO_RENDER_TIMEOUT_MS`) or the
  visitor disconnects. A render past its time fails like any template error: it is
  logged, naming the component, and the visitor gets a server error.
- **Decide what a failure looks like.** An error a component throws fails the
  whole page. `upcoming` catches a feed that is down and shows a line in its place,
  and lets an abort through so the render stops.
- **Text is escaped.** `{event.title}` cannot inject markup. Rich text is stored as
  HTML, so `intro` is written out with `setInnerHTML` and `dangerously: true`.
  [`rendering.md`](rendering.md) has the rest of the model API, layouts and
  async components, and [`writing-components.md`](writing-components.md)
  has examples of everything a component can do.

## 3. Check it

```bash
bunx crombolo types check --static   # the files parse and agree with each other
bunx crombolo components check        # every component compiles and imports; every named one exists
```

`components check` imports every component, so a broken import shows up here
rather than when a visitor opens the page. When the site has `typescript`
installed it also type-checks them, which is where `PageProps<Page>` catches a
wrong alias.

## 4. The content

With the site running (`bun start`), the type is applied as soon as its file is
saved: in development the server watches the type files. The `types` commands above
also apply what they write.

Main is read only, so the page is made in a workspace
([`workspaces.md`](workspaces.md)). In the back office:

1. Open **Content** and find the page the new one belongs under, the home page
   here.
2. Choose **Create** from its actions menu, then **Events Page**. Only types the
   parent allows are offered.
3. Choose **New workspace**.
4. Fill in the title, the introduction and the feed URL, and **Save**.
5. **Publish…** in the message that follows, then **Publish**. The page is live.

The page's address comes from its name and its place in the tree. The home page
is `/`, and its name is left out of the addresses below it, so an "Events" page
under it is at `/events`. It renders with its type's component.

## 5. Shipping it

Commit `schema/` and `components/`. Content is not in the files, so it is created
in each environment, or moved with a content bundle
([`content-transfer.md`](content-transfer.md)).

A production node only applies schema files carrying a newer version, so bump the
version in `schema/schema.ts` with the change, or deploy with a newer
`CROMBOLO_SCHEMA_REVISION`. In production the backoffice cannot change a
content type: it says the type is kept with the site's code and must be changed there.
[`packaging-and-upgrades.md`](packaging-and-upgrades.md) has the details.
