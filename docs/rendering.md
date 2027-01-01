# Rendering

Umbraco renders with Razor. We render with **TSX executed by Bun**. The goal is
not syntactic similarity but the same *contract*: the same model, the same
fallback semantics, the same layout chain, the same routing.

## Components on disk

Every `.tsx` a site renders lives under one root, `components/`, at whatever
depth suits it. A **template** is the file named for a page or block type, under
`components/content-types/`; everything else is only ever reached by an `import`.

### A type's template is the file of its name (story 498)

```
components/content-types/blog/blogPost.type.ts   the type's definition
components/content-types/blog/blogPost.tsx       its template
components/content-types/heroBlock.tsx           a block type's, found the same way
components/shared/layout.tsx                     a component: imported, never routed to
```

- **One template per page type, found by name.** A page of type `blogPost` is drawn by
  `blogPost.tsx` under `components/content-types/`, in whichever sub-folder its definition
  sits. A block is drawn by the file of its element type's name, found the same way
  (story 520).
- **Nothing names a template.** A type has no setting for one, and a page stores none
  (story 509 dropped the template a page stored). There is no `?altTemplate=`.
- **A type with no template file has no page of its own:** a settings type, a folder. A
  request for such a page is answered as any address with nothing at it, with the
  site's not-found page, and it is left out of the sitemap. It keeps its place in the
  tree, its path, and its answer in the Delivery API. A misnamed template file looks
  the same; `crombolo components check` lists a file under `content-types/` that draws no
  type.
- **Only `<alias>.tsx`.** The folder form, `<alias>/page.tsx`, is not a page type's
  template. Parts a template shares with nothing else sit beside it under another name,
  or in a folder of their own.
- **Types that look alike** each have a short template that renders one shared
  component: `export { default } from '../shared/appPage.tsx'`.
- **Two files of one name** under `content-types/` are ambiguous; the first in path order draws
  the type.
- **A renamed type's template is renamed with it,** from the back office and from
  `crombolo types rename`. What it imports from its definition keeps the name the
  template uses: `import { article as blogPost } from './article.type.ts'`.
- **An extension's page or block type** is drawn by the template the extension offers
  under the type's name, from its own `components/content-types/`. The site's own
  `components/content-types/<alias>.tsx` wins over it.

**This is a deliberate divergence.** Umbraco keeps a list of templates per type, a
default among them, and a choice on every page. No site here used the choice, and a
template that could draw several types cannot be typed from one (story 499).

**No template records.** The `template` and `content_type_template` tables and a
page's `template_id` are no longer read or written; story 509 drops them. The
Management API still answers templates, since the back office's client asks: one for
each page type that has its file, with an id made from the type's key
(`typeTemplateKey`). A type answers it as its only allowed and its default template, a
page answers its type's, and a save that carries `template: { id }` succeeds and does
not keep it. `POST`, `PUT` and `DELETE template` write the file of the page type the
template's alias names, refused when there is none. They go through the same writer as
any file under `components/`, so they land in the workspace the request names and are
recorded as a change; on a site that requires a workspace they are refused with none
named.

The **layout chain lives in the file, not the database**:

```tsx
export const layout = 'master'
export default function HomePage({ model }: PageProps) { … }
```

The template editor is Umbraco's and still speaks Razor. A new template
starts as its Razor scaffold, and picking a layout prepends
`@{ Layout = "master.cshtml"; }`. On save the server translates, in
`fromBackofficeTemplate`: the untouched scaffold becomes the TSX starter, and
a layout block becomes the view's `export const layout`, replacing any it had.
Anything else is saved as written.


### Edited on the type (story 501)

A page or block type opens with three tabs: **Content**, **Template** and **Settings**;
a composition has no Template, and a media type has Content and Settings. Settings holds
what was Umbraco's Structure tab as well (story 526), and shows only what the type's
kind can hold:

| Box | Page type | Block type | Composition | Media type |
|---|---|---|---|---|
| Structure | Allow at root, allowed child types | Allow in the Library | — | Allow at root, allowed child types |
| Presentation | Collection | — | — | Collection |
| Data variations | Language; segment where the site uses segments | Language | Language | — |
| History cleanup | Yes | Only when allowed in the Library | — | — |

"Is an element type" is not offered: a type's kind is chosen when it is made. The old
address of the Structure tab opens Settings.

- **Template** is the type's one template, in an editor that fills the tab. A type
  with none shows "New template", which writes what `crombolo components new` writes.
  **Properties**, closed at the side, lists the type's properties, its compositions'
  included, with "Find…"; choosing one writes `{model.value('alias')}` at the cursor.
- **A property the type has not got is underlined:** "Blog Post has no property
  'subtitle'." The editor is given the type's file and what a site's code imports from
  `@crombolo/crombolo` (`<backoffice>/crombolo/api/editor-types`), so it agrees with `crombolo types check`.
  A template not typed from its type's file gets no underline.
- **Source** is the file the type is defined in. Design and Source
  edit the same file: a comment written in Source is still there after a save from
  Design. A save from Source that leaves the file unreadable, defining another alias, or
  that the site will not take, is refused with its line, and the file is put back.
  Save it, or undo Design's changes, before the other.
- **One Save** writes the type, its template and its file. A template that does not
  compile is refused with its line, and nothing is saved, the type included. A type
  error is underlined and saves.
- **Preview** saves, then opens a page of the type in the preview: the one last
  previewed from it in this browser, else the one edited last. Its menu lists the
  type's five most recently edited pages. A block type, or a page type with no page,
  has none.
- **Changing a type needs Code as well as Structure,** Design included. With Structure
  alone, or where the site's code is locked, a type opens read-only, with no Save. In a
  workspace, Template and the type are the workspace's copies (story 505), and Source
  is read-only.
- **A page's Info** names its type's template and, for those who may change it, offers
  "Edit template", which opens the type's Template tab. There is nothing to choose.
- **Media, member and data types** have Source too, saved by their own Save.

The server side is `packages/server/src/type-files.ts`, at
`<backoffice>/crombolo/api/types/<key>/files`, `template`, `template/check`,
`template/new` and `source` (`media/`, `member/` or `data/` before the key for the
others); the tabs are `type-tabs.js` and the files it names.

### Checking them before a visitor does

A view is compiled when a request renders it, so one that does not compile is a
500 that waits to be found. `crombolo components check` brings that forward: every
`.tsx` under `components/` is transpiled — which gives the line a syntax error is on
— and then imported, which is what a render does, so an import that does not
resolve is caught as well.

Types are a separate question, because they need the compiler and a site may not
have one: when `typescript` is installed the command also runs `tsc --noEmit`
over the site, and when it is not it says so rather than quietly checking less.

Values that can name media are read asynchronously (story 197, "The media
cache" below), so a view written before that reads a promise as if it were the
value. The check finds it both ways:

- **Without the compiler.** `model.media('hero')[0]`, a property read off it, a
  destructuring `const [hero] = model.media(…)` or a `for … of` over it is a
  problem, named with its line and the change to make:
  `(await model.media('hero'))`, in an async component (`unawaitedMedia`).
  Passing the promise on, or returning it, is left alone.
- **With it.** Generated types give the pickers, links and rich text their
  `Promise<…>` types, so `tsc` reports every other use, and each message about
  one says to await it in an async component (`withAwaitHint`).

A component may only import what the tree contains. A relative import that
climbs out of `components/` resolves on disk and fails the moment the view is rendered, because
it is rendered from a snapshot of the tree and nothing above it; `components check`
refuses one, where the message can explain itself.

## A changed view, without a restart

A view is a module, and the module registry behind `import()` is keyed on the
resolved path, has no eviction, and ignores a cache-busting query on Bun. Even
where the query works — Node does honour it — the graph *beneath* a re-imported
file stays pinned, so re-reading a template would still render the layout it
first imported. Clearing any cache this codebase owns changes none of it.

Only a new path is read fresh, so each node renders from a content-addressed copy
of the tree (`render/snapshots.ts`):

    alias  →  <componentsCacheDir>/<hash>/<alias>.tsx

The hash covers the whole tree, because a template's behaviour is its import
graph: `homePage.tsx` can be byte-identical while its layout changed. Structure
is preserved, so relative imports resolve inside the snapshot and no request can
pair a new template with an old layout.

`componentsDir` stays the truth — the template editor, `listComponents` and `components check`
all read it, and a snapshot is only ever an import target. Render errors are
mapped back through `Renderer.inSource`, so a stack trace names the file somebody
can open rather than the generation it was imported from.

Two things notice a change. A template saved in the backoffice is snapshot before
the save returns and announced as a `views` cache instruction carrying the hash it
produced; an announced change skips the coalescing floor, because the floor exists
to absorb a flapping sync and a deliberate save is not one. Everything else — a
deploy, a mounted bucket syncing, a file written in the container — is caught by
a periodic re-hash on the render path, behind a TTL and single-flight, with the
current snapshot serving while it runs.

Because the name is the content, an unchanged tree means no copy and no
re-import, and a reverted change returns to a generation already loaded. What
bounds it is the generation limit: every generation stays in the runtime's
registry until the process exits, so at the limit a node freezes — keeping the
views it has, refusing newer ones, and saying so in its log and on `/health`,
which stays `ok` so a stale template cannot drain the whole set. See
[How a changed view reaches a running site](#how-a-changed-view-reaches-a-running-site) for the settings.

**A server that starts leaves the folder to whoever draws from it (story 1339).** Several may share
it: a restart's new server and the one it replaces, servers of one site on one folder, and a command
run beside the site. So a start never empties it. A generation is cleared, at a start or when another
is taken, once all of these hold:
- it is not the one in use here;
- it is not among the newest three (`CROMBOLO_COMPONENTS_KEEP`);
- no server has drawn from it for an hour. Each marks its own, in the file `.in-use` of the
  generation, as it takes it and then every ten minutes or so, with visitors or without.

A copy cut short (`.partial-…`) goes after an hour too, and is never drawn from. Nothing else in the folder is
touched, whoever put it there.

A generation that is there already is used where the views are the same. Each file in it is compared
first, and one that isn't as this release writes it is replaced, whole. Its islands' browser code is
built afresh the first time a server takes it, as the packages in it may have changed since. So
nothing depends on how an earlier start ended. A server whose generation is deleted from under it
writes it again the next time it looks.

**A new generation copies only what changed (story 528).** The node keeps, in
memory, each file of its current generation as it read it: size, mtime, the hash
of its bytes, and where it and what its transform wrote (an island's source, a
deferred part's) sit. A file whose size and mtime are unchanged is not read,
hashed or transformed again. It is placed from the current generation, which
never changes once renamed into place: hard-linked on Linux, copied elsewhere,
where a link is the slower (about 470 ms for 2,000 files on macOS, against 30 ms on
Linux). A filesystem that refuses links is copied from, said once in the log.
Nothing links from `componentsDir`, so an edit in place there cannot reach a
generation serving, and what a generation builds for itself (`.islands/out/`,
`react-mount.ts`) is always its own. The name is a hash of each file's path and
the hash of its bytes, so it is the same whichever files were read; the first
generation after a start reads every file. Saving one template in a tree of
2,000 files took 255 ms on Linux before this and 35 ms after. What it does not
change is the registry: every module of a new generation is still imported under
its new path, so the memory each generation costs, and the generation limit, are
as they were.


**The template editor writes TSX.** Umbraco's client hard-codes a Razor
scaffold for a new template and writes a Razor `Layout = "x.cshtml"` block when
a master template is chosen. Our backoffice plugin
(`backoffice-host/plugin/tsx-editors.js`, a `backofficeEntryPoint`) answers
the fork of Umbraco's client where it would write Razor: its `templateScaffold`
and `writeLayout` seams (`umbCromboloHooks`, story 235). So a new template starts as a TSX view and a master becomes
`export const layout = '<alias>'`. The server still translates Razor it
receives from anything else. `GET /template/{id}` answers the master as both
`layoutTemplate`, which the client reads, and the contract's older
`masterTemplate`.

The editor's inserts are Razor too, built by functions Umbraco does not export,
so `tsx-snippets.js` translates their output as it enters a view's editor:
a value becomes `{model.text('alias', { fallback, default })}`, a dictionary item
`{dictionary('key')}`, and a query its selection mapped to a list of links. Each
builder has one fixed output shape, and `tests/tsx-snippets.test.ts` runs the
vendored builders through the translation, so a change upstream fails a test. The
two inserts with no TSX equivalent are hidden: a partial view, which needs an
import as well as a tag, and sections, which a TSX layout replaces with props.

### Emitting markup

Values escape by default: `renderChild` runs everything but `RawHtml` through
`escapeHtml`, so `{model.text('title')}` cannot inject. Markup reaches the page two
ways.

`model.html('alias')` returns `RawHtml` and is the short route — rich text hands a
template its markup, and Markdown its HTML (story 357), so this is what a body field
wants. Both are the editors' own markup and are not sanitised. Rich text that links to
media is a promise of it, which JSX renders as it is: `<div>{model.html('body')}</div>`
needs no `await`. `text()` never waits, so a rich text's media links are `#`
there: write rich text with `html()`.

**An image in rich text follows its item** (story 355). The editor stores an image with its
file's address in `src` and its media item in `data-udi`. Rendering sets `src` to the
address of the item's file now, its query string kept, as the Delivery API and Umbraco's
`HtmlImageSourceParser` do, so a file replaced in the back office or by `crombolo media
update --file`, or moved, still shows. An image whose item is gone keeps the address it was
saved with. The lookup is the media cache's, made with the links' own, and only for markup
with an image that names an item, so other rich text pays nothing.

The **`setInnerHTML` attribute** covers markup from anywhere else, and takes React's
`{ __html }` shape with one addition:

```tsx
<div setInnerHTML={{ __html: highlight(model.text('snippet')), dangerously: true }} />
```

Without `dangerously` the content is **escaped**. That is the deliberate difference
from React's `dangerouslySetInnerHTML`, which is always verbatim and whose only
guard is how alarming the name is — a guard that stops working the moment the
attribute is copied from one template to another. Here the decision lives in the
value, so forgetting it fails closed. The attribute never appears in the output, and
a void element has no content to set, so it is ignored there. Pinned by
`tests/documents.test.ts` "setInnerHTML emits markup verbatim only when told to".

React's `dangerouslySetInnerHTML={{ __html }}` is accepted too, and means what it
means in React: verbatim. It exists so markup pasted from a React codebase works;
`setInnerHTML` stays the one to reach for. Either refuses to be combined with
children, or with the other.

### Coming from React

[`writing-components.md`](writing-components.md) has a worked example of
each of these.

Templates are JSX, but they render once, on the server, to a string, through
Crombolo's own runtime rather than React. What a React author writes mostly works:

| Written as in React | Here |
| --- | --- |
| `className`, `htmlFor`, `httpEquiv`, `acceptCharset` | `class`, `for`, `http-equiv`, `accept-charset` |
| SVG `strokeWidth`, `fillRule`, `xlinkHref`, … | `stroke-width`, `fill-rule`, `xlink:href`, … |
| `tabIndex`, `readOnly`, `maxLength`, … | written as given: HTML attribute names ignore case |
| `style={{ marginTop: 4, zIndex: 2 }}` | `style="margin-top:4px;z-index:2"`: `px` where React adds it, custom properties as written |
| `aria-hidden={true}`, `data-open={false}` | `"true"` and `"false"`; `aria-*`, `data-*`, `draggable`, `spellCheck`, `contentEditable` |
| `disabled={true}`, `required={false}` | present, or absent |
| `key`, `ref` | dropped |
| `<input defaultValue defaultChecked>` | `value`, `checked` |
| `<textarea value>` | the escaped text inside it |
| `<select value>` (a list for `multiple`) | `selected` on the matching options, through an `<optgroup>` too |
| `dangerouslySetInnerHTML` | verbatim, as above |
| `<html>` at the top of a page | preceded by `<!DOCTYPE html>`, which JSX cannot write |

What fails, and why, rather than writing something wrong:

- **An event handler, or any function, as an attribute.** A page is static HTML
  and nothing can run the function. Interactive code is a separate script: render
  an element for it to mount on and load the script from `/scripts/`. A React
  element rendered in a template is refused for the same reason.
- **An attribute name that is not one**, so the keys of an object spread into an
  element cannot inject markup.
- **An object, function or symbol as a child**, or an object with no text of its
  own as an attribute. React refuses these too; printed, they would be
  `[object Object]`.
- **A `<select value>` none of whose visible options has.** Options are built
  before the select that holds them, so the select can mark only the ones written
  directly inside it (or inside an `<optgroup>`). One inside a fragment, or
  returned from a component, is already written by then: put `selected` on it.

Context and `useId` work, with one difference (see "Context" below). There are
no other hooks, no `Suspense` and no error boundaries, and React component
libraries do not run here, since they need React itself. Pinned by
`tests/jsx-attributes.test.tsx`.

#### Types

Each tag's attributes are type-checked, in `tsc`, `crombolo components check` and
the backoffice's view editor alike. They are React's (from `@types/react`, a
type-only dependency), adapted to this runtime in `jsx-attributes.ts`:

- the HTML spellings are accepted beside React's: `class`, `for`, and every
  attribute in lower case (`charset`, `tabindex`, `datetime`)
- `children` may be async; a `style` object is checked against every CSS
  property (`csstype`), and takes custom properties (`--gap`)
- any attribute may be `null`, which leaves it out, and is what `model.value()`
  returns for an empty property
- an event handler is a type error, as it is an error when rendered
- a hyphenated attribute (`data-*`, `aria-*`, `hx-get`) and any attribute on a
  custom element (`<my-widget>`) are not checked, as TypeScript never checks them

A JSX expression is typed as what it is, `RawHtml` or a promise of it, so calling
a string method on markup is caught rather than failing when the page renders.

An attribute the types do not know yet is declared once for the site:

```ts
// components/attributes.d.ts
declare module '@crombolo/crombolo' {
  interface ExtraAttributes {
    popover?: 'auto' | 'manual'
  }
}
```

or spread from an object, whose extra properties are not checked:
`<div {...{ popover: 'auto' }} />`.

A site that is upgrading and has views these types flag can switch them off with
`"jsxImportSource": "@crombolo/crombolo/loose"` in its `tsconfig.json`: any attribute on any
tag, and a JSX expression typed as text, as before. What renders is identical,
and the view editor follows the site's choice. Pinned by
`tests/editor-types.test.ts`.

### Context

Any component can read the page being rendered, without it being passed down:

```tsx
import { usePage } from '@crombolo/crombolo'

function Breadcrumbs() {
  const { model, nav } = usePage()
  return (
    <nav>
      {nav.ancestors(model).map((page) => <a href={page.url}>{page.name}</a>)}
    </nav>
  )
}
```

`usePage()` returns what the template was given (`model`, `nav`, `culture`,
`dictionary`, `menu`, `settings`, `member`, `request`, `urls`, `seo`, `signal`),
in layouts too. A
template's own values are handed down the same way:

```tsx
import { createContext, useContext } from '@crombolo/crombolo'

const Theme = createContext('light')

<Theme.Provider value="dark">
  {() => <Sidebar />}
</Theme.Provider>

// in Sidebar, however deep:
const theme = useContext(Theme)
```

**The provider takes its children as a function.** React builds a description
of the tree and renders it afterwards, so a provider runs before what is inside
it. This runtime renders as it goes, and JavaScript evaluates arguments first:
written plainly, `<Sidebar />` would render before the provider had set its
value. The function holds it back until then. Plain children are a type error,
and throw when rendered rather than silently reading the default. React 19's
`<Theme value="dark">` works too, under the same rule.

`useId()` gives an id unique within the render (`:b0:`, `:b1:`, …), for tying a
`<label>` to its input or `aria-describedby` to its text.

These are not hooks in React's sense: they can be called anywhere while a page
renders, conditionally or after an `await`. The values live in storage scoped to
the render (`AsyncLocalStorage`), which follows every call and `await` within it,
so two requests rendering at once each see their own page. Outside a render (at
the top of a module, or later in a timer) `usePage()` and `useId()` throw;
`useContext()` returns the default. A layout cannot provide a context to the
page inside it, because the page has already rendered by the time its layout
runs. Pinned by `tests/context.test.tsx`.

### Async components

A template, a layout or any component it renders may be `async`, so a page can
fetch what it shows:

```tsx
async function Weather({ city, signal }: { city: string; signal: AbortSignal }) {
  const forecast = await fetch(`https://api.example/weather/${city}`, { signal })
  return <p>{(await forecast.json()).summary}</p>
}

export default async function Home({ model, signal }: PageProps) {
  return (
    <main>
      <h1>{model.text('title')}</h1>
      <Weather city="Perth" signal={signal} />
    </main>
  )
}
```

The runtime still renders straight to a string and stays synchronous until it
meets a promise; from there `jsx()` hands back a promise of the markup, and the
renderer awaits the page and then each layout. A tree with nothing async renders
exactly as it did before. Text from an async component is escaped like any other.

- **Siblings run together.** JSX evaluates its children before the element that
  holds them, so two async components side by side both start before either is
  awaited. Awaits *inside* one component still run in turn — fetch two things with
  `Promise.all`.
- **Children and `setInnerHTML.__html` may be promises; attributes may not.** A
  promised attribute throws, naming the attribute and the tag, rather than printing
  `[object Promise]`.
- **Every render has a deadline**, `renderTimeoutMs` (10 seconds by default; 0 for
  none), covering the page and its layouts. Past it the render fails like any
  template error — logged, naming the template it was in, a 500 to the visitor.
- **`signal` aborts** when the deadline passes or the visitor disconnects. Pass it
  to whatever a component waits on. A visitor who left is not logged as a
  template error.
- **The built-in components stay synchronous.** `<Form>` and `<SeoHead>` return
  markup, not a promise, so a custom form-field component must be synchronous too;
  an async one is refused with an error saying so. A form made by `defineForm`, below, is as
  asynchronous as its markup.

Pinned by `tests/async-rendering.test.ts`. [`adding-a-page.md`](adding-a-page.md)
walks through a whole page built this way.

## The model a template sees

Umbraco's `IPublishedContent` is deliberately tiny, and notably has **no `Parent`
or `Children`** — tree navigation moved out to separate services. We keep that
split; it is what makes the published cache cheap.

```ts
interface PublishedElement {
  key: string; id: number; name: string | null; contentType: { alias: string }
  sortOrder: number; createDate: Date; updateDate: Date
  creatorId: number; writerId: number
  cultures: Record<string, PublishedCultureInfo>
  properties: PublishedProperty[]
  getProperty(alias: string): PublishedProperty | undefined
  isDraft(culture?: string): boolean
  isPublished(culture?: string): boolean
}
interface PublishedContent extends PublishedElement {
  urlSegment?: string; templateId?: number; level: number; path: string
}
```

Navigation and URLs are injected services, not properties:
`nav.parent(content)`, `nav.children(content)`, `nav.ancestors(content)`,
`nav.descendants(content)` — each filtering by published status and culture — and
`urls.get(content, { mode, culture })`.

Beside the model, a template receives the **signed-in member**, or `undefined` for
an anonymous visitor. `roles` are member group *names*, which is the currency
public-access rules deal in, so a template can ask the same question a rule does:

```tsx
import { SignInForm } from '@crombolo/crombolo'

export default function Page({ model, member }: PageProps) {
  if (!member) return <SignInForm />
  return member.roles.includes('Subscribers') ? <Full model={model} /> : <Teaser model={model} />
}
```

Renaming a group changes the rules but not the site's own files, so its name here is changed by
hand (story `850`).

A page whose scripts call a server bundle's member routes puts
`<AntiforgeryMeta />` in its layout's `<head>`: it writes the signed-in
member's anti-forgery token, which `/crombolo/bundle.js` sends with their
writes, and nothing for a visitor (`docs/bundles.md`, "Routes for members and
visitors").

### `value()` — the ergonomic core

`@Model.Value("alias")` is the single most-used API in an Umbraco view, and its
behaviour is more subtle than it looks:

```ts
model.value(alias, { culture?, segment?, fallback?, default? })
```

1. get the property; if it has a value for `(culture, segment)`, return it
2. otherwise run the fallback strategy
3. otherwise return the property's raw value anyway

Fallback strategies, from `Fallback.cs`: `None`, `DefaultValue`, `Language`
(follow `language.fallback_language_id` up the chain), `Ancestors`.

**Culture is ambient.** `model.value('title')` with no culture argument returns
the *current request's* culture value, resolved from a per-request variation
context. Reproducing this is what makes variant templates readable; without it
every call site has to thread a culture through.

**Media is in the page's language too** (story 581). Where a media type varies by language, a
picker, a crop, a rich text image, a link, a block at any depth and `site()` give an item's name,
file, words and crops in the language of the page; a page that does not vary, in the language of the
address asked for. An item missing from that language is the default language's, whole, or is left
out where its media type says so: a picker of one is then empty, a picker of several has one fewer,
and a rich text image has an empty source. A template that shows a picked image checks that there is
one, as it does for an item deleted. Kept pages and fragments are by language already, and an item's
change in any language refreshes them. A preview does the same, its ancestors and Library items included.

### Typed pages

A template imports its type's file and is typed from it (story 499):

```tsx
import type { PageProps } from '@crombolo/crombolo'
import type { blogPost } from './blogPost.type.ts'

export default function BlogPost({ model }: PageProps<typeof blogPost>) {
  const title = model.value('title')    // string, because the type makes it mandatory
  const tags = model.value('tags')      // string[] | undefined, with no cast
  return <h1>{model.text('titel')}</h1>  // a compile error: blogPost has no 'titel'
}
```

- **The value comes from the definition.** Each built-in data type is declared with
  the value it holds; a site's own (`dataType({ editor: 'Umbraco.BlockList', … })`)
  has it worked out from its editor and what it is set to, by the same table
  `generate` uses: a picker that can name media is a promise, a single-pick media
  picker one or null, a block list its blocks with each allowed block type's content.
  A property from a composition, a tab or a group is typed on the page that takes it.
  An editor that is not known (an extension's) is `unknown`, unless the definition
  says: `dataType<Stars>({ name: 'Stars', editor: 'Acme.Stars' })`.
- **`value()`, `text()`, `html()`, `media()`, `hasValue()` and `getProperty()`** accept
  only the type's aliases. A property that is not mandatory is typed as possibly
  undefined, though a missing value reads as `null` at run time, so test it for being
  empty rather than for `undefined`.
- **The import is type-only,** erased when the template is compiled, so the type's
  file is still never run. `crombolo components check` refuses a template that imports
  a definition as a value.
- **A block's component** takes `BlockProps<typeof heroBlock>`, with its settings type
  second.
- **A partial asks for properties, not a type:** `PageProps<{ title: string }>` takes
  any page whose type has a title, and a typed page fits anywhere a page is accepted
  (`nav.children(model)`, `<SeoHead {...props} />`, a component's own
  `page: PublishedContent` prop). Without a type argument `PageProps` takes any alias
  and `value()` returns `unknown`.
- **`crombolo types check` type-checks the templates,** with `--static` too, and exits
  20 naming the file and the line: a template that reads a property its type lost
  fails the check and not the page. The compiler ships with the command line; a site
  that has its own `typescript` has that one used, so the check agrees with its
  editor. A site with no `tsconfig.json` is told its types were not checked.
- **Why the definition is `blogPost.type.ts`.** TypeScript leaves `blogPost.tsx` out of
  a project that also holds `blogPost.ts`, whatever `include` says, so a definition
  named for its alias alone would leave its template unchecked.

`crombolo generate --delivery` writes the types an app reading the Delivery API takes;
a template needs nothing generated.

### Value conversion

Umbraco converts in three memoised stages (source → intermediate → object),
with cache levels per converter. Here a value is converted when a template
reads it (`convertValue`, by editor alias, with the data type's
configuration), against the published snapshot and the media cache; see
*Property values* below for what each editor yields. Memoising per request,
which Umbraco does for block elements, is left until profiling asks for it.

**Read asynchronously, where media can be named** (story 197). Media is not in
the page snapshot, so the four editors that can name it look it up as they are
read, and their values are promises:

| Accessor | Returns | In a view |
| --- | --- | --- |
| `model.media(alias)` | `Promise<MediaWithCrops[]>` | `const [hero] = await model.media('hero')` |
| `model.value(alias)` for a Media Picker | `Promise<MediaWithCrops \| MediaWithCrops[] \| null>` | `const hero = await model.value('hero')` |
| `model.value(alias)` for a Multinode Treepicker | `Promise<Array<PublishedContent \| PublishedMedia>>` | `const related = await model.value('related')` |
| `model.value(alias)` for a Multi URL Picker | `Promise<Link[]>` | `const links = await model.value('links')` |
| `model.html(alias)` | `RawHtml`, or `Promise<RawHtml>` when it links to media | `{model.html('body')}`, unchanged |
| `model.value(alias)` for rich text | the markup, or a promise of it when it links to media | prefer `html()` |
| `model.value(alias)` for a product picker | `Promise<Product[]>`, asked of the shop | `const products = await model.value('featured')` |
| `model.value(alias)` for a collection picker | `Promise<CollectionWithProducts \| null>` | `const shelf = await model.value('shelf')` |

A product or collection picker's references as stored are `model.references(alias)`,
read without asking the shop ([`commerce.md`](commerce.md#in-a-template), story 567).

Elements have the same: a block's `content.media('image')`, read in the block's
own async component. Every other editor is read synchronously as before, and
`text()` never waits. A component that awaits is `async`, which JSX renders as
any other (see *Async components*). Lookups made in the same tick go to the
database as one query, so a page's pickers read together cost one.

## Request pipeline

Mirrors `PublishedRouter` → `UmbracoRouteValuesFactory`. A site's middleware
runs around these steps, in the stages "Middleware" below describes: the
`request` stage before step 1, the `route` stage after step 2, and the `page`
stage after step 5.

1. **Resolve the domain** for the request URI → sets the request's domain and culture
2. **Run content finders in order** until one sets content:
   by page-id query → by URL → by key/id path → by URL alias → by a Product
   catalogue's product (story 570: beneath a published catalogue, a handle the shop
   offers renders `productCatalogue/product.tsx`, see [`commerce.md`](commerce.md)) →
   by redirect → last chance: the configured 404. A page with `umbracoRedirect` answers 302 to
   the page it picks instead of rendering ([`seo.md`](seo.md))
3. **Pick the template**: the file of the page type's name under
   `components/content-types/`. Two of a shop's pages have no type of their own and are named by
   their folder: `productCatalogue/product.tsx`, and `commerceCart/temporaryOrder.tsx` for the
   order a checkout off the live site makes
   ([`commerce.md`](commerce.md#the-orders-template))
4. **No template ⇒ 404**, re-run through the last-chance finders
5. **Enforce public access** (`public_access` + `public_access_rule`) before rendering
6. **Render**, the page's own code included: it can read the request, load data
   as the visitor and end the page with a redirect or a refusal. What Umbraco does
   with a controller named for a content type, a template does in itself, the
   Next.js way. See "Server code" below.

Step 5, in detail, because it is the one that surprises people: a protected page
is **rewritten**, not redirected. The visitor keeps the URL they asked for and the
login or error page renders at it, with a 200 — which is what Umbraco's
`PublicAccessRequestHandler` does. The nearest protected ancestor governs,
resolved against `node.path` rather than by walking parents. A login or error page
that sits inside the branch it serves renders as itself, or the substitution would
never terminate; beyond that the renderer caps substitutions at 8, as Umbraco
does, and a rule pointing at a page that no longer exists is a 404 rather than an
open door.

A rule names only member groups and members there are (story 914): any other is refused by
name, 400, before anything is saved, and a name in another case is saved as the group or the
login has it. Where another site holds the members, that site is asked, and one that isn't
answering is a 503. A group or member deleted later stays in the rule and lets nobody in, so
the page stays closed; it drops out of what the dialog shows, and Health names the page. A
change from another site keeps a rule for a group this one lacks, and says so.

The decision itself is the server's, not the renderer's: `Renderer.render` takes
an optional `access(content)` hook and a `member`, so the policy lives where the
database is and the renderer keeps knowing only about templates and layouts.
Preview is exempt — only a signed-in editor reaches it.

URL aliases (`umbracoUrlAlias`) are claimed in the published cache after every
real route, so an alias can never take an address a page answers on. The
configured 404 is the not-found page chosen in Search & sharing, rendered with
status 404 once the redirect lookup below has also found nothing.

### Redirects, at step 2's end

Umbraco's redirect lookup is a *content finder*, which is to say it runs only
after every other finder has failed. Ours sits in the same place — the 404 branch
of `renderSite` asks `PublishedCache.redirect(host, pathname)` — with the same
consequence: a redirect can never shadow a page that exists. The rules live in the
cache's snapshot, so a publish, a cache instruction from another node, or a
redirect being written drops them together with everything else derived from the
published tree.

Matching order within a request is configured rules, in the order the site
declares them, then the rules an administrator wrote in the backoffice
(`@crombolo/simple-redirects`, [`bundles.md`](bundles.md)), then tracked
rules, newest first. A rule scoped to a hostname is
tried only against a request that hostname roots, and its pattern is the route
*below* the rooting document, keyed by that document's key rather than by the
hostname's name — so renaming `example.com` to `example.co.uk` leaves every
redirect below it working. Umbraco keys the same thing by the domain root's node
id, for the same reason.

A rule naming a document resolves through the cache at request time. That gives
two behaviours worth stating: two successive renames leave the oldest URL pointing
at wherever the page is *now* rather than chaining 301s, and a rule whose document
has been unpublished or deleted simply does not match, so the visitor gets the 404
instead of being sent somewhere that is no longer there.

The 301 carries the request's query string and is sent with `no-store,
must-revalidate`. Umbraco does both, the second deliberately: browsers cache 301s
hard enough that renaming a page and renaming it back would otherwise leave
anyone who saw the first answer stuck on the redirect.

**The tracker** captures the routes a branch answers on before a publish or a
move, compares them after, and records a 301 for each one that changed. It has to
be a before-and-after pair because a route is derived from names and tree position
and cannot be reconstructed afterwards — which is exactly why Umbraco uses a
notification pair (`ContentPublishing`/`ContentPublished`,
`ContentMoving`/`ContentMoved`) rather than a single hook. Recycle-bin moves are
excluded, as upstream. See `packages/server/src/redirects.ts`.

Reading those routes waits for a published cache that holds every change so far, which
on a large site is seconds. So a publish first asks the database, in its own transaction,
whether a page it publishes could take another address (story 945, `addressChanges`): its
name, its `umbracoUrlName` and the product it shows, in each language it publishes, against
what is live. Where none differs, no route is read. Where one does, the publish stops before
it writes, the routes are captured, and it runs again. In doubt it captures. A move, a sort
and a restore always capture. A workspace's publish captures the pages it renames or moves.

**A rule has one of three sources**, and the column is what orders them:
`config` for one the site declares in code, `manual` for one an administrator
added through the redirects bundle, `tracked` for one the tracker recorded. Only
`manual` is editable in the backoffice — the file owns a configured rule and the
tracker owns a tracked one, and the API says so rather than letting a change be
undone at the next boot or publish.

Sorting is tracked too, which Umbraco does not do. It normally changes no URL — a
segment comes from the name — but `HideTopLevelNodeFromPath` makes the *first* root
page `/` and the others `/<segment>`, so re-ordering the roots moves them. The
capture is by parent rather than by node there, because the write is on the parent
and the URLs that move belong to its children.

## Server code

A template is close to a React server component already: an async function that
renders on the server and awaits what it needs. Story 206 lets it do what a
Next.js App Router page does, with the same names (a table mapping each
convention is in [`writing-components.md`](writing-components.md), "Coming from
Next.js").

```tsx
// components/content-types/my-records.tsx
import { notFound, redirect } from '@crombolo/crombolo/navigation'
import { site } from '@crombolo/crombolo/server'

export default async function MyRecords({ member, searchParams }: PageProps<MyRecordsPage>) {
  if (!member) redirect('/sign-in')
  const { folder } = await searchParams
  if (typeof folder !== 'string') notFound('Choose a folder')
  const photos = (await site().media.children(folder)).unwrap()
  return <PhotoList photos={photos} />
}
```

### Ending a page early

`@crombolo/crombolo/navigation` mirrors `next/navigation`. Each function throws
from any component, layout or block, and the page answers its status:

| Function | Status | |
|---|---|---|
| `redirect(url)` | 307 | as in Next.js |
| `permanentRedirect(url)` | 308 | as in Next.js |
| `notFound(message?)` | 404 | as in Next.js |
| `forbidden(message?)` | 403 | as in Next.js |
| `unauthorized(message?)` | 401 | as in Next.js |
| `foundAt(url)` | 302 | the everyday redirect `umbracoRedirect` answers |
| `movedPermanentlyTo(url)` | 301 | |
| `seeOther(url)` | 303 | after a POST |
| `badRequest(message?, errors?)` | 400 | a request the page cannot use |
| `gone(message?)` | 410 | |
| `unprocessableContent(errors, message?)` | 422 | input that failed validation |

Throwing is safe here, unlike in Next.js's streamed responses: Crombolo renders
the whole page before it answers, so nothing has been sent when an outcome is
thrown. An outcome thrown after the render's time limit is ignored. Errors are
`{ field, message }[]`. A message is visitor-facing text for the status page.
Code that catches errors for its own reasons calls `rethrow(error)` first, as
Next.js's `unstable_rethrow`, so outcomes pass through.

A redirect target must be a path or an `http(s)` address. A protocol-relative
address (`//host`), any other scheme (`javascript:`) or a value with control
characters is refused as a template error, a 500, never sent as a `Location`.

### The request

- `await searchParams`, a page prop, is the query as Next.js 15 hands it: a
  name given twice is an array.
- `await cookies()` and `await headers()` from `@crombolo/crombolo/headers`
  are read-only. Outside a page render they throw, naming themselves.
- There are no `params`: a page's address comes from the content tree, and its
  content is `model`.

### `site()` and `Result`

`site()` from `@crombolo/crombolo/server` is the site's services acting as
whoever is asking. Each returns a `Result<T>`, either `Ok<T>` or an `Outcome`
tagged by status. Data code composes with `map`, `andThen` (and `mapAsync`,
`andThenAsync`), `match` (exhaustive over the statuses it can hold, or with an
`outcome` catch-all) and `Result.all`, and builds failures with
`Outcome.notFound()`, `Outcome.forbidden()` and the rest. These are values:
only the navigation functions and `unwrap()` throw. A component ends the chain
with `unwrap()` (the value, or the outcome thrown) or `unwrapOr(fallback)`.

- `site().media.get(key)` and `site().media.children(folderKey)` answer only
  what the visitor may read ("Protected media", below). Anything else is
  `notFound`, never `forbidden`, so code cannot learn a protected file exists.
- `site().queries.<module>.<name>(…)` runs one of the site's named queries
  (below).
- `site().members` reads and changes members ("Members", below).
- `site().entries.store(type, form)` keeps what was sent as an entry (story 743), from an action, a
  route, a job or an event handler, never from a page's render
  ([forms](forms.md#storing-an-entry-from-an-action-story-743)).
- `site().email.send({ to, subject, … })` and `site().http.post(url, body)` send an e-mail and tell another
  service something (story 746), from the same places, in the background once the work that asked has
  finished ([forms](forms.md#what-a-submission-does-story-746)).
- `site().extension('acme-crm').handoff({ … })` calls a function an extension offers (story 750), from the same
  places and in the background too ([forms](forms.md#a-function-of-an-extension-story-750)).
- In preview the visitor is the previewing editor, with no member. Templates
  are trusted code; the scoping keeps one member's page from reaching another
  member's data by mistake, not a sandbox.

### Background jobs

Work that does not fit in a request, such as an import, a nightly export or a
batch of e-mails, runs as a **background job** (story 187). The site lists job
modules in its config, as it lists `queries`; each export is a job, queued as
`<module>.<export>`.

```ts
// jobs/imports.ts
import type { TablesDatabase } from '@crombolo/crombolo'
import type { JobInfo, SiteServices } from '@crombolo/crombolo/server'
import type { tables } from '../crombolo.config.ts'

export async function runBatch(
  payload: { batchId: number },
  { db, job }: { db: TablesDatabase<typeof tables>; site: SiteServices; job: JobInfo },
) {
  const rows = await db.selectFrom('import_row').selectAll().where('batch_id', '=', payload.batchId).execute()
  for (const [i, row] of rows.entries()) {
    if (job.signal.aborted) throw new Error('stopping') // queued again, to carry on later
    await importRow(db, row)
    if (i % 1000 === 0) await job.progress(i, rows.length)
  }
}
```

```ts
// crombolo.config.ts
import * as imports from '#jobs/imports.ts'

export default defineConfig({
  database: { tables },
  jobs: { imports },
  schedules: [
    { job: 'imports.sweep', cron: '0 2 * * *', timezone: 'Europe/London' },
  ],
})
```

- **Queued** from a route, a page or another job with
  `site().jobs.enqueue('imports.runBatch', { batchId })`, which answers the
  job's id; `site().jobs.status(id)` reads how it is going (state, attempts,
  progress, last error), for a screen to show. A job queues another with
  `job.enqueue(name, payload)`.
- **A payload is at most 64 KB of JSON**, refused when it is queued. Keep the
  data in the site's own tables, or files, and pass its key.
- **What a job is given:** the site's tables as `db`, `site()` as a visitor
  with nobody signed in, and `job`: its `id`, `attempt`, who queued it, a
  `signal` that aborts when the node is stopping, `progress(done, total, note)`
  and `enqueue`. Nothing acts as the site: a job reaches no more than a page
  for a visitor does, but for `site.content` and `site.members`, which act as the API
  users the config names. Who queued it is recorded, shown to administrators, and
  grants nothing.
- **Where it was queued from** (story 725): a job queued by a post from a workspace or a
  preview carries that post's `preview` and `workspace`, and what it wraps in `interceptable`
  is intercepted as in the post; one queued on the live site, by a schedule or by nothing
  performs it ([Performed only on the live site](actions.md#performed-only-on-the-live-site)).
- **Run** on a node that owns writes (`all` or `api`), one job at a time per
  node, claimed so two nodes never run the same one. A job that throws is
  tried again after 30 seconds, then a minute, two, four, up to an hour
  between, five times in all; then it is failed and kept with its error. A try
  whose node died counts as one, so a job that brings its server down is failed
  after five.
- **Only where its code is** (story 964): a node takes no job whose code it
  hasn't, nor an event its config doesn't handle, so during a deploy one waits
  for a server that has it. One no server has had the code for in a day is
  failed, saying so. A bundle that is off keeps its jobs.
- **Stopping** aborts the running job's `signal`. A job that finishes, or
  throws, within ten seconds is done or queued again; one that has not is put
  back in the queue without counting the attempt. A node that dies leaves its
  job to be queued again two minutes after its last heartbeat. A node that was
  only out of touch for that long has lost the job: its `signal` aborts, and
  nothing it does then changes the job or sends what it asked to send.
- **Schedules** are cron's five fields, read in an IANA timezone (UTC when none
  is named), so 02:00 stays 02:00 local across daylight saving. Exactly one
  node queues each occurrence, in the transaction that marks it run. After downtime a missed occurrence runs once,
  however many were missed; `missed: 'skip'` drops it instead. A new schedule
  waits for its first occurrence.
- **Refused at boot:** an export that is not a function, one function listed
  under two names, a schedule naming no job, and an expression or zone that
  does not parse.
- **What a job sends** with `site.email.send` and `site.http.post` leaves once the job has finished,
  so one that throws and is tried again sends once. Each is a job of its own, owned by `crombolo:sends`
  and run beside the site's, so a long import holds back no e-mail (story 746).
- **Settings → Background jobs** lists every owner's jobs, the site's and its
  bundles', newest first, with their progress and errors; a failed one can be
  run again by hand, which is audited. Done jobs are kept a week.
- **One queued with a form's entry** goes with it: it is deleted with the entry, and once done keeps
  nothing of what it was given. A payload that has an entry's key in it is that entry's
  ([forms](forms.md#deleting-an-entry-story-764)). One deleted before it ran, or as it was queued, has no
  status.

### Writing content

`site().content` (story 298) reads and writes pages as an API user, named in the config by its
client id, so a route that takes a visitor's submission or a job that imports listings needs no
call to the Management API:

```ts
export default defineConfig({
  content: { actAs: 'crombolo-back-office-site-code' },
})

const made = await site().content.create({
  parent: listingsKey,
  contentType: 'listing',
  name: 'Harbour view',
  values: { title: 'Harbour view', price: '450000' },
})
if (made.isOk()) await site().content.publish(made.value.key)
```

- **Values by alias.** A property that varies by culture takes `{ 'en-GB': …, 'fr-FR': … }`, or a
  plain value with `culture`. `get` and `children` answer the draft in the same shape, with its
  name (one per culture where the type varies) and whether it is published.
- **Through the document operations** the Management API uses, so the API user's permissions,
  start nodes and languages bound what the code may do, values are checked as the back office
  checks them, and approval workflows apply.
- **Answers:** `forbidden` outside the API user's rights, and for every write when no `actAs`
  is set; `unprocessableContent` with the fields for a value that cannot be placed, and for a
  publish missing a required value; `badRequest`, saying so, for a publish a workflow holds for
  approval; `notFound` for a page the API user cannot see.
- **Where it writes:** a route, an action, a job or an event handler. A page render only reads,
  and a write from one answers `forbidden`. A bundle's routes do not act as the site.
  On a workspace's site a route's and an action's writes are the workspace's changes.
- **In Main it doesn't change a live page** (story 1119): where the site names no workspace, `create`,
  `publish`, `unpublish`, `delete` and an `update` of a page that isn't live are written there. An
  `update` of a live one answers `badRequest`, saying so.
- **Audited** as the API user, the entry naming the code: `Through route POST /listings`,
  `Through action listings.publish`, `Through job imports.nightly`,
  `Through event Crombolo.ContentPublish`. Notifications say the same.
- **Refused at boot:** an `actAs` that is no API user's client id.

### A member's password reset

Story 282. The site's reset page, `members.resetPasswordPage`, and wherever it asks for a
link, use the forms from `@crombolo/crombolo` (details in `operations.md`, "A member resets
their password"):

```tsx
import { ForgotPasswordForm, ResetPasswordForm } from '@crombolo/crombolo'

export default async function ResetPage({ searchParams }: PageProps) {
  const { token, memberResetFailed } = await searchParams
  return (
    <main>
      {memberResetFailed === 'expired' ? <p>That link has expired. Ask for another.</p> : null}
      {token ? (
        <ResetPasswordForm token={String(token)} returnUrl="/sign-in" />
      ) : (
        <ForgotPasswordForm returnUrl="/account/reset-password" />
      )}
    </main>
  )
}
```

A refusal comes back to the page with `memberResetFailed=password` (the token kept) or
`expired`; a reset goes on to `returnUrl` with `memberPasswordReset=1`. Reading
`searchParams` makes the page personal, so it is never cached with someone's token.

### Members

`site().members` (story 207) acts as whoever is asking:

| Where the code runs | Acts as | Reaches |
| --- | --- | --- |
| A page, or a member's request to a route or an action | the signed-in member | their own record only: `member-can-view` properties to read, `member-can-edit` to change |
| The same, nobody signed in | the visitor | nothing: every call answers `forbidden` |
| A job or an event handler | the API user `members.actAs` names | any member, if its groups hold Members; sensitive properties only with Sensitive data. Without `actAs`, `forbidden`, whoever queued the job |

```ts
export default defineConfig({
  members: {
    actAs: 'crombolo-back-office-site-code',
    groups: { selfService: ['Members'], managed: ['Moderators'] },
  },
})

const me = (await site().members.me()).unwrap()
const saved = await site().members.update(me.key, { properties: { address } })
if (saved.isOk()) await site().members.addToGroups(me.key, ['Members'])
```

- **Reading:** `me()`, `get(key)`, `byEmail(email)`, `byUsername(username)`, and
  `list({ group, type, approved, text, since, after, take })`, a page at a time: pass
  each page's `next` as `after`. A member listing, or asking for anyone else, is
  `forbidden` before the database is read.
- **Changing:** `update(key, { name, email, properties })`, checked as the back office
  checks it: `unprocessableContent` with the fields. A property set to null is
  cleared, the rest are kept, and one the caller may not change is `forbidden`. A save
  that meets another is `badRequest`, to try again.
- **A member never changes their own e-mail or deletes themselves.** A site that offers
  either verifies it and queues a job.
- **Groups:** `addToGroups(key, names)` and `removeFromGroups`. A member may change
  `selfService` groups; jobs and staff those and `managed` ones; nobody's code any
  other. A listed group that does not exist is an error in the log and in health, and nobody can
  be added to it until it is made (`crombolo members groups new`).
- **Registering:** `register({ email, name, username, password, type, properties })` makes a member, as
  a sign-up form does, whoever is asking (story 726): of `type`, else the type members register as. An
  e-mail or a sign-in name another member has, or a password the policy refuses, is
  `unprocessableContent`. `properties` (story 742) are checked as `update` checks them: those the type
  lets a member edit, the rest `forbidden`, and with any given, all that the type makes mandatory. A
  job may set what its API user may. Nothing here signs a member in: they use the sign-in form.
- **`delete(key)`** is for good: members have no recycle bin.
- **Where it writes:** a route, an action, a job or an event handler. A page render
  only reads, and a bundle's routes do not write as the site.
- **Audited** as the member or the API user, naming the fields and the route, action,
  job or event.
- **`member.properties`** holds the signed-in member's `member-can-view` properties,
  without a call. A change to which those are reaches it within five seconds.

On a staff screen's route `site().members` acts as the signed-in user, with their
Members permissions ("Staff screens" below).

### Content events

`events` in the config handles content events by the names webhooks use (story 298):

```ts
export default defineConfig({
  events: {
    'Crombolo.ContentPublish': async (event, { db, site, job }) => {
      await db.insertInto('listing_index').values({ key: event.key }).execute()
    },
  },
})
```

- **Each event is a site job,** `crombolo:event`: the outbox dispatcher, which feeds webhooks and
  bundles' handlers, queues one per event the site handles, so it runs once per cluster, on a
  node that owns writes, retried on the jobs' back-off and listed with the site's other jobs.
  One raised by a change a request made off the live site runs in that request's place, so what
  its handler wraps in `interceptable` is intercepted (story 725,
  [Performed only on the live site](actions.md#performed-only-on-the-live-site)).
- **A handler gets** the event (`alias`, `key`, `contentType`, `cultures`, and `actor` with its
  kind and name), the site's own tables as `db`, `site()` and the job.
- **A handler that writes** does so as the API user, through `event <alias>`. A change it makes
  to the page it was called for is not handed to the site's handlers again, so a handler can
  stamp its own page without calling itself; webhooks and bundles still hear it.
- **Refused at boot:** an event this site does not raise, and a handler that is not a function.

### Named queries

The site's own tables ([`data-model.md`](data-model.md#custom-tables)) are
queried through **named queries** (story 189): modules the config lists, each
export a query. A query is handed the site's tables as a Kysely handle, typed
from their steps, and who is asking; it returns a `Result`.

```ts
// queries/observations.ts
import { ok, Outcome, type QueryCaller } from '@crombolo/crombolo/server'
import type { TablesDatabase } from '@crombolo/crombolo'
import type { tables } from '../crombolo.config.ts'

type Db = TablesDatabase<typeof tables>

export async function forSpecies(db: Db, caller: QueryCaller, speciesId: number) {
  const rows = await db
    .selectFrom('observation')
    .select(['id', 'seen_at'])
    .where('species_id', '=', speciesId)
    .orderBy('seen_at', 'desc')
    .limit(50)
    .execute()
  return rows.length > 0 ? ok(rows) : Outcome.notFound('No sightings yet.')
}
```

```ts
// crombolo.config.ts
import * as observations from '#queries/observations.ts'

export default defineConfig({ database: { tables }, queries: { observations } })

declare module '@crombolo/crombolo/server' {
  interface Register {
    queries: { observations: typeof observations }
  }
}
```

```tsx
const sightings = (await site().queries.observations.forSpecies(id)).unwrap()
```

- **The handle and the caller are supplied.** `db` reaches the site's tables
  and nothing else. `caller.member()` is the signed-in member, if any, and
  asking makes the page personal; `caller.user()` is the back-office user on a
  staff screen's route (story 431), with their key, name, e-mail and groups by
  alias, and undefined anywhere else; `caller.locale` is the page's language, or
  null outside a page. One query serves pages and staff, and refuses either.
- **Typed from the config** through the `Register` declaration: the call takes
  the query's arguments after `db` and `caller`, and answers its `Result`.
  Without it, `site().queries` is untyped.
- **Refused at boot:** an export that is not a function, one function listed
  under two names, a module name that is not a name, and queries with no
  `database.tables` to query.
- **A query that throws,** or returns something other than a `Result`, fails
  the page as an error, naming it: `site().queries.observations.forSpecies
  failed: …`. Calls run inside the render, so the render's time limit covers
  them.
- **Islands** do not call queries: they reach the server through a route or an
  action.

### Staff screens

Story 431. Staff moderate, correct and export what members record through screens of
the site's own, which read and change the same tables its pages do. A section in the
config is a grant of its own, with places in the row under the header, as Content's,
each a menu of screens beside the one it opens:

```ts
// crombolo.config.ts
export default defineConfig({
  backoffice: {
    sections: [
      {
        alias: 'observations',
        label: 'Observations',
        places: [
          {
            alias: 'records',
            label: 'Records',
            menu: [
              { alias: 'review', label: 'Awaiting review', module: './backoffice/review.ts' },
              { alias: 'all', label: 'All records', module: './backoffice/all.ts' },
            ],
          },
        ],
        routes: [
          route('records/:id', {
            async PATCH(request, { params, site, principal }) {
              const { note } = await request.json()
              return site().queries.observations.correct(Number(params.id), note)
            },
          }),
        ],
      },
    ],
  },
})
```

```ts
// queries/observations.ts: the page and the screen call the same query
export async function correct(db: Db, caller: QueryCaller, id: number, note: string) {
  const user = await caller.user()
  if (!user?.groups.includes('moderators')) return Outcome.forbidden()
  await db.updateTable('observation').set({ note, corrected_by: user.email }).where('id', '=', id).execute()
  return ok({ id })
}
```

```ts
// backoffice/review.ts: the screen, the site's own code
import { LitElement, html } from '@umbraco-cms/backoffice/external/lit'

export default class Review extends LitElement {
  async correct(id: number, note: string) {
    const base = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
    await fetch(`${base}crombolo/api/site/observations/records/${id}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ note }),
    })
  }
  render() {
    return html`<uui-box headline="Awaiting review">…</uui-box>`
  }
}
customElements.define('observations-review', Review)
```

- **The section is a grant:** `Site.Section.<alias>`, offered in each user group's
  Access beside the back office's own areas. Its address is `section/<alias>`, and a
  screen's `section/<alias>/<place>/<screen>`, which reloads to it.
- **A screen is the site's own code:** a module whose default export is a custom
  element, which it defines. Each module and what it imports is built for the browser
  when first asked for (again as files change in development), with
  `@umbraco-cms/backoffice/*` left to the back office, into `.crombolo/site/backoffice/`,
  and only that build is served, at `<back office>/crombolo/site/<path>`. It is trusted
  as the site's pages are: no grant, no panel. Code that calls the browser's `confirm`,
  `alert` or `prompt`, or makes a dialog on the page, is not built: the sections are
  left out, and the log says why.
- **Routes** answer `<back office>/crombolo/api/site/<section>/<path>`, a path relative
  to the section's, and only to someone signed in to the back office who holds the
  section: 401 and 403 before any of the site's code runs. A `web` node serves none of
  it. A handler is given what a site route is, `principal`, and `site()` acting as the
  user: `queries` with `caller.user()`, `members` with their Members permissions,
  `content` as them, `jobs` queued by them. A throw answers a problem with a reference,
  logged under it; a write is audited through `back-office route <method> <path>`.
- **Packed** in the site package with the rest of the site's code, by the globs in
  `crombolo.code`; an extension carries none.
- **Refused at boot:** an alias that is not lowercase letters, digits and hyphens, one
  that takes a back office section's address, a place or screen named twice, a module
  that is not in the site, and a section an extension claims too, naming both.
- **The person's workspace** (story 553): a screen reads it and chooses another with
  `@crombolo/crombolo/workspace`, and hears `crombolo:workspace-chosen` as it changes
  ([`extensions.md`](extensions.md), "The person's workspace"). A switch opens the section
  again in the new workspace; with `followsWorkspace: true` it is left open, keeping its
  screens' state, and they follow the event themselves.
- **Publishing** (story 785): a screen or panel saves a page, takes it down or brings it back in a
  workspace, and publishes that, with `@crombolo/crombolo/publishing`, each one request, as the back
  office's own buttons do. The work goes into the tab's workspace, or one named with `into`. Main
  takes a page only as a workspace is published, so a call for a page with no workspace is refused,
  saying so (story 1119). A page goes live with its workspace: `bringBack` sets one taken down to go
  live with it (story 793), and `publishWorkspace` publishes it. What a workflow covers is then sent
  for approval (`send: false` keeps it unsent, `note` goes with it), and `dryRun` answers what it
  would do, writing nothing. A page open in the tab's editor is saved with what is typed in it, every
  language and any upload, and the editor opens it again as saved. Each call answers `done`, `sent`,
  `needs-approval` or `refused`, a refusal naming `keptIn`, the workspace that holds the work, and
  throws only where it could not ask: signed out, or no answer. The calls may change in a minor
  release until story 618:

  ```ts
  import { publishWorkspace, saveDraft } from '@crombolo/crombolo/publishing'

  class Hours extends HTMLElement {
    connectedCallback() {
      const button = document.createElement('button')
      button.textContent = 'Publish the hours'
      const said = document.createElement('p')
      button.addEventListener('click', async () => {
        const page = this.dataset.page ?? ''
        const saved = await saveDraft(page, { into: { name: 'Opening hours' } })
        const answer =
          saved.outcome === 'done' && saved.workspace
            ? await publishWorkspace(saved.workspace.key)
            : saved
        said.textContent =
          answer.outcome === 'done'
            ? 'The hours are live.'
            : answer.outcome === 'refused'
              ? answer.reasons.join(' ')
              : `${answer.name} waits.`
      })
      this.append(button, said)
    }
  }
  customElements.define('site-hours', Hours)
  export default Hours
  ```

  | Call | Options |
  |---|---|
  | `saveDraft(page, …)` | `values`, the Management API's model of a page; `into`, `{ key }` or `{ name }` of a new workspace |
  | `unpublish(page, …)` | `cultures`; in the tab's workspace |
  | `bringBack(page, …)` | `cultures`; in the tab's workspace |
  | `publishWorkspace(workspace, …)` | the workspace's key; `at`, a time for all of it to go live |
  | `publish(page, …)`, `schedule(page, …)` | refused since 0.118.0, as a page goes live with its workspace and has no time of its own |

  Each also takes `send`, `note`, `withoutApproval` (an administrator's reason, where the site
  allows it) and `dryRun`.
- **Panels of the site's own** (story 437): `backoffice.panels`, each an alias, a label,
  an icon and a module, is a side panel beside every section, opened from its toggle in the
  header and kept open as one moves about (story 182). Each is a grant of its own,
  `Site.Panel.<alias>`, offered in Access, and may have routes below
  `<back office>/crombolo/api/site/<alias>/`, behind it, as a section's are:

  ```ts
  backoffice: {
    panels: [{ alias: 'help', label: 'Help', icon: 'icon-help', module: '@acme/host/backoffice/help.ts' }],
  }
  ```
- **Code as the back office starts** (story 438): `backoffice.entryPoints`, modules of the
  site's own each exporting `onInit(host, extensionRegistry)`, run for everyone signed in to
  the back office, and register what they need: a context that watches the open workspace,
  a card on *Your profile*, a header app. A panel with `everyone: true` needs no grant,
  is in nobody's Access, and its routes answer anyone signed in.

  ```ts
  backoffice: { entryPoints: ['@acme/host/backoffice/start.ts'] }
  ```
- **A module from a package** (story 437): a screen's or panel's module is a path in the
  site, `./backoffice/review.ts`, or a package specifier the site resolves as its imports
  do, `@acme/host/backoffice/help.ts`, so a config composed in a wrapper package brings its
  own. Only a package the site depends on provides one; an absolute path, or one climbing
  out of the site, is refused, and one that does not resolve stops the boot, naming it.
- **What a screen draws** is its own: a map, a chart, a table it pages. An extension's
  screens are described instead ([`extensions.md`](extensions.md), "Screens"), and an
  extension declares a section in the same shape, its screens by id.

### Status pages

`pages` in `crombolo.config.ts` names a page in the content tree, by path, for
each status a visitor can be shown:

```ts
export default defineConfig({
  pages: {
    notFound: '/not-found',          // 404, and any address nothing answers
    unauthorized: '/sign-in',        // 401
    error: '/something-went-wrong',  // 400, 403, 410, 422 and 500
  },
})
```

- A path resolves as a request for it would, on the request's hostname, and
  renders in the request's culture. A rule list, `[{ path, host?, culture? }]`,
  picks one per hostname or language, the most specific match winning.
- The page renders in its own template, with the outcome's status, at the
  address the visitor asked for. It is not a redirect. Its template reads
  `usePage().outcome`: `status`, `name`, `message`, `errors`, and for a 500 a
  `reference` and, when allowed, `details` (message, `location`, `stack`).
- `pages.notFound` wins over Search & sharing's not-found page
  (`seo.notFoundPage`, a page key), which still answers when `pages.notFound`
  is unset.
- A path that resolves to nothing, or a status page that fails or itself
  throws an outcome, falls back to a generic page for the status, once. The
  boot logs a warning for each configured path no page answers. An address
  nothing answers, on a site with no not-found page at all, keeps the plain
  `Not Found`.
- A server error logs a reference with its stack, and the page shows the same
  reference. `CROMBOLO_SHOW_ERROR_DETAILS` (`errors.showDetails`), on in
  development and off otherwise, also shows the message, the template's file
  and line, and the stack.

### Caching, inferred

A page that reads nothing about the request is cached exactly as before
(["Behind a CDN"](operations.md)). One that awaits `searchParams`, calls
`cookies()` or `headers()`, or reads media from `site()` that is closed to
strangers, is sent `private, no-store`, as reading request-time values makes a
Next.js route dynamic. A page rendered for a signed-in member is too, but only
when it depends on them (story 263): when a views snapshot is taken, each view
file is checked once for any mention of `member`, and a page depends on the
member only when a file it used, its template, its layouts, its blocks or
anything they import from the views, mentions it. A page that does not is the
same for a member as for anyone, and is shared. A page that does carries
`Vary: X-Crombolo-Member` ("Behind a CDN", in `operations.md`). Reading the
member's anti-forgery token, as an action's form does, makes the page theirs.
Code imported from a package is not checked: a package that reads the member
through `usePage()` must be given it as a prop by a view, which then mentions
it.

Handing `searchParams` on, as spreading a page's props does, reads nothing;
only awaiting it does. Reading `member` on a signed-out request does not make
the page personal, for the same reason: spreading props reads every one.

A template's route segment config overrides the inference:

- `export const dynamic = 'force-dynamic'`: always personal;
- `export const dynamic = 'force-static'`: `cookies()`, `headers()` and
  `searchParams` are empty and `member` is undefined, so the page can always
  be shared, even with a member signed in;
- `export const revalidate = <seconds> | false`: the page's lifetime,
  overriding its content type's and the site's, while a page's own "Keep
  copies for" still wins. `0` keeps nothing; `false` keeps it a year, for a
  CDN that purges by tag.

### Metadata

An optional `export async function generateMetadata(props)` returns the part
of Next.js's `Metadata` that `<SeoHead>` writes: `title`, `description`,
`alternates.canonical`, `alternates.languages`, `robots` and
`openGraph.images`. Each value given wins over the page's own search and
sharing fields. It runs before the page, in its render, so it may await
`searchParams` or call `site()`, and may throw an outcome.

### Folder templates

A component may be a folder, as a Next.js route is: the alias `shared/my-records`
resolves to `shared/my-records.tsx` or `shared/my-records/page.tsx`, the file
winning if both exist, so its own parts can sit beside it.
`crombolo components new --folder` makes one. In `content-types/` and `emails/`,
where each file is one component, `page.tsx` is a component named `page`.
Next.js's `not-found.tsx` and `error.tsx` beside a page are not supported; the
status pages and the message an outcome carries cover them.

## URLs

Segment generation: the `umbracoUrlName` property if set, else the published name,
run through a URL-segment helper (diacritic folding, lowercase, `-` separators,
culture-aware). Pluggable, as upstream.

Resolution walks the tree segment by segment, **checking that each ancestor is
published in the requested culture** — an unpublished ancestor breaks the route.
URLs follow Umbraco's default `HideTopLevelNodeFromPath = true`: the first root
page (by sort order) is `/`, any other root page is `/<segment>`, and no root's
segment appears in the URLs below it, so Home's child is `/about-us`, not
`/home/about-us`. Where two pages claim one URL, the shallower and then the
first-sorted wins, as Umbraco resolves it.

**Showing the top level** (`HideTopLevelNodeFromPath = false`) is
`urls: { hideTopLevel: false }` in `schema/schema.ts`, or the
**Page addresses** dashboard in Settings, which writes that file — read-only
where the schema files are. Every path then starts with its top-level page's
segment, the first one's included (`/home/about-us`); `/` still answers with
the first top-level page. The setting is synced into the database
(`key_value`, `crombolo:urls`) like the rest of the schema, and is hashed only
when it is not the default, so sites that predate it kept their hash.

**Right-to-left cultures** keep the page's own segment first, as Umbraco does:
it gathers a path from the page upward and reverses it into root-first order
only for a left-to-right culture. Whether a culture is right to left comes from
`Intl.Locale`'s text direction (`isRightToLeft`), as .NET's
`TextInfo.IsRightToLeft` decides it.

**Changing the setting moves every URL**, so it is tracked as a rename is.
Whichever applies the change — a sync from the files, at boot, from the
watcher or the schema import, or a save in Settings — builds a second view of
the published cache with the old setting, captures every route from it, and
hands them to the redirect tracker against the routes the site has now. Each
page that moved answers its old URL with a 301. Story `110`.

## Property values

Structured editors hand the client an object, not text. Their values are stored
as JSON text and parsed on the way back out, by editor alias
(`JSON_VALUE_EDITORS` in `@crombolo/core`), as Umbraco's value editors do.
Rich text is always `{ markup, blocks }` for the editor, including a legacy plain
HTML string, and its markup for a template — `{ markup, blocks }` when it holds blocks, so
they reach the view and the Delivery API (story 456) — so `model.html('bodyText')`
renders it. An upload is stored as its path and edited as `{ src }`; true/false
reads back as a boolean; a date is the wall-clock time the picker sent, the same on
a server in any time zone (story 286). An element
picker stores a bare `Guid[]` — keys, not the `umb://…` udis a content picker
stores — which is why `Umbraco.ElementPicker` is in `JSON_VALUE_EDITORS`.

What a template receives is converted on read, through a context the published
cache supplies (`@crombolo/render` `values.ts` and `media.ts`):

| Editor                  | `model.value()`                                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Content Picker          | the published page, or null                                                                                 |
| Multinode Treepicker    | a promise of the published pages and media items, in order                                                  |
| Element Picker          | `PublishedElement[]`, always a list, dropping any not published in the page's culture; each has its `name`, in that culture |
| Multi URL Picker        | a promise of `Link[]`, with page and media URLs resolved                                                    |
| Single Block | one item, as a list's are, or `null` when there is none (story 345). `<Blocks>` takes it as it takes a list |
| Block List / Block Grid | items with `content` and `settings` as `PublishedElement`s (same `value()`, `name` is `null`, as a block has none, and `contentType.alias` names the element type); grid items add spans, `areaGridColumns` and areas (with their alias and spans), and the list carries `gridColumns`. `<Blocks>` renders them (see "Blocks"). A block whose element type varies by culture shows its values in the page's culture, its invariant ones otherwise, and a block not exposed in that culture is left out, as Umbraco 13+ reads it (story 456) |
| Media Picker            | a promise of `MediaWithCrops`, one or a list as the data type says; `await model.media(alias)` always lists |
| Image Cropper           | `ImageCropperValue` (`src`, `crops`, `focalPoint`, `cropUrl()`)                                             |
| Rich text               | the markup, with `/{localLink:…}` links resolved (`#` when gone), each image's `src` the address of its item's file now, and `{#key}` read as words; a promise when a link or an image names media. Rich text holding blocks is a `RichTextValue` instead (story 456): printed, its markup; its `blocks` the items it places, read as a list's are, so a view renders them beside it |
| Text box / Text area    | the text, with `{#key}` read as words                                                                         |
| Markdown                | its HTML, GitHub-flavoured (`marked`), as Umbraco's converter gives it, on a page and in a block; `null` when empty. The Delivery API gives the same HTML as a string, and search reads the Markdown's words, not the HTML (story 357) |

References to anything unpublished or deleted are dropped.

**Dictionary words in a value (story 297).** `{#key}` in a text box, a text area or rich text,
at the top of a page or inside a block, reads as the dictionary item's words in the page's
culture, then its fallbacks, then as the item's name; a key naming no item stays as written.
It is the forms' syntax ([`forms.md`](forms.md)), resolved by the value context's `word`, so
templates and the Delivery API read the same words, and rich text gets them escaped. Search
indexes the words of each culture (`dictionaryWords` in `@crombolo/data`), and changing,
renaming or deleting an item queues the pages naming it. In the back office, a text box or text
area whose whole value is one `{#key}` shows it as a chip: `crombolo-dictionary-words`, from
`dictionary-words.js`, which the fork's two editors put their input in. Clicking the chip opens the
item's words in every language, at `<backoffice>/crombolo/api/dictionary/words/<name>`; anyone
signed in reads them, and Translation or Settings changes them. A block label's `{#key}` reads a
back office term first, then the dictionary item's words. `crombolo
generate` types all of these, down to a block editor's element types.

Umbraco denormalises segments into `document_url` / `document_url_alias` for
throughput. We defer both and walk the tree; the tables are a pure optimisation
with a rebuild signature, and can be added when profiling asks.

Outbound URL generation goes through a provider chain with modes
`Default | Relative | Absolute | Auto`, and cultures that are not published
resolve to an explicit "unroutable" marker rather than a broken link.

### Domains

Culture and hostnames live in `domain` (migration 010): hostnames, with an
optional path prefix, that root the site at a document in a culture, plus an
optional wildcard (`*<node id>`) that only sets the culture of a branch. A
request takes the longest hostname and prefix that match its host; the rest of
its path routes below that document, which is `/` there. A page under a
hostname reports a protocol-relative URL (`//example.com/about`). A host with
no domain routes as above. The request's culture reaches the view as
`culture`.

#### Where they come from: `domains.ts`

A hostname is the one piece of site metadata that differs in every environment,
so it is neither content nor schema. A site may keep `domains.ts` beside
`crombolo.config.ts`, in the same form as the types (story 502), its languages imported:

```ts
import { siteDomains } from '@crombolo/crombolo/schema'
import { frFR } from './schema/languages.ts'

export const domains = siteDomains([
  { node: '/', host: '${SITE_HOST}' },
  { node: '/Home/French', host: 'fr.harbourstone.example', culture: frFR },
])
```

`node` is a content path, a node uuid, or `/` for the site's root page — refused
rather than guessed at when more than one page sits at the root. `${VAR}` is
read from the environment when the file is applied, which is how one committed
file serves development, staging and production; a variable that is not set
there leaves that hostname unbound and says so, rather than binding a
half-built name that answers for nobody. A culture may be left out, and the
hostname then serves the site's default one.

A save from the dialog or `crombolo domains set` changes it where it differs, keeping
its comments, and keeps what it replaced as `domains.ts.bak`. Signed in, the commands keep to the
pages you may open ([operations.md](operations.md), "What you may read").

**The file is the truth.** Boot converges the `domain` table onto it, so
deleting an entry unbinds that hostname — the same bargain
`syncConfiguredRedirects` makes for rules declared in the config. Each entry
states a page's *whole* assignment, so two entries naming the same page in
different words (`/` and `/Home`) are refused rather than silently replacing
one another. A site with no `domains.ts` is left alone entirely: nothing to
converge onto means the backoffice stays the only way, as it was before.

Applying the file — at boot, after a push, or from `crombolo domains` in another
process — posts a cache instruction when the bindings changed, signed by nobody,
so every running node rebuilds its routing, the one it ran in included. Applying
the same file again changes nothing and says nothing.

`crombolo domains` prints what the file declares, what each `${VAR}` comes to
here, and what is actually bound. `domains set` and `domains clear` write the
file *and* apply it, keeping the file they replaced so `domains undo` puts it
back — a wrong hostname takes a site off the air, since a root page with one
answers on nothing else. `domains apply` is what a deploy step runs; it is what
boot does.

A save in the backoffice's own dialog writes the file too, so the next boot does
not undo it, and says so in the notification it returns. Only that page's
entries are rewritten: regenerating the file from the database would resolve
every `${VAR}` in it into whatever this machine happens to have, baking one
environment's hostnames into a file meant for all of them.

### Cultures

A page that varies by culture routes and renders per culture. A hostname
serves its own culture: `da.example.com` → the Danish view, where a page's
name, URL segment (its culture's `umbracoUrlName`, else its culture's name)
and URL are Danish, and a page not published in Danish does not exist. Without
a hostname, routes are the default language's; a varying page's URL in another
culture with no hostname for it is `#`, Umbraco's unroutable marker.

A hostname can be a path alone (story 290): `host: '/es'` in `domains.ts`
serves that culture under `/es` on every hostname and port, so one file works
on localhost and in production, and the page's URLs stay relative. The default
language stays at the root with no entry of its own. A value in a content file
for a property that varies goes under its culture in `values`
(`values: { 'es-ES': { … } }`), the default language's included.

A Library element reads its values in the page's culture, then its fallbacks,
as a page does. A form is one form in every language, with labels that name
dictionary items ([`forms.md`](forms.md)).
`seoFields` does not vary by culture: a translated site passes `description` to
`<SeoHead>` from a field that does, as `sites/crombolo-demo` does. Invariant
pages appear in every culture. `GetDocumentUrls` lists one URL per published
culture.

`fallback: 'language'` walks the culture's `fallbackIsoCode` chain, stopping at
a cycle. The dictionary follows the same chain: templates receive
`dictionary(key)`, the item's translation in the page's culture, then its
fallbacks, else `''` (Umbraco's `GetDictionaryValue`).

## The published cache

Published only — drafts are never cached. The writing node invalidates its own
cache after the change commits. Every other node learns of the change through
the content checkpoint (story 174, below).

**Two caches** (story 197). The page snapshot holds pages, elements, domains,
the dictionary and redirects, and is rebuilt whole when any of them changes.
Media is held apart, in the media cache below, item by item: a library of
millions of files is never loaded, and an upload never rebuilds the pages.

| A change to | The page snapshot | The media cache |
| --- | --- | --- |
| a page, an element, a domain, the dictionary, a redirect, URL settings | rebuilt | kept |
| a media item: saved, created, moved, sorted, trashed, restored, deleted | kept | drops the item, and everything below a moved one |
| an item's own access settings | kept | drops the item |
| the schema, a bundle or site import, a revert, `crombolo cache rebuild` | rebuilt | emptied |
| anything a server missed (a gap, or more than 5,000 changes behind) | rebuilt if pages changed | emptied |

**Who waits for a rebuild.** A reader (`snapshot()`) is answered from the
previous snapshot while a rebuild runs; one that starts a rebuild waits at most
`readerGraceMs` (50 ms) for it (stories 175 and 230). A write waits with
`fresh()` for the build that holds it, so the editor sees their change; so does
code that changes content outside a request and reads straight after. On a
workspace's site every reader waits (`readersWait`): they are the people
changing it, and a page just made there must be there. So does every reader while
the snapshot before holds no page, so that a new site's first visitor is not told
that nothing is published.

### The media cache

`MediaCache` (`packages/render/src/media-cache.ts`) answers `byKey`, `byKeys`
and `byUrl`, all asynchronous, from a least-recently-used map of
`PublishedMedia` held within a memory budget.

- **Filled by indexed queries.** A miss reads the item by its node key, or by
  the `/media/…` address `content.file_url` indexes (story 196), with its
  current values and its own access settings: `createMediaSource` over
  `DocumentRepository.loadCurrent({ keys })` or `({ urls })`. Nothing reads the
  library whole.
- **Main lookups.** Lookups made in the same tick are sent as one query, and
  one already in flight for a key is shared rather than repeated. A miss is not
  remembered, so a new item is found at once.
- **Within a budget.** Each item's size is estimated from the JSON of its
  values, its name and path; once the total passes the budget the least
  recently used are evicted. `CROMBOLO_MEDIA_CACHE_MB` sets it, 64 by default
  (`mediaCacheMegabytes`): a plain image estimates at under a kilobyte, an
  image with crops and several values at a few, so some tens of thousands. An
  item larger than the whole budget is answered and not held.
- **Per item.** A media operation's cache instruction is `{ media: [keys],
  moved?: [paths] }`: the items it touched, and the old paths of any that moved,
  so their descendants, whose paths changed with them, are dropped too
  (`dropUnder`). A load in flight when its item is dropped answers its caller
  and is not kept. A workspace's publish says the same of its media, and tells
  the cache of its own server before it answers (`mediaToldSince`, story 1165).
- **Every server, its own changes included.** Each poll reads every instruction
  numbered after the checkpoint it followed last, in checkpoint order
  (`instructionsBetween`, indexed on `cache_instruction.checkpoint`), and applies
  what each says (`instructionEffects`). Checkpoints count up by one, so a
  number with no instruction means one was pruned before this server read it:
  the server cannot know what it missed, so it empties the media cache
  (`clear()`) and refills it as items are asked for. So it does when more than
  5,000 changes behind (`MEDIA_REPLAY_LIMIT`), or when the count was reset.
- **The page snapshot stays.** A change that touched only media leaves the
  pages alone, so the poller tells the page cache its snapshot also holds that
  checkpoint (`PublishedCache.covered`) rather than rebuilding it. Only a
  page change after its own checkpoint rebuilds it.

The published and draft caches share one media cache: media has no drafts.
Rendering reads it through the value context (`media: (key) =>
media.byKey(key)`), `/media/…` through `byKey` of the item `file_url` names,
the Delivery API through `byKeys` once the database has paged the keys, and
search and sharing (`<SeoHead>`, `seo=true`, the default share image) through
`byKey`. Menus are read whole before a page renders, their media in one
`byKeys`, so `menu('main')` stays synchronous.

### The Media section at scale

Story 246 holds the back office to the same rule as 197 holds the site: no
request reads a folder whole, however many files it holds.

- **The tree lists a folder's children folders first, then files**, each in
  their sort order, a page (100) at a time, with **Load more** for the next. A
  folder with a few sub-folders shows them all before its files; one with
  100,000 sub-folders pages them before any file. Nothing expands by itself: a
  folder's children load when it is opened, and only the path to the item being
  edited opens on its own. "A folder" is an item of the built-in Folder media
  type: `node.tree_group` is 0 for those and 1 for everything else (migration
  062), and `ix_node_parent_tree` pages that order. Opening the tree at one item
  reads a window round it, not its folder (`NodeRepository.siblings`).
- **The folder view** (the grid and list in a folder) is counted, filtered,
  sorted and paged in SQL through `MediaListingRepository`, loading only the
  page's items and their creators.
- **Moving a folder** rewrites its subtree's paths and levels in one statement.
- **Large changes run in the background.** Trashing, restoring, moving or
  deleting a branch of more than 5,000 items, and emptying a bin that large,
  is queued on the jobs queue (story 187) as the person who asked, so the audit
  log, versions and change events still name them; the request answers at once.
  The bin is emptied 5,000 items a transaction, deepest first, each chunk's
  files removed once it commits. An open back office hears the job's id
  (`Crombolo:MediaJob` / `Queued`) and shows its progress in the header, read
  from `<backoffice>/crombolo/api/media-jobs/<id>`, then reloads the Media tree
  and the bin when it ends.

The budgets, at a million items, are in [`testing.md`](testing.md), "Media at
scale".

### Freshness: the content checkpoint

**What it is.** `content_checkpoint` counts the committed changes to anything
the published cache reads:

- pages, media and elements;
- domains and the dictionary;
- redirects and languages;
- URL settings and schema sync;
- imports and reverts.

**How it moves.** Every such change increments it inside its own transaction
(`appendCacheInstruction`). The row stays locked until that transaction
commits, so on both dialects the checkpoint's order is the commit order: no
change can commit later with a smaller number. A change that rolls back moves
nothing. A views change is code, not content, and moves nothing either.

Tracked redirects are the one exception, because they are computed from the
published cache once the publish has committed. They move the checkpoint just
after the change, never before it.

**One consistent read per build.** Each build reads every source inside one
read snapshot (`Db.readSnapshot`). It reads the checkpoint first, so the
snapshot holds exactly the changes numbered up to it.
- On Postgres this is a `REPEATABLE READ, READ ONLY` transaction.
- On a SQLite file it is a read-only connection of its own. WAL gives it a
  snapshot as of its first read, it never blocks a writer, and it never sees
  another request's uncommitted rows.
- In memory (tests) it is a transaction on the one connection.

**Labels.** `CacheSnapshot.checkpoint` and `builtAt` label the result. A
snapshot may be older than the latest committed change, but never newer than
its data. A build of an older checkpoint never replaces a newer one, whichever
finishes last.

**Catching up.** Types another server published are taken up first (`schema-as-code.md`, "Raised by a server"). Each poll compares the latest committed checkpoint with the
one served. A node behind it rebuilds at once rather than on its next read, so
an idle node catches up too. Instructions only wake the poll. A lost, pruned or
late instruction therefore cannot leave a node permanently stale: the
checkpoint still says it is behind. A rebuild that does not take is asked for
again after 30 seconds.

**Failure.** A build that fails leaves the previous snapshot serving, labelled
with its own, older checkpoint. The node keeps reporting that it is behind, and
the Servers health check warns after a minute.

**Not schema revisions.** The checkpoint orders content changes. A schema
revision (`schema_state`) says which definitions a node deploys, and which
values it may read. A node behind on schema is read-only; a node behind on the
checkpoint is serving older content.

Umbraco runs three tiers: an in-process converted-object cache, a hybrid
memory/distributed cache of serialised nodes, and the `content_cache` table.
**We implement tier 1 only** and read through the canonical join in
`data-model.md`. A single Bun process does not need the rest, and the table is
rebuildable at any time.

The cache holds one view per language — a model for each page in each culture
it is published in — so the ambient culture, pickers, links and `nav` all
resolve within the culture of the page asking. Each culture's values are read
as of the publish that culture went live with (see `data-model.md`), so a
culture published later never exposes another culture's newer draft.

### Published elements

Elements (the Library section, story `027`) are publishable content with no URL, so
nothing routes to one: a template reaches an element only because a property points
at it. A published element **is** readable by a template, held in this cache, so
publishing an element means something a visitor can see and unpublishing one drops
it from the pages that picked it. What follows is Umbraco's own design, read from
its source rather than invented.

**The editor is a first-class one, not a repurposed picker.** `Umbraco.ElementPicker`
(UI `Umb.PropertyEditorUi.ElementPicker`), with its own tree picker data source and
its own configuration — `ignoreUserStartNodes`, a min/max `ValidationLimit`,
`AllowedContentTypeIds`, a start node, and a folder-only mode. Umbraco seeds **no**
built-in data type for it: the schema ships and a site makes its own data type, so
`DEFAULT_DATA_TYPES` needs no new entry.

**The stored value is a plain JSON array of keys** — `Guid[]`, not
`umb://element/…` udis. Simpler than the content picker, where `values.ts` has to
match both spellings.

**Resolution is by key against a cache of its own.** Umbraco reads
`IPublishedElementCache.GetById(preview, key)` at `PropertyCacheLevel.Elements`,
separate from the content cache, and the converter's value type is
`IEnumerable<IPublishedElement>` — always a collection, even where the configuration
allows one pick. Culture filtering happens **on read, not on store**: an element not
published in the ambient culture is dropped from the array, which is what the content
and media pickers here already do for unpublished targets.

**How it is built here.** Culture filtering falls out of the structure rather than
needing a filter: elements live in the **culture views**, not in a single global map
like media, so `elements` on a view holds only what that culture can see. An
invariant element is in every view; a varying one only in the cultures it is
published in. The context a culture builds resolves `element(key)` against its own
view, so a picker inside an element resolves in the same culture as the page that
asked.

- `loadElements()` on `PublishedContentSource` feeds it. It reuses the same query
  that builds the content cache: `DocumentRepository.loadPublished()` is keyed on
  the repository's own object type, so `kind: 'element'` returns published elements
  with no second query to maintain.
- `values.ts` converts `Umbraco.ElementPicker` by resolving each key through the
  context and dropping the misses — an element unpublished, trashed or deleted
  simply is not in the view, so no gap is left in the array.
- Invalidation was already there: the element port appends a
  `{ elements: true }` cache instruction on every write, which drops the snapshot on
  this node and on every other one through the poll.
- `crombolo generate` narrows a picked element to its type. `allowedContentTypes` is
  a comma-separated list of element type keys, as Umbraco's
  `AllowedContentTypeKeysParser` reads it, so a picker allowing one type generates
  `Array<TypedElement<Quote>>` and one allowing two generates
  `Array<TypedElement<Quote> | TypedElement<Aside>>`. `Array<…>` rather than `…[]`
  deliberately: a union written as `A | B[]` binds as `A | (B[])`.

A picker always yields a collection, as Umbraco's converter does, even where its
configuration allows one pick — so a template writes `model.value('hero')[0]` for a
single. Pinned by `tests/elements.test.ts` "published elements in a template" and
"`crombolo generate` for the element picker".

Cache entries must be tagged by content type (`ct:{id}`) so a content-type change
can evict selectively. Content-type changes split into *rebuild* (alias or
variation changed — stored values are now invalid) versus *evict only* (name,
icon, description, added property).

## Preview

Asking for a document's preview URL sets the `UMB_PREVIEW` cookie and returns
Umbraco's `preview?id=…`, the backoffice's own preview app, which frames
`/<document key>`. With the cookie and a signed-in editor (the backoffice's
access-token cookie), the front end renders the draft, for routed URLs too;
without an editor the cookie changes nothing. The editor must be able to read
that document: the Content section, a start node above it, and Read on it
(`canReadDocument`). Otherwise the draft isn't there and the published page, or a
404, renders. The search-snippet preview applies the same check. Saving a document tells an open
preview to reload over `/umbraco/PreviewHub` (`refreshed`).
`DELETE /umbraco/management/api/v1/preview` ends it.

Asked for in a workspace, the preview shows the workspace's draft, with its templates
and views (story 721, [`workspaces.md`](workspaces.md#previews-in-a-workspace-story-721)).

A page whose code redirects shows the editor a notice naming the status and
the target instead, so the preview frame stays where it is (story 206).

A preview, like a member's page, is sent `private, no-store`, so nothing in
front of the site keeps it ([`operations.md`](operations.md), "Behind a CDN").

**A preview link** (story 368) opens one page's draft in a browser with no
back-office sign-in, for a tool with a browser of its own:

- **Asking:** `POST <backoffice>/crombolo/api/preview-link` with
  `{ document, culture? }` answers `{ url, expiresAt }`. Anyone signed in who
  may open the page may ask, and someone it is shared with in an open translation
  job (story 1003): the back office, a command-line token, or a sign-in through a
  provider. It is asked again each time the link is used. It is `403` otherwise, and each link asked for is
  audited as the person.
- **The link** is the page's address, or `/<key>` for a page never published,
  with `?crombolo-preview=<token>`. The token is signed with a key of its own,
  derived from the preview key, and names the person, the page, the culture and
  a single-use id. It waits five minutes for its first use.
- **First use:** the site uses the id once (`single_use_token`), sets
  `crombolo_preview_link` (httpOnly, `SameSite=Lax`, `Secure` with secure
  cookies, 30 minutes) and answers `303` to the same address without the token,
  so it never stays in the address bar, the history or a `Referer`. A token
  used before, expired or forged gets the same `303` and no cookie.
  On a site open only to its back-office users the link is answered at the gate
  (story 486), so an address that merely carries the parameter opens nothing on
  the way. An address that would leave the site once cleaned, `//other.example/`,
  is a `400` (story 487), as it is for a way into Main or a workspace.
- **The cookie** renders that page's draft as the person, with their read rights
  checked again on every request, and published content everywhere else.
  Locking them out, disabling them or changing their password ends it.
- **The whole site is a preview** to that browser while the cookie lasts, the published pages
  included (story 738): what the site's code wraps is
  [intercepted](actions.md#performed-only-on-the-live-site), and a cart's checkout makes a temporary order.
- **It says so, and can be left** (story 757): every page has a small label at the bottom left,
  "Preview", or "Preview of Spring" from a link into a workspace, with *Exit preview*; on a phone it
  is above the "Intercepted, not performed" card, whatever the card's height. It lasts as long as
  the link.
  - **Markup, its own styles and a form**, with no script (`preview-label.ts`), added as the answer
    leaves: a template neither draws it nor sees it, and the site's own CSS does not reach it. Under
    a policy that allows no inline styles it is unstyled, as the card is, and works.
  - **On pages alone.** Not in a part of a page a script fetched, a page in a frame, a file served
    in a sandbox, or anything but HTML (the Delivery API, a feed, a sitemap). A page with it is
    `private, no-store`, with no ETag. A plain-text "Not Found", from a site with no page for it, is
    sent to the link's holder as a page.
  - **Not for an editor** previewing from the back office, who has *Exit preview* there, nor on a
    workspace's site opened from the back office or by a workspace's link.
  - **Leaving** posts to `/crombolo/preview/exit`: from the site's own pages only (403 from
    another site; any method but POST is a 405, and ends nothing). It clears the link's cookie,
    destroys what the visit's scratch store kept, and goes to the same page on the live site: at
    its live address where a workspace gave it another, else the home page where the live site has no such
    page. A back-office session and a workspace's access are left as they were. A link into a
    workspace since published or discarded, whose every page is "Not Found", can be left too.
  - *Exit preview* in the back office ends a used link too, whichever it was for.
- **In a workspace:** `{ document, workspace }` makes a link to the workspace's draft, its
  published pages elsewhere (story 721,
  [`workspaces.md`](workspaces.md#previews-in-a-workspace-story-721)).

A headless site previews in its app instead: with an app preview address set,
the Preview button opens the app with a preview token, and the Delivery API
answers it from drafts ([`delivery-api.md`](delivery-api.md), "Preview").

### What drew a page

A developer may ask which components drew a page (story 799): each with its file, what it was given, the page or block it
drew and its time, nested as they sit on the page. `crombolo content inspect <page>` prints it for the page's draft.

- **Who:** someone with [Code](permissions.md#what-code-reaches) who may read the page, on a site that tells it:
  `CROMBOLO_DEVELOPER_TOOLS`, on in development alone unless it says ([`configuration.md`](configuration.md)). Both are
  checked on the server, for the command here and with `--profile`.
- **Drawn for it.** The command draws the draft as preview does, for a visitor who is not signed in, with what the site's
  code wraps [intercepted](actions.md#performed-only-on-the-live-site). In a workspace it is the workspace's page, drawn by
  its own components, with those it changed marked.
- **A developer render** (`developer: true` on `renderModel`) numbers each component as it draws and writes
  `<!--c:12-->` before what it drew and `<!--/c:12-->` after. `withoutMarkers` gives back the page as any other render
  draws it, byte for byte. None is written in a `<title>`, `<textarea>`, `<script>`, `<style>`, an attribute or an island: a
  component there is in the report with `placed: false`. Any other render writes none, keeps nothing and runs no tracker.
- **A script can tell:** comments change `firstChild` and `childNodes`. They change no selector.
- **The report** (`DeveloperReport`, `@crombolo/common`) has a `version`, raised only when a part changes its meaning. A
  component a list repeats is one entry with its `drawings`; a deferred part is at its place; an island is one entry. A
  template that throws gives the tree as far as it got, `threw` on what threw. Crombolo's own components, such as
  `<Blocks>`, are not listed: what they draw is under the component that wrote them.
- **What it was given** (`data`, story 801; `--data`): each property of the page, and of each block drawn by the block's key,
  with its value and `from`: `own`, `language` or `ancestor` (a fallback), `default` or `nothing`. The code that resolves a value
  says so, for the options the template gave. A property read more than once is as the first read that gave something; one not
  read is as `value()` gives it. Every property of the type is listed, and none its type has not.
- **What else it read,** in the same part: the language, the visitor's groups, the aliases read of the site's settings, and each
  dictionary item, `{#name}` in a text among them, with the language its words are in.
- **As written there:** a file is its address, a block editor how many blocks it holds, rich text its markup, and a product or
  collection what was picked, as the shop is not asked again. A block's value that names no language is in the language of the
  property that holds it.
- **Withheld:** a value whose name reads as a password, token, secret, credential or API key (`namesASecret`), at any depth,
  before the report is kept. A page, a block, a function or anything over a size is named by its kind. Nothing is withheld by
  what it holds: a secret passed as `value` is shown.
- **Kept** in `developer_report` (migration 169) for five minutes, the newest twenty a person, and swept with the temporary
  records. `GET <backoffice>/crombolo/api/preview/report/<id>` reads one, for whoever asked for it alone; any server of the
  site answers.

#### How an address was answered

The report's `route` (story 805) says how the page's address was matched and what a visitor there is sent. The Route tab of
Page tools shows it, and `crombolo content inspect <page> --route` prints it.

- **How it was answered** is of this render: the address, the domain it matched (`PublishedCache.domainFor`), the language it was
  drawn in, the page, its type, the template that drew it, the middleware and a redirect its code made, with the component that
  threw it. A page asked for by its key, as the back office's frame does, is told of at its own address; one followed to by a
  link, at the address asked for. One not published has no address.
- **The middleware** are those that ran in this preview, in order. The frame asks for `/<key>`, so one whose matcher names a
  path does not run there: it is listed where its matcher takes a signed-out visitor's request for the address, as *Not run in
  preview*. The command runs none, so all it lists are *not run here*. One that answers or redirects by itself leaves no page,
  and so no report.
- **What a visitor is sent** is not of this render: the published page is drawn once more, as the Info tab does ("Caching,
  inferred"), signed out, sent nowhere and with what its code wraps intercepted. In a workspace it is the page as the
  workspace would publish it. *Shared copy* is the lifetime in the `Cache-Control` it is sent with, and the files are those
  that show the signed-in member.
- **Middleware may change that.** Where one that ran read `context.cookies`, set a cookie or gave a `Cache-Control` of its own,
  that is what is said. Where one of the address's did not run, nobody knows, and the copy is said to be so "before middleware".
- **Only a developer render does any of it.** Any other preview or request draws once and keeps nothing.

`packages/server/src/developer-route.ts` gathers it.

#### What a page cost to draw

The report's `timing` (story 804), beside each drawing's own `ms`, says what the page's time went on. The Timing tab of
Page tools shows it, and `crombolo content inspect <page> --timing` prints it: each component once, over every place it was
drawn, slowest first, with the lookups it made and the render's total.

- **A lookup** is a read through `site()` (`media`, `members`, `content`, `commerce` and its cart, `jobs.status`), a
  [named query](#named-queries), or `search()`. Each is timed where `site()` and `search()` hand it over, in Main and in a
  workspace's own process alike, from its call to its answer. What writes or sends is not one.
- **Not timed as lookups:** `cart()`, `fetch` and a site's own calls, an extension's functions, `value()` of a product or collection,
  and the products a page names, fetched together before it is drawn. Their time is in their component's, or in the total.
- **Whose it is:** the component whose code made it, however many wait at once, and also where it hands the answer on to another.
  What one of Crombolo's own components makes is under whatever wrote that one. A page's `generateMetadata`, which no component
  calls, has a row of its own.
- **Times are each their own,** from call to answer: a component's has in it what it waited for and what it drew, so together
  they are more than the total. How much of a component's time went on lookups counts those under way at once once.
- **One that never answered,** in a render that ran out of time, has no time and comes first.
- **To a size:** the report lists the 1,000 slowest lookups and counts every one. Their arguments are written as props are; all
  of a lookup's are withheld where its name reads as a secret's, as `sessions.byToken`.
- **The total** is the page's own render. What the report reads afterwards is in neither.

`packages/render/src/developer-lookups.ts` times them.

### Page tools

*Page tools*, a switch in the preview's toolbar, opens a panel beside the page (stories 800 and 582), in Main's preview and a
workspace's. Whoever works on pages has *Edit*, *Data* and *Head*, on any site. Whoever may ask for the report above has the
other tools too, and *Data* and *Head* as a developer reads them.

- **Edit** is the page's own editor, with its fields, blocks, *Save* and *Save and publish*. With *Pick from page* on, as it is
  at first, a click on a part of the page opens the field it came from ("How a click finds its field"), and the page's own
  links and buttons do nothing. *Tab* goes from part to part, *Enter* opens one, and *Escape* turns picking off.
- **A block's fields** show in the page's place, below the path to them. What is typed is saved with the page.
- **A part another page or a Library item holds** is named above the editor, with a button that opens it there. Leaving
  something unsaved asks first.
- **It follows the preview:** a link followed or another language opens that page's editor in that language, and a workspace
  switched in one is switched in the other. Once something is saved the page is drawn again.
- **Someone who may only read the page** sees its fields read-only, with no *Save*.
- **Data and Head without Code** name fields as the editor does, with each value and where it came from, what the page shows of
  other pages, and what search engines and sharing sites are told or not told. A name opens its field. Aliases, props, files,
  dictionary keys and what a visitor is are not in what the server sends. Nor is anything of a page, settings or a Library
  item this person may not open: it is not marked on the page either.

- **The panel** is at the side, at the bottom or in a window of its own, and that browser keeps its place and size. A browser
  that opens no window shows it at the side. In a narrow window what is at the side is at the bottom. Where
  the bar has no room for all its buttons, it keeps *Page tools*, and "…" opens the others. Closing the panel or its window turns the switch off.
- **Components** is the tree. Pointing at an entry outlines it on the page and scrolls to it; selecting it shows its file,
  what it drew, its time and its props. *Open* goes to the file in the back office's editor. A list's component is one entry,
  opened for each of its drawings, and one that drew nothing says *Nothing*.
- **Data** (story 801) is what the page was given, with where each value came from, the language, the visitor, the settings read
  and the dictionary items, those with no words in the page's language marked. With a block selected in the tree it is that
  block's values and its settings; with a list of blocks, each one's.
- **Activity** is what the preview's posts did ([`actions.md`](actions.md), "What a preview's posts did").
- **Logs** is what the page and those posts logged ([`logging.md`](logging.md), "What a preview logged"; story 803). A line's
  component is selected in the tree, and its post opened in *Activity*.
- **Timing** is what the page's time went on (story 804). A row opened lists its lookups, and each drawing of a list's component.
- **Route** is how the page's address was answered, and what a visitor there is sent (story 805).
- ***Pick from page*** in *Components* selects the component under a click, and the page's own links and buttons do nothing. ***Select on
  hover*** selects the one under the pointer and leaves them working. Each turns the other off.
- **It follows the page:** a link followed, a save or live reload brings the next page's report, with the same component
  selected where it is still there.
- **The choice** is a signed, `HttpOnly` cookie that names the person and the back office's origin
  (`GET`/`PUT <backoffice>/crombolo/api/preview/developer-tools`), kept a year. It counts only for that person, signed in,
  working on pages, in preview, and in a frame (`Sec-Fetch-Dest`). A preview link, a workspace's site, a tab of its own and
  the live site never draw a developer render. With the switch off a preview is byte for byte what it was.
- **On, the page carries** its markers and one script, `/crombolo/developer-tools.js`, with its report's id and the back
  office's origin: a file, so a strict `script-src 'self'` holds. It and the panel talk by `postMessage`, each checking the
  other's exact origin and window, so the preview may be on another origin. The page sends its report's id and, for a
  component or a field's part pointed at or picked, its number and rectangle, that an island posted to an action, and nothing
  of its content. A number the report has not is nothing.
- **The outline** is round everything between a component's markers, which may be text or several elements, in a closed shadow
  root at the end of `<html>`. A part that arrives later is found as it arrives.

#### How a click finds its field

Templates need no changes. As a preview is drawn for someone with Page tools open, what each `text()`, `html()`, `value()` and
`media()` gave is remembered, and each piece of text, markup and picture address written is looked up in it. An exact match, its
outer spaces apart, is put between `<!--f:3-->` and `<!--/f:3-->`, as a component is; so is each block. A picture is known by
its file, whatever its crop, in `src`, `srcset`, a `style` or a page's sharing tags.

- **Two fields with the same words:** the one in the nearest block round the text; with none, the one read by the nearest
  component; still more than one, neither. A click there opens the block, or the page.
- **Where a value came from** is where it opens: a parent page's (`fallback: 'ancestors'`) in that page, the site's settings
  and a Library item in theirs. A language it fell back from, a default and a field every language shares open in this page.
- **What stops a match:** text a template altered (`toUpperCase()`, `slice()`), put among other words in one string
  (`` `From £${price}` ``; `From £{price}` in markup is found), a date or number it formatted, and rich text it took apart.
  `crombolo components check` lists those its code shows, as notes. Names of pages, a menu's items, dictionary words, the
  shop's products and parts that arrive later are not looked up. An empty field has nothing to click: it is in the editor.
- **Nothing is marked** in a `<title>`, `<textarea>`, `<script>`, `<style>`, an attribute or an island: a picture's mark is
  round its element. A page's title and description are matched for *Head* alone, by the words they begin with.
- **Only this preview:** the published page, a preview link and a preview with Page tools closed are byte for byte what they
  were, and no cache holds a marked page.

`packages/render/src/developer-fields.ts` matches them, and `packages/server/src/page-tools.ts` says what an editor is told.
A page the site's app draws is matched in the browser instead ([`delivery-api.md`](delivery-api.md#click-to-edit-in-an-app), story 827).

### A page's problems

What is wrong with a page's code, in one list (story 806): `problems` in a report, *Problems* in the panel, and
`crombolo content inspect <page> --problems`. The code's problems alone: content, such as a picture with no alternative text,
is not looked at.

- **Type errors** in the files the page used: those its components are in, and what those import. They are the findings of the
  type check that live reload runs in development, `crombolo components check`'s `tsc`. One in a file no component is in is
  listed by the nearest component that imports it. An error in a type's definition (`homePage.type.ts`), which a page reads
  only as a type, is not the page's.
- **Missing components:** a block whose type has none, as the preview's placeholder says; the page's own type with none; and
  each `<Gap>` the page drew, with its reason, by the component it is in.
- **No words:** a dictionary item a component or a form's type asked for that is empty, there being no item or no words in the
  language or those it falls back to. One another language stands in for is not listed, nor is a `{#key}` in a page's content.
- **A template that throws** is said first, and counts as one.
- **Whether types were checked** is `problems.types.state`: `checked`; `checking`; `unchecked`; or `off`, on a site that is not
  in development. `note` says why. A file that does not parse stops `tsc` checking any types, a workspace that changed anything
  under `components/` or `schema/` does not draw from the files checked, and with live reload off nothing checks them: each is
  `unchecked`. The panel says *Types were not checked.*, except beside other problems on a site that is not in development.
- **The preview never waits for the check.** A report made during one says `checking`; when it ends the kept report is put
  right, and the panel, which says *Checking types…*, reads it again each second until then.
- **The command waits,** and with live reload off runs the check itself in development. It exits 20 (`problems_found`) where
  there are any problems and 0 where there are none, also where types were not checked, which it says in words and in
  `problems.types`: a check in CI that must have looked reads `.problems.types.state`.

`packages/server/src/report-problems.ts` puts the list together. `missed` (`developer-render.ts`) is how a component's own
render says what it has not got; only a developer render keeps it.

### What a page's head says

A page's title, description and sharing tags are in its head, where a preview does not show them. A report has them as
`head` (story 807), in *Head*, a tab of the panel, and in `crombolo content inspect <page> --head`:

- **What it holds:** the title, the description, the canonical address, the addresses of the page's other languages
  (`hreflang`), sharing tags (`og:`, `twitter:` and Open Graph's other names) and structured data (`application/ld+json`) by
  its types. Each has the component that wrote it, a link to its file in the panel.
- **What is missing** comes first: no title, no description, no canonical address, a language of the page with no link to
  it, and structured data that does not parse, with the line it stops at, counted from the first line with something on it.
  One that is empty is missing. Nothing is judged for its length or its words.
- **A page's languages** are those it is published in with an address, as [`<SeoHead>`](seo.md) offers them, and only where
  there are two or more. A link counts by its `hreflang`, by a broader one (`en` for `en-US`) where no other of the page's
  languages could be meant, or by its address. `x-default` names no language.
- **Read from the page as it was drawn** (`packages/server/src/report-head.ts`), by Bun's HTML parser and not from what a
  component was given: what is in a comment, a script, a `<template>` or the body is not in the head, and an element no head
  may hold, such as a `<div>`, ends it, as it does in a browser. What the site's middleware changes afterwards is not seen.
- **Who wrote it** is the nearest component round the tag. A tag a page hands to its layout as plain markup is the layout's, one
  `<SeoHead>` writes is that of the component that uses it, and one a function wrote that is no component is its caller's.

`packages/server/src/developer-page.ts` has the page's side; `packages/backoffice-host/plugin/developer-tools*.js` the panel's,
a tool of it being one entry of `toolsFor`.

## Site settings

A content type marked `siteSettings: true` holds what every page of a site
shares, edited as a page in Content (story `058`):

```ts
// components/content-types/siteSettings.type.ts
import { pageType, textstring } from '@crombolo/crombolo/schema'

export const siteSettings = pageType({
  name: 'Site Settings',
  siteSettings: true,
  properties: {
    phone: { type: textstring, name: 'Phone' },
  },
})
```

Its page goes directly below the site's root, which must allow the type as a
child. A template reads it as `settings`, the settings page under the current
page's root, or `null` when the site has none:

```tsx
export function SiteFooter() {
  const { settings } = usePage()
  return <footer>{settings?.text('phone')}</footer>
}
```

The page has no address: it is not routed, and is left out of `nav`, menus, the
sitemap and search. With two under one root the first in the tree's order
counts; Settings → Health → Site → Site settings names the other, and any
settings page deeper in the tree. An app reads the same page from the Delivery
API's `settings` ([`delivery-api.md`](delivery-api.md), "Site settings").

## Menus

Editors build a site's menus in the Library: a **Menu** is an element made there,
with an **Alias**, which templates name it by, and its **Items**, dragged into
order. Each **Menu item** is a link to a page, a media item or an address, an
optional **Label**, and **Items below**, which nest as deep as the design wants. An
item with no link is a heading for the items below it. Story `141`;
`packages/render/src/menus.ts`.

```tsx
export function SiteHeader(props: PageProps) {
  return (
    <nav>
      {props.menu('main').map((item) => (
        <a href={item.url ?? undefined}>{item.label}</a>
      ))}
    </nav>
  )
}
```

`menu(alias)` is on `PageProps`, so `usePage().menu('footer')` works from any
component; it answers the menu's items in the page's culture, or `[]` when no
published menu has that alias. Each item is `{ label, url, target, kind, key,
content, children }`: `label` is the item's own, else the page's or media item's
name, else the link's text; `content` is the page, for `aria-current`.

- **Pages are read as they are now.** A renamed or moved page shows its new name
  and address. One unpublished or in the recycle bin drops out, with the items
  below it, and comes back when it is published again. An address that would run
  script (`javascript:` and the like) is dropped as the multi-URL picker drops it.
- **Cached with the published content.** Menus are published elements, held in
  the published cache per culture like any other, so publishing a menu or a page
  in it is what changes it. The media items a menu links to are read from the
  media cache in one lookup, before the page renders, so `menu()` stays
  synchronous and a renamed file shows its new name at once.
- **The alias** is filled from the menu's name when left empty — "Main
  navigation" becomes `mainNavigation`, Umbraco's safe-alias rule
  (`safeAlias` in core) — and stays when the menu is renamed. Two menus may not
  share one: the second is refused when saved.
- **The types** are shipped: `menu` (an element type offered in the Library) and
  `menuItem`, with the `menuItems` block list and the `menuLink` multi-URL picker
  data types, all ensured at boot by fixed keys. They travel in bundles and in
  content transfer as any element does; an export does not list them as needing
  to exist at the destination, because every site has them.
- The Delivery API answers `menus/{alias}` ([`delivery-api.md`](delivery-api.md)).

The starter template's header reads `menu('main')`, falling back to the home page
and its children when the menu is empty.

### Building a menu from the command line

A menu is made as any Library element is, then its items are added by its alias
(story 361):

```sh
crombolo content new library:/Menus/Main --type menu --set alias=main --workspace "My changes" --new
crombolo content menu add main /Home --label Home --workspace "My changes" --new
crombolo content menu add main /Home/About --workspace "My changes" --new
crombolo content menu add main "/Home/About/Our team" --under About --workspace "My changes" --new
crombolo content menu add main https://example.org/shop --label Shop --target _blank \
  --workspace "My changes" --new
crombolo content menu add main --label More --before Shop --workspace "My changes" --new
crombolo content menu move main About/Our team --top --after Home --workspace "My changes" --new
crombolo content menu remove main Shop --workspace "My changes" --new
crombolo content menu show main
crombolo content publish library:/Menus/Main --workspace "My changes" --new
crombolo workspace publish "My changes" --yes
```

- **A link** is read as a content file reads one: an address with a scheme, else
  a media item's path, else a page's path. A `--label` with no link is a heading.
- **An item is named** by its labels from the top, as `menu show` prints them
  (`About/Our team`), or by its key, which `menu show -o json` gives. A name two
  items share is refused, pointing at the keys.
- **Each command edits the stored tree in place**: every item keeps its key, and
  what a command does not touch stays as it was. Moving or removing an item takes
  the items below it with it; an item cannot go under itself.
- **The workspace changes**, the one `--workspace` names (story 1120). Templates and the
  Delivery API read published menus only, so nothing changes on the site until
  the workspace is published. A running server refreshes on the cache
  instruction the write leaves.
- They are the Library section's, and need its Update verb; `menu show` needs Read. Each save is audited as the back office's
  is, through the Library operations.

## Media and imaging

Media items are documents of the media object type, never published. A file
is uploaded as a temporary file, then placed when a value that names it is
saved, at `<8 hex>/<safe name>` in the site's **media store**, and served at
`/media/…`.

Where those bytes live is one interface, `MediaStore`: the file system by default
(`CROMBOLO_MEDIA_DIR`, default `media`), or an S3 bucket or Azure container — see
[media storage](operations.md#media-storage). Nothing here depends on which: the database holds
the path a value names, and serving either streams the bytes or, for a store that
returns a `publicUrl`, redirects the browser to a CDN or a presigned URL.

A `/media/…` URL with a query is an imaging request in the vocabulary
Umbraco's ImageSharp URL generator writes: `width`, `height`, `rmode` (crop,
max, stretch, pad, boxpad, min), `rxy` (focal point), `ranchor` (where a crop is
cut from without one: `top`, `bottomright` and the rest), `cc` (crop
coordinates as fractions trimmed from each edge), `format` (`jpg`, `png`,
`webp`, `avif`), `quality`. Anything else, such as the cache buster `rnd`, does
not change the variant. Each variant is computed once and cached in the store
under `.cache/`, keyed by the source's etag — so replacing an original
invalidates its crops with nothing tracking that, and one node's work serves
every node. Bun's `Image` decodes, resizes and encodes; cropping and padding go
through raw RGBA pixels via a small PNG codec in `@crombolo/server`
`imaging.ts`.

**AVIF depends on the server.** Bun encodes it with the operating system's
codec: macOS has one, but a usual Linux image has no AV1 encoder. A node checks
once at boot, and where it cannot encode AVIF it answers `format=avif` with
WebP, which every browser that takes AVIF takes too. There is no GIF output:
Bun has no GIF encoder, and a request for one gets the source's format.

### Crop URLs

`cropUrl()` on an `ImageCropperValue`, a `MediaWithCrops` and
`PublishedMedia.image` writes that query. It takes a crop name, or the options
of Umbraco's `GetCropUrl` as one object (story 199):

```tsx
<img src={hero.cropUrl('wide')} />
<img src={hero.cropUrl({ crop: 'wide', width: 800, quality: 70, format: 'avif' })} />
<img src={hero.cropUrl({ width: 1200, ratio: 16 / 9, anchor: 'top' })} />
```

| Option | Umbraco's | What it does |
| --- | --- | --- |
| `crop` | `cropAlias` | a named crop's area; at its own size unless a size is given, when it keeps its shape at that width or height |
| `width`, `height` | `width`, `height` | the size; with both and no crop, cut around the focal point |
| `ratio` | Umbraco 7's `ratioMode` | width ÷ height, giving the side not asked for |
| `mode` | `imageCropMode` | `rmode` |
| `format` | `furtherOptions` `format=` | `jpg`, `png`, `webp`, `avif` |
| `quality` | `quality` | 1–100 |
| `anchor` | `imageCropAnchor` | `ranchor`, used when there is no focal point |
| `preferFocalPoint` | `preferFocalPoint` | with `crop`: the focal point instead of the crop's coordinates |
| `useCropDimensions` | `useCropDimensions` | with `crop`: its own size, whatever size is given |
| `cacheBuster` | `cacheBuster` | `rnd=`, from the update date by default; `false` for none, a string for your own |
| `furtherOptions` | `furtherOptions` | more query, appended as written |

**A cache buster by default.** The variant is keyed on the file, so the server
never serves a stale crop, but a browser or CDN holding the old URL would. So
`cropUrl()` adds `rnd` from when the image last changed: a media item's update
date, or for an Image Cropper on a page the page's. The URL changes on every
save, as Umbraco's does, and the route ignores it, so no extra copy is made.
`cacheBuster: false` leaves it out.

### Protected media

A media folder or item's **Permissions** (in its actions menu) hold a **Public
Access** section (story 205) with two toggles. Read offers **Enabled** (the
default: anyone with the link), **Disabled** (back-office users only) and
**Custom**; Write offers **No Public Access** and **Custom**. Custom grants
access to the selected member groups or individual members, independently for
reading and writing. Public write is never allowed.

A child file or folder shows **Inherit parent permissions**, ticked unless it
has settings of its own. Inheritance is live: it follows the nearest folder
above that has settings, or the defaults (Enabled / No Public Access) when none
has, so changing a folder applies at once to everything below that inherits.
Unticking it starts the item's own settings from what it inherited; ticking it
again takes them off. The line above the section, and the media workspace's
info panel, say where the settings come from and who they let in.

A group or member that doesn't exist is refused by name, and nothing is saved (story 914).
One deleted since it was given access may stay in the settings, and lets nobody in.

Existing saved settings are preserved, including older all-members and creator
settings on files, which show as overrides.

**From the command line** (story 355), `crombolo media access show <item>` gives the
dialog's summary line, then who can see it, who can change it, whether it follows a folder
above, and any chosen members, member uploads and settings for new files. `crombolo media
access set <item>` sets the common part as the dialog does, with the dialog's own rules
(`@crombolo/backoffice-host/media-access-rules`, which the dialog imports too):

- `--anyone` or `--back-office-only` chooses who may see it;
- `--group <name>` (repeated) with `--read`, `--change` or `--none`: a member group, by
  the name the dialog lists, may see it (and then only the groups chosen can), see and
  change it, or neither. An unknown group is refused, naming the site's groups;
- `--inherit` follows the folder above again, alone; `--no-inherit` gives it settings of
  its own, starting from the folder above's. Any other change gives it its own settings
  too, as changing the dialog does once inheritance is unticked;
- chosen members, member uploads and the settings for new files are kept as they are.

Each takes `--profile` for a hosted site, as the person signed in to it; `set` is audited
as `SetPermissions` on `MediaAccess`, with the summary it came to.

- **The nearest rule wins.** A folder's rule governs everything below it, and
  a rule on a child folder or item replaces it: stricter, looser, or open to
  anyone again. Rules are rows in `media_access` and `media_access_rule`, one
  per folder or item given permissions, with groups named as page rules name
  them. `media_access_member` holds individual member UUIDs with independent
  read/write flags. Custom accepts a matching group or a selected member.
- **New files inherit.** A file is created with `inherit` (null) in its
  `read_policy` and `write_policy` columns on `content`, following the nearest
  rule live, so millions of files cost no rule rows. An override from the
  dialog is a rule on the item itself, with its policies left at `inherit`.
  A rule may still carry an explicit default for new files (`new_read`,
  `new_write`: all signed-in members, members of its groups, only the member
  who added the file, or no member), from older settings or a transfer; it is
  stamped on each new file as it is created. The dialog no longer offers it,
  and keeps only "only the member who added it" when a folder is saved.
  A file made in a workspace is stamped as the workspace is published (story
  `1225`); until then a share link alone is not served a file its folder would
  close. In a change from another site, a media item has the setting it had
  there (`mediaAccess`), and a change that says none is taken as an upload.
- **The creator.** `content.creator_member_key` records the member who created
  a file. "Only the member who added it" means that member, and being its
  creator grants nothing else. Members create media through a server bundle
  ([below](#what-members-may-upload)).
- **Who else may read.** A back-office user with the Media section may read a
  protected file within their Media start nodes; an API client acts with its
  user's rights. A Delivery API member token counts as the member's site
  cookie. The check is `memberMay` in `@crombolo/core`, one function for
  `/media/`, the Delivery API and the back office.

**Serving.** Every `/media/…` request finds the media item that owns the file
through `content.file_url`, an indexed column written whenever the file value
is saved. A file a page's own upload field holds is listed in `node_file`, and
a back-office user's picture is on their account: it is a 404 to anyone not signed in to the
back office (story 868), and a page's file is served as before. A
key nothing owns answers 404 — a visitor's form upload among them, which a
workflow still attaches — and `.cache/` and `.temp/` are never reachable by
URL.

- A protected file, and every crop of it, is checked, then streamed by this
  server with `Cache-Control: private, no-store`. It is **never redirected** to
  the store's public address, whatever the store.
- Anyone who may not read it gets **404**, so a shared or guessed link does not
  confirm that the file exists.
- A file only a workspace's media item has (story 866) is read by a back-office user who may
  open the item in that workspace, on the same terms, and is 404 to everyone else.
- A file in the recycle bin has left the folder that protected it, so only a
  back-office user may read it.
- An open file keeps its caching headers and its redirect.

**What a CDN must not front.** A CDN or a public bucket in front of the media
store serves whatever it holds to anyone who has the address, and this server
never sees the request. Keep protected files in a store nothing public serves:
point `CROMBOLO_MEDIA_PUBLIC_URL` (or the S3 or Azure public address) only at a
store whose files are all open, and never cache `/media/` at a CDN by path
alone, since a protected file's answer is `private`. The server says so at boot
when a store has a public address.

**Pages.** A media picker on a page still renders the file's URL; the file
itself is guarded when it is fetched. A page's own access is separate, as
before.

**The item behind a file** is read through the media cache (story 197): its
type and its own `cacheKeepFor` decide how long an open file may be kept, and
its key tags the answer when tagging is on. No map over all media is built.

#### What members may upload

A member uploads only through a server bundle's `media` capability
(`docs/bundles.md`, "Media as the member", story 198), and only into a folder
whose rule lets one of their groups change it. The same rule says what they may
upload there, under **File types members may upload here** in the Permissions
panel:

- **The file types**, ticked from a fixed list: JPEG, PNG, GIF, WebP, AVIF,
  HEIC, PDF, MP3, WAV, MP4 and QuickTime (`MEMBER_FILE_TYPES` in
  `@crombolo/core`). Nothing is accepted that is not ticked, so a folder with
  none ticked, or no rule at all, accepts nothing from a member. A file is
  recognised by its first bytes, and its extension must agree; the site's
  disallowed extensions still apply. A bundle may narrow the list for its own
  uploads, never widen it.
- **The largest file**, in MB, optional. The smallest of this, the bundle's own
  limit and the site's applies, counted while the upload is read.

Both are part of the folder's rule (`media_access.member_types`, a
comma-separated list, and `member_max_bytes`, migration 052), so they are
inherited by the folders below and replaced, with the rest of the rule, by a
nearer one: give a subfolder its own rule and tick its types again. An image a
member uploads is stored upright and without its metadata; see the bundle docs.

A folder a bundle uses shows **Used by** with the bundle's name, in the
Permissions panel and the media workspace, and the back office asks before it,
or a folder above it, is renamed, moved or deleted, since the bundle finds it
by its path and the site will not start again until the bundle is changed to
match.

## Components

A view is reached only through a content type's template alias, and it is
loaded when a request renders it — so a view that does not compile is a 500 that
waits for a visitor to find it. `components check` is that failure brought forward:

```bash
bunx crombolo components check             # compile every view; report a template with no file
bunx crombolo components list              # what is in components/, and which type declares each
bunx crombolo components new shared/header --workspace "My changes" --new        # components/shared/header.tsx
bunx crombolo components new commerceCart/temporaryOrder --workspace "My changes" --new  # a checkout's page off the live site, with a shop
bunx crombolo components new --block quote --workspace "My changes" --new        # quote.tsx beside its definition, for an element type
bunx crombolo assets list             # the stylesheets and scripts beside them
bunx crombolo assets new stylesheet print.css --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

Every `.tsx` is transpiled and then imported, which is what a render does, so an
import that does not resolve is caught as well as a syntax error. Types need the
compiler: when the site has `typescript` installed — `crombolo init` puts it in
`devDependencies` — it also runs `tsc --noEmit` over the site, and says so when
it cannot. A component is a template only when a content type names it, so a shared one
belongs in a subdirectory, where the template scan never looks.

`components new actions/<name>` writes a server action's module, `.ts`, as the back office's
New action does ([`writing-components.md`](writing-components.md), "Actions in the back
office"). Otherwise it writes a page for an alias a content type names, an e-mail
template (over `EmailProps`) for one a form's Send email workflow names as its
`template` ([`forms.md`](forms.md#an-e-mail-template)), and a plain component
otherwise. An e-mail template renders through `Renderer.renderEmail`, with the
same time limit and layout chain as a page.

## Middleware

A site's middleware is code it imports and lists in `crombolo.config.ts`, by
stage, each run in the order given (story 210):

```ts
import { securityHeaders } from '@acme/crombolo-security'
import { regionRedirect } from './middleware/region.ts'

export default defineConfig({
  middleware: {
    request: [securityHeaders(), regionRedirect({ default: 'en' })],
    route: [legacyPaths()],
    page: [auditTrail],
  },
})
```

**The contract** is `@crombolo/common`'s, re-exported by
`@crombolo/crombolo/middleware` with crombolo's types bound. Anything that meets
it can be listed: the site's own code, an npm package's factory, or a server
bundle's `middleware`. Nothing joins the chain without a line in the config.

```ts
type MiddlewareHandler = (request: Request, next: (request?: Request) => Promise<Response>, context: MiddlewareContext) => Response | Promise<Response>
type Middleware = MiddlewareHandler | { name: string; matcher?: Matcher | Matcher[]; handle: MiddlewareHandler }
// context: url, cookies, site(), page, member, preview, signal, stage
```

Each stage is an onion, outermost first:
- **Answer outright:** don't call `next`, for example
  `Response.redirect(url, 308)` or a `401`.
- **Change the request:** call `next(changed)`. Changed headers and cookies
  reach 206's `headers()` and `cookies()`.
- **Rewrite:** call `next(rewrite(request, '/other'))`.
- **Change the answer:** return `next()`'s `Response` altered.
  `withCookie(response, name, value)` sets a cookie.

| Stage | Runs | Sees | May |
|---|---|---|---|
| `request` | first, before the redirect tables and content finding | the request | answer, redirect, rewrite, change headers and cookies |
| `route` | after content finding; an address the redirect tables answer skips it | `context.page` | redirect, rewrite (resolved again from the start), answer |
| *public access* | *always, on the page that finally renders* | | |
| `page` | after access, before rendering | `context.page`, `context.member` | change the answer; a rewrite is refused |

- **Site requests only:** pages, the not-found page included, story 211's
  routes, `/css/`, `/scripts/` and files from `public/`.
  - **Never** the back office, the APIs, member, form, island and bundle
    endpoints, `/media/`, the generated `/sitemap.xml` and `/robots.txt`, or
    `/health`. They are answered before the chain is reached.
  - **A rewrite into any of them is refused,** as is one to another origin.
- **Rewrites** are resolved in full at the new path, so redirects and public
  access apply there too.
  - **Query:** the page sees the rewritten query, or the original one when the
    rewrite gives none.
  - **Address and caching:** the address stays as the visitor asked, and the
    answer is cached under it. `<SeoHead>`'s canonical names the page that
    rendered.
- **Matchers** use the built-in `URLPattern`, with Next.js's syntax:
  - `'/shop/:path*'`;
  - `'/((?!api|_next).*)'`;
  - `{ source, has, missing }` on headers, cookies and the query.

  A middleware that doesn't match costs nothing.
- **Caching.** Reading `context.cookies`, or a `Set-Cookie` on the answer,
  makes it `private, no-store`. A redirect or rewrite decided from the path
  alone stays cacheable. A middleware deciding per visitor from the raw
  request must say so with `context.cookies` or a `Cache-Control` of its own.
- **Time limit.** The whole chain shares one,
  `CROMBOLO_MIDDLEWARE_TIMEOUT_MS` (2 seconds). A middleware's clock stops
  while it awaits `next()`, so crombolo's own work and the page's rendering
  never count. A throw, or running past the limit, answers the error page with
  a reference, and the log names the middleware.
- **Preview.** The chain runs with the previewing editor as the visitor and
  `context.preview` true. A redirect shows the editor a notice instead of
  moving the frame. A browser that used a preview link has `context.preview` true too, and
  its redirects are followed.
- **The member's session** is looked up only when it is needed: for the `page`
  stage, or when `context.site()` reads something personal.
- **Next.js code.** `fromNextMiddleware(fn, { matcher })` runs a Next.js-style
  middleware as one link: `NextResponse.next()` carries on (with replaced
  request headers if given), `rewrite()` renders another site path,
  `redirect()` and any other response answer, and headers and cookies set on a
  `NextResponse` reach the final answer. This is unrelated to
  `@crombolo/next-integration/middleware`, which is a Next.js app's own.

The runner is `packages/server/src/middleware.ts`, and the stages are wired in
`server.ts` (`siteRequest`, `renderSite`, `pageStage`).

### Middleware kept with the components

`componentMiddleware()` in the config's list stands for every middleware of that stage kept in
`components/middleware/` (story 770), which changes with no restart:

```ts
// crombolo.config.ts
import { componentMiddleware } from '@crombolo/crombolo/middleware'

export default defineConfig({
  middleware: {
    request: [securityHeaders(), componentMiddleware(), regionRedirect()],
    page: [componentMiddleware()],
  },
})
```

```ts
// components/middleware/oldShop.ts
import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const oldShop = defineRequestMiddleware(
  { name: 'Old shop', matcher: '/shop/:path*', order: 20 },
  (_request, _next, { url }) =>
    Response.redirect(new URL(url.pathname.replace('/shop', '/store'), url), 308),
)
```

A new site's config lists it for `request` and `page`. A site made before adds the lines itself.
What is listed before the entry wraps the files' middleware, and what is listed after runs only for
what they let through. A stage whose list has no entry runs no file of that stage, and the entry
listed twice in one stage is refused at start.

**A module** holds as many as it exports, and nothing else: an export that is not a middleware, and a
default export, are refused. Code they share is a module elsewhere, in `components/shared/` say, and
browser code cannot import one.

| Made with | Stage | Its context |
|---|---|---|
| `defineRequestMiddleware(options, handler)` | `request` | no `page` or `member`: reading either is a type error |
| `definePageMiddleware(options, handler)` | `page` | both |
| `defineMiddleware({ stage, … }, handler)` | the one named, and the only way to write one for `route` | as its stage has |

`options` are `name`, which no other in the folder may have, `matcher` and `order`. **The order** in a
stage is the lowest `order` first, then by name, and one with no number runs after those with one.
Each keeps its own matcher and its own name in the log, and all share the chain's one time limit.

**When it changes.** They are read with each snapshot of the components, as routes are: a save changes
what every node runs, and a snapshot that has one which cannot run is not taken. The site does not
start with one. A request runs one set from its first stage to its last, whatever is saved
meanwhile. A module may export `dispose()`, called as its snapshot is retired.

**One that throws or overruns answers the error page,** as the config's does, and so does every request
where the files could not be loaded at all. None is ever passed over: one that guards pages would let
everybody in.

**Caches.** A change to one, and turning one off or on, clears the pages the site has kept, and a browser
that asks whether its copy is current is sent the page again. Two things are out of the site's
reach: a CDN's copies are its operator's to clear, and a permanent redirect (`301`, `308`) stays in a
visitor's browser whatever is done after. Answer `302` or `307` until one is sure.

**In the back office,** the Middleware row of Components lists what runs by stage, in order, the config's
too, beside the order a request goes through. The site's own are made, saved, renamed and deleted
there under an action's rules: with the Code permission, never while `CROMBOLO_CODE=locked`, compiled
first, audited, and by a publish where Main takes changes only by one. Moving one up or down rewrites
the numbers in the files, and is refused where one's `order` is worked out in place of written. With a
workspace chosen the row is the workspace's own, which its site and preview run
([`workspaces.md`](workspaces.md#components-stylesheets-and-scripts-story-377), "Its middleware").

**Turning one off** changes no code. It is kept with the site's settings, holds at once on the
node it is turned off on and on the others at their next look (5 seconds, 2 in development), and
stays through a rename. It asks for the Code permission alone, so it can be done on a site whose code
is locked: from the list, or with `crombolo components middleware disable <name>` and `enable <name>`,
here or with `--profile`. `CROMBOLO_COMPONENT_MIDDLEWARE=off` turns all of them off, for whoever has the
server: with it, files that could not run do not stop the start. One turned off can be turned on for one
workspace, to try a fix before visitors get it: `--workspace <name>`, or the list with the workspace chosen.

`crombolo components new middleware/<name> --stage <stage>` writes one, `crombolo components list
--middleware` prints the list, and `crombolo components check` names what a save would be refused for and
says why one is not run.

The files are read by `packages/render/src/middleware.ts`, and put in the entry's place by
`packages/server/src/site-middleware.ts`.

## Route handlers

A site's own endpoints are modules in `components/routes/` (stories 211, 767). Each named export
made with `route()` is one:

```ts
// components/routes/records.ts
import { Outcome, ok, route } from '@crombolo/crombolo/routes'

export const bySpecies = route('/api/records/:species', {
  GET: (_request, { params, site }) =>
    site().queries.observations.forSpecies(Number(params.species)),
  POST: async (request, { member }) => {
    const signedIn = await member()
    if (!signedIn) return Outcome.unauthorized('Sign in to add a record.')
    return Response.json(await addRecord(signedIn, await request.json()), { status: 201 })
  },
}, { members: true })
```

`crombolo components new routes/<name>` writes one, as **New route** does on the Routes row of
Components.

**A module** holds as many routes as it exports, and nothing else: an export that is not a route,
and a default export, are refused. It imports the site's code from elsewhere under `components/`
(`components/shared/`, say) and the site's packages, as an action does
([`actions.md`](actions.md)). Browser code cannot import one. A folder's and a module's name
holds only letters, digits, `-` and `_`.

**When it changes.** Routes are read with each snapshot of the components, so a save, in the back
office or to the file, changes what every node answers with no restart, and a request being
answered finishes on the code that took it. A snapshot's routes replace the last one's in one step.
A snapshot whose routes cannot serve is not taken: the last good one keeps answering, and the log
says why. The site does not start with one. A caller's count towards a rate limit carries over.
Code replaced stays in memory until the process stops, and a module is run again with each
snapshot that is loaded, so a timer or a connection started at its top level is started again: the
check warns of one, and a module may export `dispose()`, called as its snapshot is retired.

**In a workspace** (story 769) routes are the workspace's own: its site and its previews answer from
them, in its process, and they reach the live site at the publish, which says first what it does to the
addresses ([`workspaces.md`](workspaces.md#components-stylesheets-and-scripts-story-377)).

### Which route answers

Where two routes match one address, the more exact answers, whatever their files are called: fixed
words before `:id`, and `:id` before `:rest*`. So `/api/records/new` answers before
`/api/records/:id`, and that before `/api/:rest*`. Refused, naming both:

- two routes on one path, whatever its parameters are called, an extension's counted;
- two that match one address where neither is more exact, as `/api/:type/new` and
  `/api/records/:id` do for `/api/records/new`.

Two of one extension's own where neither is more exact are not refused: the first it declares
answers.

**The contract** is `@crombolo/common`'s (`route`, `RouteHandler`,
`RouteContext`, `SiteRoute`), re-exported by `@crombolo/crombolo/routes` with
crombolo's types bound. A server bundle declares its routes the same way
([`bundles.md`](bundles.md#routes)).

- **A handler** is `(request, context) => Response | Result`:
  - a `Response` is sent as it is;
  - an `Ok` is sent as JSON, so a `Result`-returning query can be the answer;
  - an `Outcome`, returned or thrown, answers its status. A redirect redirects,
    and an error is problem+json (`{ type, title, status, detail, errors }`).
    A request that prefers HTML gets the status page instead.
- **The context** holds `params`, `url`, `cookies`, `setCookie(name, value,
  options)`, `site()` (206's services, acting as the caller), `member()` (the
  signed-in member by cookie or bearer token, looked up when asked) and
  `signal`. 206's `cookies()`, `headers()` and navigation work inside a
  handler too.
- **Paths** use `URLPattern` syntax (`/api/:id`, `/files/:path*`) and start
  with `/`. Refused, by name: a path under `/umbraco`, `/crombolo`, `/media` or the back
  office, and the clashes above.
- **A route wins at its path**, ahead of content finding. When it hides a
  published page, the "Routes and pages" status check (group Site) names both.
- **Methods:** as declared. `HEAD` comes from `GET`, `OPTIONS` answers with
  `Allow`, and any other method gets a 405 with `Allow`.
- **Middleware:** only the `request` stage runs before a route; `route` and
  `page` are about pages.
- **Errors and time.** A throw is a 500 with a reference that the log line
  shares; the message is shown only where error details are.
  `CROMBOLO_ROUTE_TIMEOUT_MS` (10 seconds) answers 504 and aborts `signal`. The
  limit covers the time to the handler's answer; a body it streams after that
  runs for as long as the visitor reads it.
- **When `signal` ends.** It is aborted when the visitor leaves, when the
  handler overruns, and once the answer has been sent: its body read to the
  end, failed or cancelled (reason "The answer has been sent."). A streamed body
  can read from it to its last chunk; work a handler leaves running after it
  answers, still listening, is stopped then: give it to
  [`after()`](#after-the-answer-is-sent). Ending it lets the server let go
  of what a listener holds (story `224`).
- **Caching.** Every answer is `private, no-store` unless a `GET` or `HEAD`
  handler sets its own `Cache-Control`.
- **Nodes:** routes answer where the site is served (`all` and `web`), never
  on an `api` node.

| Option | Default | |
|---|---|---|
| `members` | anyone | `true` for any signed-in member, or `{ groups: [...] }` (in any case): 401 or 403 before the handler runs |
| `csrf` | on | a cookie-authenticated `POST`, `PUT`, `PATCH` or `DELETE` must come from this site or carry the anti-forgery token; `false` for a webhook receiver |
| `rateLimit` | the site's | `{ perMinute, by: 'member' \| 'caller' }`, or `false` for none |
| `cors` | off | answers the Delivery API's allowed origins (`deliveryApi.cors.allowedOrigins`), pre-flights included |

**CSRF.** A request counts as from this site when its `Sec-Fetch-Site` says
`same-origin`, or its `Origin` is the site's. Otherwise it needs the member's
anti-forgery token: a `Crombolo-Antiforgery` header, or an `__antiforgery`
form field. The layout writes the token with `<AntiforgeryMeta />`, and
`crombolo.fetch` from `/crombolo/bundle.js` sends it. A bearer-token call is
never checked, and neither is a visitor's.

**Rate limits.** Every route has the site-wide default:
`CROMBOLO_ROUTE_RATE_LIMIT_PER_MINUTE` (2000 a minute per caller; 0 for none).
That is high enough to stop only a flood. A caller is the member when signed
in, otherwise the address, which is the connection's or the last
`X-Forwarded-For` entry behind a private proxy. Each server counts in its own
memory, so behind N servers the limit is N times as large. A caller over the
limit gets 429 with `retry-after`.

**Next.js route modules.** `fromRouteModule('/api/hello', module)` takes a
Next.js-style `route.ts`: its exported `GET`, `POST` and so on, called with
`{ params }` as a promise. Its exported `csrf`, `rateLimit` and `members` are
honoured.

### Routes in the back office

The Routes row of Components lists every address the site answers: its methods, who may call it,
what it turns off ("Takes posts from other sites", "No rate limit", "Answers other origins"), the
published page it hides, and the module or the extension it comes from. The site's own are made,
saved, renamed and deleted there under an action's rules: with the Code permission, never while
`CROMBOLO_CODE=locked`, compiled first, audited and recorded as a change. An extension's are
listed alone. A save that would leave the site's routes unable to serve is refused, naming each
route, and nothing is written.

A save asks first, with what it turns off, where it takes a protection away (`csrf: false`,
`rateLimit: false`, `cors: true`, or `members` gone from a route that had it) or takes the address of
a published page. A file saved in an editor, or by the command line, is listed the same and asks
nothing. With a workspace chosen the row is the workspace's, and a save there changes its copy alone.

`crombolo components list --routes` prints the same list, and `crombolo components check` names every
problem a save would be refused for. Both start each granted extension that has a root, apart, to ask
what it answers.

The pipeline is `packages/server/src/routes.ts`, which path is more exact `route-paths.ts`, and the
routes of a snapshot `site-routes.ts` beside it.

**Behind a proxy** (story 220). Where a site splits its `api` node from its
`web` nodes (`CROMBOLO_ROLE`), the proxy divides the `/crombolo/` paths so:

| Paths | Sent to |
| --- | --- |
| `/crombolo/bundle.js`, `/crombolo/forms.js`, `/crombolo/islands.js`, `/crombolo/islands/*`, `/crombolo/forms/*` (a form drawn before 0.109.0, told that its page has changed), the Delivery API under `/crombolo/delivery/api/` | any node |
| `/crombolo/actions/*` (server actions), the site's own routes, its pages, its public files, `/css/`, `/scripts/`, `/sitemap.xml`, `/robots.txt` | a node that serves the site: `web` or `all` |
| The back office, the Management API and the remote protocol, under the back-office path | a node that serves the back office: `api` or `all` |

So sending `/crombolo/*` to the `api` node works once `/crombolo/actions/*`
goes to a `web` node: an `api` node answers a server action, and a site route,
with 404.

## After the answer is sent

`after(run)`, from `@crombolo/crombolo/server`, runs a few lines once the visitor has their answer
(story 772): counting a view, or telling another service. It may be called in a middleware, a route
handler or a server action, and nobody waits for it.

```ts
import type { Middleware } from '@crombolo/crombolo/middleware'
import { after } from '@crombolo/crombolo/server'

export const countViews: Middleware = async (_request, next, { page }) => {
  const answer = await next()
  if (page && answer.status === 200) after(() => views.add(page.key))
  return answer
}
```

- **When it runs.** Once the answer's body has been sent, has failed or was cancelled by a visitor who
  left, whatever the status. One request's run one after another, in the order asked for, and different
  requests' side by side. One called inside another runs after those already waiting.
- **It is not a job.** It runs once, on the server that answered, and is never tried again. It is lost
  where it throws or overruns, where too many wait, and where the server stops or dies first. Work that must
  happen is a [background job](#background-jobs), and an e-mail or a call that must go is sent from the
  action or the route itself.
- **What it has.** `site()`, `cookies()` and `headers()` are the request's: the same visitor, in the same
  workspace or preview. What is wrapped in [`interceptable`](actions.md#performed-only-on-the-live-site) is
  intercepted there as in the request and logged, and is listed on no page.
- **What it can't do.** Set a cookie or a header: it throws, saying the answer has gone.
- **What it sends** with `site().email.send` and `site().http.post` is queued as it finishes and then
  tried again as any other. Nothing is queued where it throws, overruns or is cut off.
- **Its time.** `CROMBOLO_AFTER_TIMEOUT_MS` (10 seconds) each, and none of the middleware's or the
  route's. Past it, it is cut off and its own `signal`, as in `after(async ({ signal }) => …)`, is aborted. A
  route's `signal` has already ended by then.
- **How many may wait.** `CROMBOLO_AFTER_LIMIT` (1,000) on each server. Past it the oldest not yet started
  are dropped.
- **A server that stops** gives those waiting up to five seconds, before its database closes, then cuts off
  the rest.
- **What was lost** is in the log, with the reference the request's other lines and its error page carry, and
  counted: `crombolo status` (`after` in `-o json`) and the status checks say how many each running server
  has lost since it started.
- **Anywhere else it throws,** saying where it may be called. A template can't call it, since a page a browser or
  a CDN has kept is not drawn again, and neither can a job.

An answer that something waits for is sent in chunks, with no `Content-Length`. The code is
`packages/server/src/after.ts`; a workspace's own process is in
[`workspaces.md`](workspaces.md).

## Server actions

A form, or an island, calls a function on the server directly, as a Next.js `'use server'` function
does (story 219). It is exported from a module under `components/actions/`, loaded with the views
that use it (story 644), and a form works with no JavaScript:

```tsx
import { actionState } from '@crombolo/crombolo'
import * as profile from '../actions/profile.ts'

const sent = actionState(profile.save)
<form action={profile.save}>…</form>
```

[`actions.md`](actions.md) is the guide and the reference: writing one, the post and its answer,
changing one in a workspace, `interceptable`, which keeps what an action, a route, middleware, a
template or a job does from being performed off the live site, and trying one.

## Forms

A form is a component of the site's own, a file in `components/forms/` that names a type and an action
and draws the type's fields (story 741). A page draws it as any other:

```tsx
import { TableBookings } from '../forms/tableBookings.tsx'

<TableBookings />
```

`defineForm` keeps what is not markup: the `<form>` element, its signed field, the honeypot, the
summary of what was wrong, and a mandatory field the markup leaves out. `<FormStep>` draws one in steps.
[`forms.md`](forms.md), "A form as a component", is the reference.

What a form says is read from its file by the server and handed to the render by that file
(`siteForms` of `Renderer`), so a form is drawn only by a page. Its file is held in a generation without
the types it imports, its source in `.forms/` beside the views (`formTransform`).

## Islands

A view whose first statement is `'use client'` runs in the browser (story 209;
writing one: [`writing-components.md`](writing-components.md), "Interactive
parts").

1. **On the server it is a stub.** While views are copied into a snapshot
   generation, a client module is written as a stub:
   - each of its exports renders a `<crombolo-island>` holding its props as
     JSON in a `<script type="application/json">`, then its `fallback` or its
     `children`;
   - the JSON has `<`, `>`, `&`, U+2028 and U+2029 escaped, so nothing in it
     can close the script;
   - the source is kept under the generation's `.islands/src/`.

   The server never imports React. The snapshot transform is
   `islandTransform` (`packages/render/src/islands.ts`).
2. **Its browser code is built with the generation.** `buildIslands`
   (`packages/server/src/islands.ts`) bundles, in one `Bun.build` before the
   generation is rendered:
   - the client modules, from their source;
   - `components/client/*`, which `<Island>` mounts;
   - React's mount, `@crombolo/crombolo/islands-react`.

   The output, with code splitting and hashed names, goes to `.islands/out/`
   with a `manifest.json`, and is served at `/crombolo/islands/<generation>/…`
   with immutable caching. A page always loads the code built from the views
   it rendered with, and an edit in development is a new generation like any
   other. A failed build is logged, naming the component, and the generation
   still serves: its islands show their fallback. A workspace's islands are
   built with its own generations, and served on its site alone
   ([`workspaces.md`](workspaces.md#components-stylesheets-and-scripts-story-377), story `755`).
3. **A page with an island ends with two tags**, before `</body>`: a `<meta
   name="crombolo-islands">` naming its manifest, and `<script type="module"
   src="/crombolo/islands.js">`.
   - **The loader** finds each island, waits for its `data-load` (`visible`,
     `idle` or `load`), imports its module once however many islands share
     it, and mounts it. A client component is rendered with React, with the
     server-rendered children as its `children`. An `<Island>` module is
     given the element and its props. A missing or failing island keeps its
     fallback and says so in the console.
   - **No inline script.** Crombolo writes no inline executable script: the
     props are data and everything else is a file. A strict `script-src
     'self'` policy works, and the pages stay cacheable at a CDN, where a
     per-request nonce could not.

**The boundary.** A client module importing server-only code
(`@crombolo/crombolo/server`, `/headers`, `/navigation`, Crombolo's internal
packages, `node:` and `bun:` modules) fails the build with both files named,
and `crombolo components check` reports it without importing the module.
Those three entry points also throw if a browser ever loads them.

**A Vite build instead.** With `islands: { manifest: 'dist/.vite/manifest.json' }`:
- **Production:** Crombolo bundles nothing. It serves the files Vite built at
  `/crombolo/islands/vite/…`, and makes Vite's manifest over into its own by
  source path. The site's Vite config lists its client modules,
  `components/client/*` and `@crombolo/crombolo/islands-react` as inputs.
- **Development:** `islands.devServer` points at Vite's dev server, and the
  islands load from it.
- **In a workspace** (story `755`) its pages use these until it changes what
  runs in the browser. Then Crombolo builds all its islands, without the site's
  Vite plugins: a component that needs one shows its fallback there.

Templates are the same either way. Building ahead, for hosts that cannot
write at runtime, is story `218`.

Islands need snapshots, which the server always takes. A `Renderer` built
without them, as some unit tests build one, imports client modules as they
are.

## Deferred parts

A view module whose first statement is `'use deferred'` (story 263) renders in
a request of its own, for the visitor, so the page around it can be the same
for everyone. It is how a page greets a member by name and is still kept by a
CDN.

```tsx
// components/shared/greeting.tsx
'use deferred'
import { usePage } from '@crombolo/crombolo'

export default function Greeting() {
  const { member } = usePage()
  return member ? <a href="/account">Hi {member.name}</a> : <a href="/sign-in">Sign in</a>
}

// in the layout
<Greeting fallback={<a href="/sign-in">Sign in</a>} />
```

In the page, each use is a `<crombolo-deferred>` placeholder holding its
`fallback`, which is what a CDN keeps, and what a crawler and a visitor
without JavaScript see. `/crombolo/deferred.js` fetches each part from
`/crombolo/deferred`, with the visitor's cookies, and puts it in place of the
fallback; the answer is `private, no-store`. A use without a fallback leaves
an empty placeholder until the part arrives.

- **Props travel in the part's address as JSON**, signed so a visitor cannot
  change them: data only, as an island's props. A function, a date or JSX is
  refused, naming the part.
- **The part sees the page it sits on** through `usePage()`, and the member,
  cookies and headers of the visitor. A part on a page the visitor may not
  see answers nothing, and the fallback stays.
- **The page is not marked personal by a part**, since the part is not in it:
  a file that only a deferred part imports is not checked for `member`.
- **Islands inside a part** do not mount: the part's markup is put in place
  without running scripts. A part dispatches `crombolo:deferred` on its
  placeholder once it is in.
- **A part's address names the views it was rendered under** only through its
  module's path: a deploy that removes the module leaves the fallback.

## Stylesheets and scripts

The site's own files are served from `css/` at `/css/…` and from `scripts/` at
`/scripts/…`. Each is also served at an address that names its content
(story 260): `/css/site.css` is `/css/site.3f9a1c2b.css` while the file is as
it is now, the hash the first eight characters of a SHA-256 over its bytes.

| Address | Kept |
| --- | --- |
| `/css/site.3f9a1c2b.css`, the hash of the bytes sent | a year, `immutable` |
| `/css/site.css` | asked for again each time (`no-cache`), with an ETag |
| a hash that is no longer the file's | `404`, `no-store` |

A template links a file by `asset()`, which answers the hashed address from
memory:

```tsx
import { asset } from '@crombolo/crombolo'

<link rel="stylesheet" href={asset('/css/site.css')} />
<script type="module" src={asset('/crombolo/forms.js')}></script>
```

- **Each server hashes every file as it starts**, and a file watcher hashes
  one again when it changes. A watcher does not fire on every mounted volume
  or bucket: there, a changed file keeps its old address until a restart or an
  import, which tells every node to hash again, and that address answers `404`. A hashed address is checked against the bytes
  it is about to send, so a change the watcher missed is never kept for a
  year under the wrong name.
- **A file the site does not have** keeps its plain address, and development
  says so.
- **During a deploy**, a page a CDN still holds, or one that reaches a server
  not yet updated, names an address that answers `404` until the page is
  fetched again; short page lifetimes keep that window small.
- **The scripts Crombolo writes**, `/crombolo/forms.js`, `/crombolo/bundle.js`,
  `/crombolo/islands.js` and `/crombolo/deferred.js`, are kept a year at their
  hashed address, which `asset()` gives for the first two and the page writes
  for the loaders. An upgrade changes it. Their plain addresses are
  `no-cache`.
- **Nothing inside a stylesheet is rewritten**: a `url(...)` keeps the address
  it names, which still works. Bundling is a build step a site chooses.

## Styling with Tailwind

Every site can style its views, partials and components with
[Tailwind](https://tailwindcss.com)'s classes, with no import and no build step
(story 452). A class written in a view is styled on the page, in development and in
production:

```tsx
export default function Card({ model }: PageProps) {
  return <article className="rounded-lg bg-white p-6 shadow md:p-8">{model.name}</article>
}
```

- **The server generates the stylesheet** with Tailwind's JavaScript compiler (the
  `tailwindcss` package, version 4, which the CMS ships and upgrades in its releases, and
  loads at the first build, so never with `styles.tailwind` off): at
  boot, on every save of a view, partial or component in the template editor, and in
  development as a view changes on disk. It reads every `.tsx`, `.ts`, `.jsx`, `.js` and
  `.html` file under `components/` for anything that could be a class, and Tailwind keeps
  those that are. No native binary is involved, so the container image and a Windows host
  need nothing new.
- **It is served at `/css/tailwind.css`** through `asset()`, as the site's own stylesheets
  are: `/css/tailwind.3f9a1c2b.css`, kept for a year, its hash of its bytes. A new class
  saved makes a new hash, and the next page links the new one. A node keeps its last few
  stylesheets at their addresses, so a page rendered just before a change still finds
  its own. Every server builds the same file from the same views, so the nodes of a
  cluster agree without telling each other.
- **Every page links it**, in its `<head>`, before the first stylesheet there, so the
  site's own CSS wins where both set something. Tailwind's rules are in CSS layers, which
  an unlayered stylesheet beats anyway. A view that links `/css/tailwind.css` itself,
  usually as `asset('/css/tailwind.css')`, is not given a second link. A page with no
  `<head>`, and an e-mail, gets none.
- **Tailwind's base reset (preflight) is included.** It zeroes margins, makes headings
  the size of body text and takes the bullets off lists, where the site's own CSS says
  nothing about them. `styles: { tailwind: false }` in `crombolo.config.ts`, or
  `CROMBOLO_STYLES_TAILWIND=false`, turns all of it off
  ([`configuration.md`](configuration.md#settings-with-no-environment-variable)).

### The site's own input

`css/tailwind.css`, when the site has one, replaces Tailwind's default input
(`@import "tailwindcss";`). A new site starts with exactly that line, so Tailwind's own
editor extension (VS Code, Cursor) switches on for anyone working on it locally. It is
where a site adds its theme, plugins and extra sources:

```css
@import "tailwindcss";

@theme {
  --color-brand: #ff6600;
  --font-display: "Fraunces", serif;
}

@plugin "@tailwindcss/typography";
@source "../content";
@source inline("prose prose-lg text-brand");
```

- `@theme` values are classes at once: `bg-brand`, `font-display`.
- `@source` names more files to read for classes, relative to `css/`; `@source not`
  leaves some out, and `@import "tailwindcss" source(none);` reads only what `@source`
  names.
- `@import` reads Tailwind's own files, the site's files under its folder, and a
  package's stylesheet; `@plugin` loads a package the site installed.
- The file is still a stylesheet of the site's, edited in Settings like the others, but
  what is served at `/css/tailwind.css` is always the generated stylesheet, never the
  input.

**A `css/tailwind.css` that doesn't compile** is logged with its line
(`css/tailwind.css:3 does not compile, so the last good Tailwind stylesheet stays served:
Missing closing } at @theme`), and the last stylesheet that compiled keeps being served
and linked. In development the page shows the error in a banner, as it does a type
error, until the file compiles again. `crombolo install` reports it as a problem.

### Classes in content

Classes typed into a rich text editor, or into pasted HTML, are in no view, so the server
never sees them and they are not generated. Name them in `css/tailwind.css` with
`@source inline(…)`, which takes Tailwind's brace expansion:

```css
@source inline("text-center bg-{red,amber,green}-{100,500}");
```

### Completion in the template editor

The back office's template editor completes Tailwind's classes as they are typed, inside
`className="…"` and `class="…"`, and in strings and template strings given to them,
`clsx(…)` and `cn(…)` included: the classes matching what is typed, the variants
(`hover:`, `md:`, `dark:` and the rest) combining with them, each with the CSS it makes
and a swatch for a colour. Hovering a class shows its CSS. The site's own `@theme` is in
the list, read once as a view is opened from
`/umbraco/crombolo/api/tailwind-classes`. A class Tailwind doesn't know isn't marked:
it may be the site's own. With Tailwind off, nothing is offered.

## Public files

Files in `public/` are served at the root of the site at the same paths (story
284): `public/images/logo.png` is `/images/logo.png`. It is where a logo, a
font, a favicon, a vendor's built files or a verification file go. Next.js has
`public/` and ASP.NET has `wwwroot/`, so a site moved from either keeps its
links. The folder is set by `CROMBOLO_PUBLIC_DIR`, and a site without one
behaves as if the feature were not there.

It belongs to the developer. The back office does not edit it. A workspace can add, replace and
remove a file of it (story 1221, `docs/workspaces.md`, "Public files"), and it travels
with the site in a bundle, a push and a pull (`docs/bundles.md`, "Public
files").

**Who answers at an address**, in order:

1. The CMS's own paths: the back office, `/umbraco/`, `/crombolo/`, `/media/`,
   `/css/`, `/scripts/`, `/health` and `/.well-known/crombolo-remote`. A file at
   one of these is left out and never answers.
2. A file in `public/`.
3. A File in the content tree (story 450, "Files in the content tree" below).
4. The generated `/robots.txt` and `/sitemap.xml`, which a file or a File of that
   name replaces.
5. The site's own routes.
6. Its pages.

`crombolo components check` names a file that never answers, one that takes a
route's address and one that replaces a generated file. It reads no database
for pages, so a file hiding a page is reported by the server instead, in its log
as it starts.

**What is served**

- **Regular files inside the folder.** A symlink counts when it ends at a file
  inside the folder.
- **No dotfiles,** at any depth, except what is under `.well-known/`, for
  `security.txt`, app links and certificate challenges. `/.env` answers `404`.
- **`GET` and `HEAD` only.** Another method goes on to a route or a page.
- **Bytes, never run.** `.js`, `.html` and `.svg` are sent with their content
  type and `X-Content-Type-Options: nosniff`.

**Caching** works as for stylesheets, with an ETag from the file's size and
modified time:

| Address | Kept |
| --- | --- |
| `/images/logo.3f9a1c2b.png`, from `asset('/images/logo.png')` | a year, `immutable` |
| `/images/logo.png` | asked for again each time (`no-cache`), with an ETag |
| a hash that is no longer the file's | `404`, `no-store` |

A file whose own name looks hashed, such as a vendor's `app.3f9a1c2b.js`, is
served as itself. A file is hashed the first time `asset()` asks for it, not
as the server starts, so that first page reads the file once.

**A list, not the disk.** The folder is listed as the server starts and again
when it changes, so a page request asks a map and makes no file system call,
and only a path in that list can be served.

- **A file added while the server runs** is served without a restart, in
  development and in production, and so is a folder made after it started.
- **A watcher does not fire on every mounted volume,** and never for another
  machine's write to a network folder. A file written by hand on one stays
  unseen until a restart, where `/css/` would find it. An import tells every
  node instead (story 285, `docs/operations.md`, "Nodes sharing a folder").
- **Behind a proxy,** public files go to a node that serves the site, `web` or
  `all`, and `api` answers `404`. A `web` node on its own disk gets them from a
  deploy, not from a bundle applied on another node.
- **Range requests are not supported,** so a large video belongs in media.

## Files in the content tree

A **File** is a content item served at its name exactly, extension included
(story 450): `llms.txt` at the root is `/llms.txt`, a verification file, a guide
for agents at `/docs/agents.md`. Being content, it is edited, approved,
scheduled, held in a workspace, kept in history and moved between sites as any
page is, with no developer and no deploy. `public/` stays the developer's, for
what belongs to the site's code.

**The File type** is built in (`fileItem`), the same in every site. It has one
field, its **body**: text written in the back office, or an uploaded file. It
never has a view or a layout. The Create menu offers it at the root and under
every page whatever a type lists as its children, since the server adds it to
the allowed-at-root and allowed-children answers for documents; under a File
or a Folder only File and Folder are offered, and a page is refused there.
Whoever may create content under a page may make one.

**The Folder type** is built in too (`fileFolder`, "Folder"), with no fields. It
is offered right after File wherever File is, and may go wherever a File may. It
holds Files and Folders: its name is a segment of their addresses, exact and
never a slug. A Folder's name is letters, digits and hyphens only, with no spaces
or dots, except `.well-known`, for the files the web expects there. It answers nothing at its own address, has
the folder icon in the tree, and is never in a menu built with `visibleOnly`, nor
in the sitemap. The Delivery API lists it as any item, with no `body`.

**Its name is its address.** Kept as typed, never made a slug, it is one segment
of the address: no `/`, `?`, `#` or `\`, and no leading dot except inside
`.well-known`. The name editor offers only the kinds below as a File's ending, so
a new File always has one, and a folder is a Folder. A File with no
extension, which 0.84.0 made for a folder, is still one: it holds Files and
Folders, has no body, and answers nothing at its own address, exactly as a
Folder does. A top-level Folder or folder File stays in its Files' addresses, so
`docs/agents.md` is `/docs/agents.md` even where the top level is left out of
page addresses. Two items that would answer at one address are refused when
saved, naming both. Addresses match whatever their case, as page addresses do. A
File or Folder at the root is never the home page, and never in a menu built with
`visibleOnly`, nor in the sitemap.

**Kinds of File**, by extension; any other is refused, naming the list:

| Extension | Served as | Body | Edited in |
| --- | --- | --- | --- |
| `.txt` | `text/plain; charset=utf-8` | text or upload | a text area |
| `.md` | `text/markdown; charset=utf-8` | text or upload | the Markdown editor, with its preview |
| `.json` | `application/json` | text or upload | the code editor, in JSON, checked well-formed |
| `.webmanifest` | `application/manifest+json` | text or upload | the code editor, in JSON, checked well-formed |
| `.xml` | `application/xml`, sandboxed | text or upload | the code editor, in XML, checked well-formed |
| `.csv` | `text/csv; charset=utf-8` | text or upload | a text area, its first 20 rows as a table |
| `.html` | `text/html; charset=utf-8`, sandboxed | text or upload | the code editor, in HTML |
| `.svg` | `image/svg+xml`, sandboxed | text or upload | the code editor, in XML, with its image beside it |
| `.pdf` | `application/pdf` | upload | the upload field |
| `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.ico` | their image type | upload | the upload field, with the image |

Every answer carries `X-Content-Type-Options: nosniff`, and HTML, SVG and XML
`Content-Security-Policy: sandbox`, as `public/` serves them (story 435), so
nothing in them runs. The body field (`Crombolo.PropertyEditorUi.FileBody`)
chooses its editor from the File's name and changes when it is renamed. A body
of the other kind, text on an image or an upload of another type, is kept until
the save, which is refused until the body is replaced. JSON and XML that aren't
well-formed are refused naming the line and column, in the editor as you type and
again on the server, so one is never published. The checks are one module,
`@crombolo/backoffice-host/file-kinds`, that both run.

**Where the bytes live.** A text body is the item's property value, in the
database, so versions, workspaces and changes carry it as any text. An upload is
at most 10 MB and goes to the site's file store (the media store's folder, S3 or
Azure) under `files/<item key>/<number>/<name>`, and the value holds that key.
The number is a random one, made for each upload. Before 0.118.0 it was the
version's, and a file stored then keeps its address. It says nothing of the
version: what a version's file is, is asked of the value it stores, never worked
out. Each version keeps its own object, so history and revert work; one no version
names any more goes with the hourly version cleanup. `/media/` never serves the
prefix and the store's public address is never given for it, so the only ways in
are the File's own address and the Delivery API's file route, with their checks.
A CDN put directly in front of the store's root must leave `files/` out. A bundle
and a change carry an upload as a blob, as a media file, with `missing-blob` when
it is not there.

**Serving.** A published File comes from the published cache, with an ETag over
its bytes, the Cache-Control a page of its type would have, and purge tags; a
publish clears it. Public Access applies as to a page: a visitor who may not see
it gets the login or error page at its address. Preview shows the draft's bytes as
a browser would, `/<key>` or its address, never kept.

**Something above it answers.** A File at an address the CMS or a `public/` file
answers is saved, with a warning naming what wins, and is never served there. The
server's log says so as it starts, and `crombolo components check` reports it from
the site's database when it can read one. A File named `robots.txt` or
`sitemap.xml` replaces the generated one, and a File wins over a route and a page.

**Linking to one.** Content pickers and rich-text links choose a File as any
item, and link to its address. A view links by path with `file()`, exported beside
`asset()`:

```tsx
import { file } from '@crombolo/crombolo'

export default () => <a href={file('/docs/agents.md')}>agents.md</a>
```

`file('/docs/agents.md')` answers that File's address while a published File
answers there. Otherwise it keeps the path, and development logs that no File is
there. The link names the path, not the item, so a File moved or renamed leaves it
at the old path; the server's log names, as it starts, each `file()` path in a
view that no File answers. The template editor's Insert menu has **A link to a
file**: it picks a File from the content tree, and writes the link at the cursor
and `file` into the view's imports.

**A guide for agents.** The File the remote's `agentsGuide` names (story 370)
says in its editor that coding agents read it as instructions. Anyone who edits
it is writing instructions for those agents: page permissions apply, and a site
that cares puts it under a workflow. Nothing more is required of it.

## Blocks

A block renders with its own component, found by its element type (story 184):
`<Blocks items={model.value('sections')} />` renders each block with
its element type's template's default export, the file of its alias under
`components/content-types/` (story 520), given `{ content,
settings, block }`. A Single Block's value, one block or `null`, is taken as
well as a list: `<Blocks items={model.value('hero')} />` (story 345).

Every block editor's value is read through one reader, `readBlocks` in
`@crombolo/core`, with `BLOCK_EDITORS` the one list of the editors that hold
blocks: Block List, Block Grid, Single Block and rich text. Rendering, menus, the
Delivery API, content files, the command line and the alias check all read
blocks through it, so a new block editor is one change there. A new kind of block is one new file, not an edit to every
template that lists blocks. It is Umbraco's partial-per-element-type convention
(`blocklist/Components/<alias>`), for TSX.

- **The lookup** goes through the render scope (`blockComponent`), which the
  renderer fills for each page with `Renderer.blockComponent`. It imports from
  the page's own views generation, so a changed block component is taken up
  as a changed template is. The alias must be one plain segment
  (`[A-Za-z0-9_-]`), so an element type alias cannot reach outside
  `components/content-types/`.
- **A template's own mapping wins**, there only: `<Blocks items={…}
  components={{ quote: PullQuote }} />`. Harbourstone renders its `highlight`
  blocks as rows through the file, and as figures on the home page by mapping
  the type.
- **A missing component** renders nothing to visitors. In preview, which is
  the one render that passes `preview: true` (`RenderRequest`), it renders a
  placeholder naming the element type and the file to create. `<Gap>` renders
  the same way, for a part of a template
  ([`writing-components.md`](writing-components.md#a-gap-in-a-template)).
- **A Block Grid** renders Umbraco's block-grid markup, so Umbraco's default
  stylesheet and CSS written for it apply unchanged:
  - `umb-block-grid` with `--umb-block-grid--grid-columns`;
  - `umb-block-grid__layout-container`;
  - `umb-block-grid__layout-item` with `data-content-element-type-alias` and
    `--umb-block-grid--item-column-span` / `--umb-block-grid--item-row-span`;
  - `umb-block-grid__area-container` with
    `--umb-block-grid--area-grid-columns`;
  - `umb-block-grid__area` with `data-area-alias`.

  A block's areas, rendered, are its component's `children`; it places
  `{children}` where they go, as Umbraco's `GetBlockGridItemAreasHtmlAsync`
  does.
- **Tooling:**
  - `crombolo components new --block <alias>` writes the file, typed with
    `BlockProps<typeof alias>` from the type's file beside it;
  - `components check` warns of a block component whose name is no element
    type.

The code is in `packages/render/src/blocks.ts`.

## Hostnames

Schema travels between environments; hostnames cannot, because they mean
something different in each one. A site may keep them in `domains.ts` beside
`crombolo.config.ts`, with `${VAR}` read from the environment when it is
applied, so one committed file serves them all:

```ts
import { siteDomains } from '@crombolo/crombolo/schema'
import { frFR } from './schema/languages.ts'

export const domains = siteDomains([
  { node: '/', host: '${SITE_HOST}' },
  { node: '/Home/French', host: 'fr.harbourstone.example', culture: frFR },
])
```

```bash
bunx crombolo domains                 # what the file declares, and what is bound here
bunx crombolo domains set / --host '${SITE_HOST}'      # writes the file, then applies it
bunx crombolo domains set /Home/French --host fr.example=fr-FR
bunx crombolo domains apply           # what a deploy step runs; what boot does
bunx crombolo domains undo            # put back the file the last write replaced
```

The file is the truth: boot converges the `domain` table onto it, so deleting an
entry unbinds that hostname. A site with no `domains.ts` is left alone, and
the backoffice stays the only way — and on a site that has one, a save in the
backoffice writes the file too, so the next boot does not undo it.
`docs/rendering.md` has the routing rules.

## How a changed view reaches a running site

A view is a module, and `import()` caches modules in the runtime keyed on the
resolved path. There is no eviction; a cache-busting query works on Node but not
on Bun; and on every runtime the graph *beneath* a re-imported file stays pinned,
so re-reading `homePage.tsx` would still render the layout it first imported.
That is why a saved template cannot simply be read again.

Only a **new path** is read fresh. So the server renders from a content-addressed
copy of the tree:

```
<site>/.crombolo/components/<hash>/homePage.tsx          ← imported
<site>/.crombolo/components/<hash>/components/layout.tsx ← resolves inside the snapshot
```

The hash is of the whole tree, because a template's behaviour is its import
graph: `homePage.tsx` can be byte-identical while the layout it uses changed.
Structure is preserved, so a view's own relative imports resolve unchanged, and
no request can mix a new template with an old layout.

A change is noticed two ways. A template saved in the backoffice is snapshot
before the save returns. Anything else — a deploy, a file written in the
container — is caught by a periodic re-hash on the render path, behind a TTL,
single-flight, with the current snapshot serving while it runs. One render after a
change may still be the old generation; the next is not.

Because the name is the content, nothing is wasted: an unchanged tree yields the
same hash, so no copy and no re-import, and reverting a change returns to a
generation already loaded. It also takes the mount off the request path entirely
— the bucket is read when the tree changes, never per render.

| Setting | Default | Development |
| --- | --- | --- |
| `CROMBOLO_COMPONENTS_CACHE_DIR` | `<site>/.crombolo/components` | same |
| `CROMBOLO_COMPONENTS_GATE_MS` — how often a node looks | 5,000 | 500 |
| `CROMBOLO_COMPONENTS_SWAP_MS` — floor between generations | 10,000 | 0 |
| `CROMBOLO_COMPONENTS_GENERATION_LIMIT` | 250 | 250 |
| `CROMBOLO_COMPONENTS_KEEP` — generations left on disk, besides those used in the last hour | 3 | all, until boot |

Three things to know before changing them:

- **The cache directory must sit inside the site**, for the `jsx-runtime` reason
  above, and outside `components/`, or it would snapshot itself. Both are refused at
  boot, and `crombolo status` reports the same check so a deploy learns first.
- **It is cache**, and what no server uses is cleared at boot, so it must not be anything you would mind
  losing — it is rebuilt from `components/` in milliseconds. Compose keeps it on a
  tmpfs so it never reaches the bind mount, where `--watch` would see it.
- **Each generation stays in the runtime's registry until restart** — about 88 KB
  for a small tree. That is what the generation limit bounds: at the limit a node
  **freezes**, keeps serving the views it has, refuses newer ones and says so in
  its log and on `/health`. It stays `ok` deliberately: a runaway writer should not
  turn a stale template into an outage. Restarting clears it.
