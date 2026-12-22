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
  'subtitle'." The editor is given the type's file and `@crombolo/crombolo/schema`
  (`<backoffice>/crombolo/api/editor-types`), so it agrees with `crombolo types check`.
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
  an async one is refused with an error saying so.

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
  performs it ([Performed only on the live site](#performed-only-on-the-live-site)).
- **Run** on a node that owns writes (`all` or `api`), one job at a time per
  node, claimed so two nodes never run the same one. A job that throws is
  tried again after 30 seconds, then a minute, two, four, up to an hour
  between, five times in all; then it is failed and kept with its error.
- **Stopping** aborts the running job's `signal`. A job that finishes, or
  throws, within ten seconds is done or queued again; one that has not is put
  back in the queue without counting the attempt. A node that dies leaves its
  job to be queued again two minutes after its last heartbeat.
- **Schedules** are cron's five fields, read in an IANA timezone (UTC when none
  is named), so 02:00 stays 02:00 local across daylight saving. Exactly one
  node queues each occurrence. After downtime a missed occurrence runs once,
  however many were missed; `missed: 'skip'` drops it instead. A new schedule
  waits for its first occurrence.
- **Refused at boot:** an export that is not a function, one function listed
  under two names, a schedule naming no job, and an expression or zone that
  does not parse.
- **Settings → Background jobs** lists every owner's jobs, the site's and its
  bundles', newest first, with their progress and errors; a failed one can be
  run again by hand, which is audited. Done jobs are kept a week.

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
      {token ? <ResetPasswordForm token={token} returnUrl="/sign-in" /> : <ForgotPasswordForm />}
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
  other. A listed group that does not exist stops the boot: on a new site make it
  first (`crombolo members groups new`).
- **`delete(key)`** is for good: members have no recycle bin. There is no `create`.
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
  [Performed only on the live site](#performed-only-on-the-live-site)).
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
  a card in the user's profile, a header app. A panel with `everyone: true` needs no grant,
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
its comments, and keeps what it replaced as `domains.ts.bak`.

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
code that changes content outside a request and reads straight after.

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
  and is not kept.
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

**Catching up.** Each poll compares the latest committed checkpoint with the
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
  may read the document may ask: the back office, a command-line token, or a
  sign-in through a provider. It is `403` otherwise, and each link asked for is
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
  [intercepted](#performed-only-on-the-live-site), and a cart's checkout makes a temporary order.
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
    workspace since merged or discarded, whose every page is "Not Found", can be left too.
  - *Exit preview* in the back office ends a used link too, whichever it was for.
- **In a workspace:** `{ document, workspace }` makes a link to the workspace's draft, its
  published pages elsewhere (story 721,
  [`workspaces.md`](workspaces.md#previews-in-a-workspace-story-721)).

A headless site previews in its app instead: with an app preview address set,
the Preview button opens the app with a preview token, and the Delivery API
answers it from drafts ([`delivery-api.md`](delivery-api.md), "Preview").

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
crombolo content new library:/Menus/Main --type menu --set alias=main
crombolo content menu add main /Home --label Home
crombolo content menu add main /Home/About
crombolo content menu add main "/Home/About/Our team" --under About
crombolo content menu add main https://example.org/shop --label Shop --target _blank
crombolo content menu add main --label More --before Shop
crombolo content menu move main About/Our team --top --after Home
crombolo content menu remove main Shop
crombolo content menu show main
crombolo content publish library:/Menus/Main
```

- **A link** is read as a content file reads one: an address with a scheme, else
  a media item's path, else a page's path. A `--label` with no link is a heading.
- **An item is named** by its labels from the top, as `menu show` prints them
  (`About/Our team`), or by its key, which `menu show -o json` gives. A name two
  items share is refused, pointing at the keys.
- **Each command edits the stored tree in place**: every item keeps its key, and
  what a command does not touch stays as it was. Moving or removing an item takes
  the items below it with it; an item cannot go under itself.
- **The draft changes**, as the back office's Save does. Templates and the
  Delivery API read published menus only, so nothing changes on the site until
  the menu is published: `--publish` on any of these commands, or `crombolo
  content publish library:/…`. A running server refreshes on the cache
  instruction the write leaves.
- They are the Library section's, and need its Update verb, with Publish for
  `--publish`; `menu show` needs Read. Each save is audited as the back office's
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
a back-office user's avatar is on their account: both are served as before. A
key nothing owns answers 404 — a visitor's form upload among them, which a
workflow still attaches — and `.cache/` and `.temp/` are never reachable by
URL.

- A protected file, and every crop of it, is checked, then streamed by this
  server with `Cache-Control: private, no-store`. It is **never redirected** to
  the store's public address, whatever the store.
- Anyone who may not read it gets **404**, so a shared or guessed link does not
  confirm that the file exists.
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
bunx crombolo components new shared/header        # components/shared/header.tsx
bunx crombolo components new commerceCart/temporaryOrder  # a checkout's page off the live site, with a shop
bunx crombolo components new --block quote        # quote.tsx beside its definition, for an element type
bunx crombolo assets list             # the stylesheets and scripts beside them
bunx crombolo assets new stylesheet print.css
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

## Route handlers

A site's own endpoints are listed in `crombolo.config.ts` (story 211):

```ts
import { Outcome, ok, route } from '@crombolo/crombolo/routes'

export default defineConfig({
  routes: [
    route('/api/records/:species', {
      GET: (_request, { params, site }) =>
        site().queries.observations.forSpecies(Number(params.species)),
      POST: async (request, { member }) => {
        const signedIn = await member()
        if (!signedIn) return Outcome.unauthorized('Sign in to add a record.')
        return Response.json(await addRecord(signedIn, await request.json()), { status: 201 })
      },
    }, { members: true }),
  ],
})
```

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
  with `/`. The boot refuses, by name:
  - a path under `/umbraco`, `/crombolo`, `/media` or the back office;
  - two routes on one path.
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
  answers, still listening, is stopped then. Ending it lets the server let go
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

The pipeline is `packages/server/src/routes.ts`.

**Behind a proxy** (story 220). Where a site splits its `api` node from its
`web` nodes (`CROMBOLO_ROLE`), the proxy divides the `/crombolo/` paths so:

| Paths | Sent to |
| --- | --- |
| `/crombolo/bundle.js`, `/crombolo/forms.js`, `/crombolo/islands.js`, `/crombolo/islands/*`, `/crombolo/forms/*` (a form posted), the Delivery API under `/crombolo/delivery/api/` | any node |
| `/crombolo/actions/*` (server actions), the site's declared routes, its pages, its public files, `/css/`, `/scripts/`, `/sitemap.xml`, `/robots.txt` | a node that serves the site: `web` or `all` |
| The back office, the Management API and the remote protocol, under the back-office path | a node that serves the back office: `api` or `all` |

So sending `/crombolo/*` to the `api` node works once `/crombolo/actions/*`
goes to a `web` node: an `api` node answers a server action, and a site route,
with 404.

## Server actions

A form, or an island, calls a function on the server directly, as a Next.js
`'use server'` function does (story 219). A form works without JavaScript. An
action is a module under `components/actions/`, loaded with the views that use it
(story 644).

```ts
// components/actions/profile.ts
import { type ActionContext, Outcome, ok } from '@crombolo/crombolo/routes'

export async function save(formData: FormData, { site, member }: ActionContext) {
  const name = String(formData.get('name') ?? '')
  if (!name) return Outcome.unprocessableContent([{ field: 'name', message: 'Say who you are.' }])
  return ok({ name })
}
```

```tsx
// components/content-types/profilePage.tsx
import { actionState } from '@crombolo/crombolo'
import * as profile from '../actions/profile.ts'

export default function ProfilePage() {
  const state = actionState(profile.save)
  return (
    <form action={profile.save}>
      <input name="name" value={state?.values?.name ?? ''} />
      {state?.ok ? <p>Saved.</p> : null}
      <button>Save</button>
    </form>
  )
}
```

- **Every export of a module under `components/actions/` is an action,** its id the
  module's path there and the export's name: `components/actions/profile.ts`'s `save`
  is `profile.save`, and `components/actions/shop/cart.ts`'s `add` is `shop/cart.add`,
  posted to at `/crombolo/actions/shop/cart.add`. A folder or module name holds letters,
  digits, `-` and `_`, never a dot. `dispose` is no action (below). Nothing lists them:
  the config has no `actions`, and there is no `#actions/*` import. A view imports one by
  its relative path, as any other component.
- **Only there.** A function from anywhere else given to `<form action>`, `formAction`,
  `actionState()` or an island fails the render, naming the folder; `crombolo components
  check` refuses a folder named `actions` deeper in the tree.
- **Loaded with the views.** Each generation of the views ([A changed view, without a
  restart](#a-changed-view-without-a-restart)) loads its own actions, so a page and the
  action it posts to always change together, on every node. An export that is not a
  function, a name with a dot, two modules answering one id (`cart.ts` and `cart.tsx`), one
  function exported as two actions, or a module that does not load, keeps the generation
  from being taken: the views before it keep serving, the log and `/health` say why, and
  `crombolo components check` names the file. On the first generation, at a start, the
  start fails, naming it. A bundle install counts an action as code, as it does a template.
- **A post runs the current code.** A visitor whose page came before a change posts to the
  action as it is now, on whichever node answers: actions should refuse input they do not
  expect. An id that is gone, after its module was moved or renamed, answers 404, as an
  action that never existed does.
- **Keep nothing between calls.** A module is imported again with each generation, and the
  one before stays loaded until the process exits, so code at its top level runs again
  with every change. Start nothing there: open what an action needs inside it. `crombolo
  components check`, the start and every generation warn, naming the file and line, of a
  timer, a listener or a connection started at a module's top level; a warning never
  refuses. A module that must start something exports `dispose()`, called when its
  generation stops serving or the node stops; an error in it is logged and changes nothing
  else. A generation that is returned to, after a change is undone, is not loaded again:
  what its `dispose()` stopped stays stopped. Running actions in workers of their own,
  which would unload them, is proposed for after 1.0
  ([`actions-in-workers.md`](proposals/actions-in-workers.md)).
- **The form.** `<form action={fn}>` renders `method="post"
  action="/crombolo/actions/{id}"` and two hidden fields: `__return`, the page's
  own path, and `__antiforgery`, the member's token while one is signed in; a page a
  workspace or a preview draws adds a third, `__place` (story 724, below). All are
  taken out before the action sees the form. `<button formAction={fn}>`
  posts the same form to another action.
- **The post** runs through route handlers' pipeline: CSRF, the rate limit, the
  time limit and the signal ([Route handlers](#route-handlers)). Inside it,
  `cookies()`, `headers()`, `site()` and navigation work as in a page, and
  `redirect()` sends the visitor on.
- **The answer.** Success is a 303 back to `__return` (a path on this site, else
  `/`); an `Outcome` is a 303 back too. The result travels in a signed cookie
  for a minute: the status, message, field errors, what was typed (files and
  fields named like a password left out), and a success's value.
- **`actionState(fn)`** reads it once, on the page returned to: `undefined` on
  an ordinary visit, `{ ok, value?, status?, message?, errors?, values? }` after
  a post. Reading it makes the page private.
- **From an island,** pass the action as a prop. It travels as
  `{"$action": "profile.save"}`, and the browser makes it a function again that
  posts the form (or an object of fields) asking for JSON, sends the member's
  token, and resolves to a `Result`; a redirect navigates. It works with React
  19's `<form action>` and `useActionState`. Type the prop as
  `ClientAction<typeof profile.save>`, from `@crombolo/crombolo/client` (or
  `@crombolo/common`), which a client module may import; it may import an action
  module for its types alone (`import type`), never its code, which the islands' build
  and `crombolo components check` refuse. An
  `<Island>` mount module calls `reviveActions(props)` from the same to get the
  same. An action taking its `context` as well is passed as
  `clientAction(profile.save)`, which types it as the browser calls it.
- **Nothing to revalidate.** The server keeps no copy of a page, and a post waits
  for the published cache to rebuild, so the page an action returns to is
  current on the node that answered; another behind the load balancer has it
  once it polls. A CDN's copies are purged by the publish webhook
  ([`operations.md`](operations.md), "Purging on publish").
- **Where:** on `all` and `web` nodes, never on an `api` node.
- **Where it was posted from** (story 724): an action's context has `preview`, true when the
  form was drawn for an editor looking at a draft, in Main's preview or a workspace's, and
  `workspace`, the name of the workspace whose page drew it, or `undefined` in Main. They are
  for the rare action that has to branch; the live site is `preview: false` with no workspace.

  ```ts
  export async function save(formData: FormData, { preview, workspace }: ActionContext) {
    return ok({ name: String(formData.get('name') ?? ''), tried: preview || workspace !== undefined })
  }
  ```
- **In a workspace** (story 722), its own copy of the modules is loaded with its views, so a
  template importing one it made or changed compiles and the generation's checks run on them.
  A post from its site or its preview runs the workspace's own action, where its pages are
  drawn (story 724). Each form a workspace or a preview draws carries a signed field,
  `__place`, and an island's action its `$place`, naming where; the post is run there, never
  chosen by a cookie, and one naming somewhere the browser was not let in is refused. Its
  `site().content` writes are the workspace's changes; members, jobs, the shop, the cart and
  the site's tables are Main's, for real. A workspace that cannot answer says so, naming
  itself, and never falls back to Main's action ([`workspaces.md`](workspaces.md), "Posts to
  its actions").
- **In a preview,** the page returned to shows what the action answered, as the live site's
  does (story 724).

### Performed only on the live site

`interceptable(does, run, options?)`, from `@crombolo/crombolo/server`, wraps one operation of
the site's own, a call to a mail or payment service or a write to another database, so that it
is performed on the live site and intercepted everywhere else (story 725). Nothing is
intercepted unless it is wrapped.

```ts
// components/lib/mail.ts: wrapped once, safe wherever it is called from
import { interceptable } from '@crombolo/crombolo/server'

export function sendMail(to: string, subject: string, html: string) {
  return interceptable('Send an email', () => transport.sendMail({ to, subject, html }), {
    shows: { to, subject },
    whenIntercepted: () => ({ messageId: 'intercepted' }),
  })
}
```

| Posted from, or rendered on | `preview` | `workspace` | A wrapped operation |
|---|---|---|---|
| The live site | `false` | none | performed |
| Main's preview of a draft, an editor's or through a [preview link](#preview) | `true` | none | intercepted |
| A workspace's site | `false` | its name | intercepted |
| A workspace's preview | `true` | its name | intercepted |

- **Performed,** it calls `run` and answers what `run` answers, always as a promise: `await` it.
- **Intercepted,** `run` is not called. `does` is listed with what `options.shows`, and the answer
  is `options.whenIntercepted({ preview, workspace, scratch })`, or `undefined` without one
  (`scratch`: [below](#a-record-of-your-own)). The types
  require `whenIntercepted` where `run` answers something, so code that reads a result always
  has one, of the same type. It is the developer's guess at what the service answers: a post
  that intercepts shows the path where everything succeeds.
- **Where it is** comes from the request being answered, or the job being run, as `site()`'s
  services do, never from an argument: one in a helper makes every action that calls the helper
  safe, with no change to them.
- **Wherever there is a request:** an action, a route handler, middleware, a page's template,
  and a content event a request set off. An action's place is its form's signed field
  (`__place`, story 724); a route's, middleware's and a page's are where the request was made: a
  workspace's site or its preview, or Main's preview, an editor previewing a draft or a browser
  that used a preview link (story 738), as middleware's `preview` says. A route a bundle declares, a staff screen's route and anything
  with no request and no job perform.
- **A page's render** is at its request's place: a template, a component it draws, an island's
  server render and a deferred part fetched for the page. A workspace's own templates render in
  its process, which is told the place and answers what it intercepted beside the page. A page
  whose render intercepted anything has the card in it, as a post's page does, and is never
  kept or shared: it is answered `private, no-store`, with no ETag. One that answers with a
  redirect carries the cookie. On the live site a render is as it was. A page that a post
  returned to, and that intercepted something itself, shows one card listing both.
- **A job takes the place of the post that queued it:** it is queued with that post's `preview`
  and `workspace` (`job.preview`, `job.workspace`, migration 154), as is a job another job queues,
  and what it wraps is intercepted as it would have been in the post. A content event's handler
  runs as such a job, in the place of the request whose change raised it. A job queued on the
  live site, by a schedule or by nothing, performs.
- **The list after a post.** The page a post returns to lists each `does` with what it
  `shows`, text as it is and anything else as JSON, under "Intercepted, not performed", in a
  card at the bottom right that closes with its own button and needs no script. Only whoever
  posted sees it: the list travels in a signed cookie, `crombolo-intercepted`, for a minute,
  is shown on the next page drawn and is gone after. It is not stored. An island's call is
  answered with `intercepted` beside its result, and the card is shown in the page; a route
  that answers with a redirect carries the cookie as an action does, and one that answers with
  a page has the card in it.
- **One info line for each,** in the `crombolo.intercepted` log: `Intercepted "Send an email"
  in the workspace "Spring sale", from the action notes.send`, naming the workspace or the
  preview, the action, route, middleware, page (`the page /home`), deferred part, job or event
  handler, and what it `does`. Never what
  it `shows`, which may be someone's address. One a workspace's own process intercepts is
  logged by the node that took the post.
- **In Main's preview,** an action that wraps an operation no longer performs it: an editor who
  tries a form in the preview does not get its email. An action that wraps nothing runs as it
  always has, in a workspace, a preview and on the live site.
- **No command.** It is a function for site code; story 728 adds the command that tries an
  action. Where it intercepts can be replaced ([below](#where-to-intercept-a-rule-of-your-own)).

#### A whole action, and its scratch store

`interceptable(action)` wraps a whole action (story 726): the export is still an action, by its
name, in a `<form action>`, `actionState` and an island. On the live site, and outside any
request, it is the action itself. Anywhere else, the table's three other rows, what it writes
through `site()` is kept in a **scratch store**, the tester's visit's own, and never in the live
tables or the workspace:

```ts
// components/actions/account.ts
import { interceptable, ok } from '@crombolo/crombolo/server'

export const register = interceptable(async (form, { site }) => {
  const member = await site().members.register({ email: String(form.get('email')) })
  return member.isOk() ? ok(member.value) : member
})
```

- **What it covers.** `site().content` (`create`, `update`, `publish`, `unpublish`, `delete`),
  `site().members` (`register`, `update`, `join`, `leave`, `delete`) and `site().jobs.enqueue`,
  whose job is listed and not queued, answering an id starting `scratch-`. Each write is listed
  under "Intercepted, not performed" as an operation it wraps is ("Change a page", "Register a
  member", "Queue a job"), with the page's name, the member's e-mail or the job's name.
- **Checked as the real write is.** Each is run through the same document operations, member
  checks and permissions as the live write, told to commit nothing (`checkOnly` in
  `operations.ts`), so it is refused, or not, in the real write's words: a type there is none
  of, a value that does not fit, a publish missing a required value, an e-mail another member
  has, a password the policy refuses. A scratch member's e-mail is taken for the rest of the
  visit, as a real one's is. A workspace waiting for approval does not refuse it: it changes
  nothing there.
- **The visit.** A signed session cookie, `crombolo-scratch`, set by the post that first keeps
  something, is the visit. The store is keyed by it and by where it was: one workspace's site
  and preview share one store, Main's preview has its own (`scratch_record`, migration 155). A
  later post of the same visit reads by key what the store holds (`content.get`,
  `members.get`, `byEmail`, `byUsername`), a page it deleted or a member it deleted answering
  `notFound`. Another visit, or another person, sees none of it.
- **Its pages.** A page the store changed is drawn at its address with the change, for that
  visit alone; one it made and published is at the address beneath its parent; one it
  unpublished or deleted answers 404. Each is answered `private, no-store`. Everything else is
  the live site's: lists (`children`), navigation, counts, search, named queries and a page's
  template reading `site().content`. A request with no `crombolo-scratch` cookie is not slowed:
  that is asked first, before anything is read (`scratchRender` in `server.ts`). A workspace's
  own process draws the page from the node it is sent.
- **Not covered.** The cart really changes, as it is the browser's own; its checkout makes a
  temporary order in the store in place of the shop's, wrapped or not
  ([commerce](commerce.md#checking-out-off-the-live-site)). The site's own tables, written through a named query, are written.
  An operation the action calls that is not `site()`'s is performed, unless it is wrapped with
  `interceptable(does, run)` too. A read that costs, or is counted, is made.
- **How long it lasts.** An hour after the visit's last request; each request moves it on, at
  most once a minute. Exit preview, in the back office or on a [preview link](#preview)'s pages,
  ends the visit's store at once and clears its cookie, and a
  workspace's merge or discard ends every visit's store in it. Rows an hour old are deleted
  every five minutes by the node that runs jobs (`sweepScratchRecords`). The visit's session,
  links, e-mails, files and a developer's own records are rows of the same table, so they end
  with it. Nothing here is audited, as
  nothing is written. `scratchRecords` and `clearScratchVisit` in `@crombolo/data` list and
  end a visit's store.
- **Seen and cleared by the tester (story 734).** Each record is the back-office person's
  whose post kept it (`person`, migration 156; none for a link's holder). The workspace's page
  lists a person's own in its *Temporary records* tab, and *Clear* destroys them; so does
  `crombolo workspace records <name>` (`--kind`, `--clear`). `scratchRecordsOf` and
  `clearScratchOf` read and clear them ([workspaces](workspaces.md#temporary-records-story-734)).
  A preview in Main has no workspace's page, so its records are seen on the card alone.

#### Following a journey

What a visit's store holds is there for the steps that follow (story 733), wrapped or not: a
tester registers, signs in, resets a password and changes their details as a member nobody else
sees.

- **Signing in.** The site's sign-in form (`SignInForm`, `POST /umbraco/members/login`), posted
  on a workspace's site or in a preview, looks for a live member first, then for one the visit's
  store made, with the password `site().members.register` was given. `member` in a page's and an
  action's context is then that member, `site().members.me()` finds them, and members-only pages
  open. Signing in a member the live site has is real, there as anywhere, and takes over from the
  store's; signing out ends either. In Main's preview they are shown in place of the preview's
  stand-in member. The store's member has no second factor to set up.
- **The session is a row of the store** (`scratch-members.ts`), found by the visit's own cookie:
  no other cookie is set, and nothing the browser holds names a member. It is read only while a
  request off the live site is answered as part of the visit (`scratch.visiting()`), in the
  workspace it began in, so it is nobody to another visit, to another workspace, to the live site
  (a form the live site drew included, whatever cookies come with it), to a bundle's route, a job
  and the Delivery API. *Clear*, Exit preview, the hour, a merge and a discard end it.
- **A reset** (`ForgotPasswordForm`, `ResetPasswordForm`): asked for a member of the store's, the
  e-mail is written by `members.resetPasswordEmail`, or in Crombolo's words, kept with the store
  and never sent. Its link opens the page on the address the visit is on. The link's token is the
  store's: it works once, sets the store's member's password, ends their session, and is expired
  to the live site and to every other visit, as a live member's link is to the store. An address
  a live member has is sent theirs for real. The site needs its reset page and e-mail set up, as
  on the live site.
- **The e-mail is seen as it would look.** The card lists "Send an email" with *See the email*,
  which opens it beside the page, From, To and Subject above it, with no script (the browser's own
  popover). It is a document of its own at `/crombolo/scratch/emails/<id>`, answered to its visit
  alone and in a sandbox twice over, the frame's and its own `Content-Security-Policy`: it has no
  origin, runs no script, sends no form and cannot move the page. Its links open in a new tab. One
  with only text is shown as text, its addresses as links. Crombolo has no e-mail that confirms an
  address: a site that sends its own keeps its token with
  [`scratch.put`](#a-record-of-your-own), and the card shows what it `shows`.
- **A write to a temporary record goes to the store, wrapped or not:** an action that is not
  wrapped updating, publishing or deleting a page or a member the store holds changes it there,
  and the card lists it. Its reads by key find the store's too. A new page or member from it is
  real, as before.
- **A real record never refers to a temporary one.** A write through `site().content` or
  `site().members` whose values, or parent, hold the key of a page or a member the store made is
  refused with 422, naming it: "Ada is a temporary record and can't be saved outside this
  preview." So is a job queued with one: `jobs.enqueue` throws the refusal, as `redirect()`
  throws, and the action answers with it. A developer's own record is recognised when its key is
  a UUID; any other key could be ordinary text. **SQL is not checked:** a named query that
  writes a temporary record's key into one of the site's own tables leaves it there after the
  visit.

#### A record of your own

`whenIntercepted` is handed the visit's store as `scratch`, so an operation of the site's own
can be read back by the next post (story 733):

```ts
export function takePayment(id: string, amount: number) {
  return interceptable('Take a payment', () => payments.take(id, amount), {
    shows: { amount },
    whenIntercepted: ({ scratch }) => scratch.put('payment', id, { id, amount, state: 'paid' }),
  })
}

export function paymentOf(id: string) {
  return interceptable('Read a payment', () => payments.read(id), {
    whenIntercepted: ({ scratch }) => scratch.get<Payment>('payment', id),
  })
}
```

- **`put(kind, key, value)`** keeps a record, in place of one of the same kind and key, and
  answers it as kept; **`get(kind, key)`** answers it or `undefined`; **`list(kind)`** answers
  `{ key, value }` for each, oldest first. A value is kept as JSON, so a `Date` comes back as
  text. A kind is any words of yours but `member`, `page` and `order`, which are Crombolo's.
- **An upload.** A `File` anywhere in a value is kept with the store, and is in its place
  `{ name, type, size, url }`: `url` shows it to this visit alone, for a page to draw, and nothing
  is added to the media library. A type that could run something is served in a sandbox.

  ```ts
  const src = await interceptable('Store a photo', () => bucket.upload(photo), {
    whenIntercepted: async ({ scratch }) => (await scratch.put('photo', photo.name, photo)).url,
  })
  ```
- **For the visit, and gone with it,** in the workspace or in Main's preview it was kept in. In a
  job, which is no visit's, it lasts until the job ends. In `intercept()` it is in the store the
  call is given and answers.
- **Listed under your kind** on the workspace's *Temporary records* tab and by `crombolo workspace
  records <name> --kind payment`, each by its key.

#### Where to intercept: a rule of your own

Where an operation or an action is intercepted is a rule, `interceptIn` (story 727), and the
default is the table above:

```ts
const interceptIn = ({ preview, workspace }) => preview || workspace !== undefined
```

A developer may give their own, so that, say, a workspace used for acceptance testing sends for
real. It is given in three places, and the nearest wins: the operation's, then its action's,
then the config's, then the default.

```ts
const uatIsReal = ({ preview, workspace }) =>
  preview || (workspace !== undefined && workspace !== 'UAT')

// one operation
interceptable('Send an email', () => transport.sendMail(mail), { interceptIn: uatIsReal })

// one action: its writes through site(), and every operation it wraps with no rule of its own
export const register = interceptable(async (form, { site }) => { … }, { interceptIn: uatIsReal })

// the whole site, in crombolo.config.ts
export default defineConfig({ interceptIn: uatIsReal })
```

- **What a rule is told** (`InterceptRulePlace`): `preview`; `workspace`, its name;
  `workspaceKey`, its key, so a rule outlasts a rename; and `workflows`, the aliases of the
  workflows covering the workspace as it stands, as *Send for approval* reads them. In Main,
  the live site and Main's preview, there is no workspace, no key and no workflows: the three
  are absent. Not who posted. The key and the workflows are read only when a rule is asked,
  once for a request.
- **It answers `true` to intercept.** One that throws, or answers anything but `true` or
  `false` (a promise included), intercepts, to be safe, as does one whose workspace cannot be
  read (a job queued from a workspace since renamed or closed, say); each is a warning in
  `crombolo.intercepted`: `interceptIn given to "Send an email" threw: …; intercepted in the
  workspace "UAT" to be safe, from the action notes.send`.
- **It is asked everywhere, the live site included.** The default answers no there, so nothing
  is intercepted on the live site unless a rule was written that intercepts it. That is also the
  easy mistake: `workspace !== 'UAT'` is true where there is no workspace, and stops the live
  site's email.
- **Intercepted on the live site,** an operation is a warning each time, in
  `crombolo.intercepted`: `Intercepted "Send an email" on the live site, from the action
  notes.send: a rule for where to intercept answered true there`, never what it `shows`. The
  visitor is answered with `whenIntercepted`, as if it had been performed, and nothing is
  listed to them: no card, no cookie, no `intercepted` beside an island's result. An action
  its rule intercepts there keeps its writes in the scratch store, as it would off it.
- **Checked before a post arrives.** At a start, at each new generation of the views and in
  `crombolo components check`, the config's rule and each wrapped action's (its own, else the
  config's) are asked what they would answer on the live site, with no workspace, key or
  workflows, and one that would intercept is a warning naming it: `The action
  account.register would be intercepted on the live site by its interceptIn.`, and
  `interceptIn in crombolo.config.ts would intercept on the live site: what it covers
  would not be performed there.` `crombolo status` says the same, and `-o json` has
  `interceptOnLive`: `{ config, actions }`. `/health` says nothing of it. A rule given to a
  single operation cannot be found without running it, so that one is caught by the warning
  when it first intercepts. A rule is asked once there, so one that changes its answer with
  the time or a setting is caught only for the answer it gave.
- **No switch for the whole site.** Only what a developer wraps is intercepted; the config's
  rule changes where, not what.
- **A workspace's own process** holds no config: it asks the node that took the request for the
  config's answer, the key and the workflows, over the channel its `site()` calls use
  (`answerInterceptionAsk`, `askedInterceptionScope`), and the node logs a rule's failure.
- **A job keeps the place, not the rule.** A job queued from an action is run at the post's
  place, and what it wraps is asked by its own rule, else the config's, else the default: an
  action's rule is not carried to it, as a function cannot be stored.

#### Trying an action

`intercept(action, form)`, from `@crombolo/crombolo/testing`, and `crombolo components intercept
<action> field=value` run an action as Main's preview would (story 728) and say what was
intercepted. How to use the first is in [`testing.md`](testing.md#testing-a-sites-own-actions).

- **Everything wrapped is intercepted.** No rule is asked, so one that lets a preview or a
  workspace perform sends nothing here.
- **Nothing written through `site()` is stored,** wrapped or not: it goes to a scratch store held
  in memory (`HeldScratch` in `@crombolo/data`), after the real write's checks. A write the
  action does not wrap is in the store and not in the list, since a preview would make it.
- **What it cannot hold is refused:** a change to the shop's cart, and to a member another site
  holds. The site's own tables and an operation that is not wrapped are real, as in a preview;
  the command refuses an action that has nothing intercepted.
- **A journey** passes the store on: `{ scratch }`, or `--scratch <file>`, JSON written back after
  each step. `{ member }`, or `--member <e-mail>`, is who is signed in: a member the store holds
  or the site's, as a member changes only their own record.
- **The site** is the folder's, on the database its settings name, opened as a `web` node: it
  migrates nothing and runs no job. With no SQLite file yet it is an empty site of its types in
  memory, and no file is made (`siteToTry`).
- **The code read,** for the lists: `action-interceptions.ts` in `@crombolo/server`.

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
  `tailwindcss` package, version 4, which the CMS ships and upgrades in its releases): at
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

It belongs to the developer. The back office does not edit it, and it travels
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
5. The site's declared routes.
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
Azure) under `files/<item key>/<version>/<name>`, and the value holds that key.
Each version keeps its own object, so history and revert work; one no version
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
| `CROMBOLO_COMPONENTS_KEEP` — generations left on disk | 3 | all, until boot |

Three things to know before changing them:

- **The cache directory must sit inside the site**, for the `jsx-runtime` reason
  above, and outside `components/`, or it would snapshot itself. Both are refused at
  boot, and `crombolo status` reports the same check so a deploy learns first.
- **It is cache, and cleared at boot**, so it must not be anything you would mind
  losing — it is rebuilt from `components/` in milliseconds. Compose keeps it on a
  tmpfs so it never reaches the bind mount, where `--watch` would see it.
- **Each generation stays in the runtime's registry until restart** — about 88 KB
  for a small tree. That is what the generation limit bounds: at the limit a node
  **freezes**, keeps serving the views it has, refuses newer ones and says so in
  its log and on `/health`. It stays `ok` deliberately: a runaway writer should not
  turn a stale template into an outage. Restarting clears it.
