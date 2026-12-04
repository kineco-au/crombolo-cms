# Types and templates: one template per type, definitions in TypeScript

**Status:** accepted 2026-12-04, as stories `496`–`509` (Epic T) · **Date:** 2026-12-04

Give every page type exactly one template, found by its name as a block's already
is, and write a type's definition as a TypeScript file in a restricted form, read
and never run, that its template imports for its types.

This replaces two earlier proposals, "Definitions in TypeScript" (2026-11-21) and
"One template per type" (2026-12-02), which had come to depend on each other and
disagreed on whether a page picks its template. What was decided in each is marked
with its date.

The work is in the stories from here on; where a story and this document differ, the
story is right. The back office's screens were approved on 2026-12-04 and are described
in `500` and `501`.

Decided 2026-12-04: it is built in one pass, on a branch of its own that is merged
when all of it is done, and the release that carries it is a hard cut-over. No
release reads both formats, and there is no stage on TOML.

## The problem

Type, template and page are three things, in Umbraco and here. Agents now do most
of the development, and the question was whether a simpler design would suit them.
Two things cost an agent, or a person, and neither is the count of three.

### A choice of template that nobody makes

A page type names the templates it may use (`components`), which of them a new
page starts with (`default-component`), and each page then stores the one it uses.
That is three places for one choice:

- **No type in this repository allows two templates.** All 42 page types that have
  a template list exactly one (counted 2026-12-02).
- **The variation that does exist runs the other way.** Eight types share a
  template with another type: the seven page types of `sites/harbourstone-spa` all
  use `pages/appPage`, and `landingPage` in `sites/crombolo-demo` uses
  `pages/homePage`. Many types to one template, never one type to many.
- **Blocks already work without any of it.** A block is rendered by
  `components/blocks/<element alias>.tsx`. A block type has no `components` setting,
  an editor never picks a block's template, and where one must look different the
  parent template says so: `<Blocks components={{ quote: PullQuote }} />`
  (`docs/writing-components.md`, "Blocks").

So pages carry a list, a default, a stored pointer and a picker in the back office
that blocks do without, and what they buy is unused.

### A link between type and template that nothing checks

- **A template can read a property its type no longer has.** Templates are typed
  only through `schema/content-types.d.ts`, which `crombolo generate` writes and
  nobody is made to re-run (`docs/rendering.md`, "Typed pages"). Nothing says so
  until the page renders.
- **References are strings.** A property's data type, a composition, a workflow's
  approver group: a wrong one is found at validation, not while editing.
- **Comments are lost on a save.** No TOML writer keeps them, which is why the
  format carries `notes` (`docs/schema-as-code.md`, "Format: TOML").

Much of what a redesign would want already exists: types, forms and workflows are
files, the back office writes them, and templates are TSX. So this is a change of
rule and of format, not of architecture.

## The proposal

### A type has one template, or none

- **By name, as a block's is.** A page type with the alias `docsPage` is rendered by
  `components/pages/docsPage.tsx`. Nothing in the type's file says so.
- **Or none.** A type with no template file has no page of its own: a settings type,
  a folder. Decided 2026-12-04: nothing in its definition says so. The cost, accepted,
  is that a misnamed template file looks the same as a type meant to have no page.
- **Never another type's.** Decided 2026-12-04: a type cannot name a template, so no
  template draws two types. Types that look alike each have a short template that
  renders one shared component. The seven page types of `sites/harbourstone-spa`
  each get a file that renders the app's shell, and `landingPage` in the demo site
  one that renders what `homePage` does.

`components` and `defaultComponent` go, and nothing replaces them.

### A page stores no template

- The `template_id` a page carries is no longer read. Rendering asks the type.
- **The Management API still takes it.** The back office's client sends
  `template: { id }` on every save. It is accepted and not kept, and a page is
  answered with its type's one, so the client has something to show.
- **The picker goes.** A page's Info names its type's template and offers nothing to
  choose.

### Where a page must look different

- **An editor's choice of layout is a property.** "Wide", "with a sidebar", "landing":
  a dropdown on the type that the one template reads. It is validated, shown in the
  editor, and travels with the page as any value does.
- **Another form of the same page** (print, a feed, JSON) depends on the request, and
  is a route's to answer.
- **A page that is really something else** is another type.
- **Shared markup is a component** that takes the properties it uses, so two types
  with similar pages retype nothing.

### A type and its template in one folder

Decided 2026-12-04, replacing the two mirrored folders decided two days earlier. A
type's definition and its template sit side by side under `components/`, with the
same name:

> Changed 2026-12-04, building 499: the definition is `blogPost.type.ts`. TypeScript
> leaves `blogPost.tsx` out of a project that also holds `blogPost.ts`, so a template
> beside a definition of the same file name was never type-checked. The paths below are
> as first decided.

```
components/pages/blog/blogPost.ts      the definition
components/pages/blog/blogPost.tsx     its template
components/blocks/heroBlock.ts
components/blocks/heroBlock.tsx
components/compositions/seoFields.ts   (a composition has no template)
components/shared/layout.tsx           what belongs to no type
components/shared/dates.ts             a helper
```

- **`schema/content-types/` goes,** and its files move in beside the templates, by
  kind. The folder says what a type is, so `is-element` goes: a file under `blocks/`
  is an element type. A flag and a folder cannot disagree.
- **Templates do not move:** `components/pages/` and `components/blocks/` are where
  they are today.
- **A file is named for its alias,** `blogPost.ts` and not `blog-post.ts`, so the
  definition, the template and the exported name are one word.
- **In the three kind folders a `.ts` file is a definition** and a `.tsx` file a
  template. A `.ts` there that is not a definition is refused, so helpers live in
  `shared/`.
- **A type with no template sits where its kind puts it.** A settings type is edited
  as a page and lives under `pages/`; an element type no template draws, such as a
  block's settings, lives under `blocks/`; a composition under `compositions/`.
- **An alias is still unique across all three.** `pages/hero` and `blocks/hero` are
  refused together.
- **The template imports its definition** (`./docsPage.ts`), which is where its props
  get their types.
- **Sub-folders are real:** `components/pages/blog/`. A folder made in the back
  office's tree is one folder on disk, a move there moves both files together, and a
  type's `folder` setting goes.
- **Everything under `components/` is code** (decided 2026-12-04), a type's definition
  included, because one rule is easier to explain than two:
  - in the back office a type is edited by those who may edit code (the Code grant), as
    a template is today; Structure alone no longer changes a page or block type;
  - a change or a bundle that carries a type needs "Install code on this site", as one
    carrying a template does;
  - where the code is locked (`CROMBOLO_CODE=locked`), types are locked with it.
  A definition is still read and never run, so the Design tab can save it and a check
  can read a stranger's without running it. Changes still reach a locked site: the
  lock is on editing there, and a site with its content locked (388) already takes its
  types only by a change.
- **`components/shared/`** holds what belongs to no type: layouts, headers, helpers,
  and the markup several types' templates render.
- **`schema/` keeps what has no template:** data types, media and member types,
  languages, groups, forms and workflows.

### A type is a TypeScript file in a restricted form

One type per file; the exported name is the alias. The demo site's blog post, from
`schema/content-types/blog-post.toml`:

```ts
// components/pages/blogPost.ts
import {
  pageType,
  textstring,
  textarea,
  richtext,
  datePicker,
  tags,
} from '@crombolo/crombolo/schema'
import { personPicker } from '../../schema/data-types/personPicker.ts'
import { imageMediaPicker } from '../../schema/data-types/imageMediaPicker.ts'
import { seoFields } from '../compositions/seoFields.ts'

export const blogPost = pageType({
  name: 'Blog Post',
  description: 'A post with an author, a date and tags',
  icon: 'icon-edit',
  variesByCulture: true,
  compositions: [seoFields],
  tabs: [
    {
      name: 'Content',
      properties: {
        // Shown as the page heading
        title: {
          type: textstring,
          name: 'Title',
          mandatory: true,
          variesByCulture: true,
          siteSearch: 'high',
        },
        excerpt: {
          type: textarea,
          name: 'Excerpt',
          description: 'Shown on the blog list',
          mandatory: true,
          variesByCulture: true,
          siteSearch: 'normal',
        },
        body: { type: richtext, name: 'Body', variesByCulture: true },
      },
    },
    {
      name: 'Details',
      properties: {
        publishDate: { type: datePicker, name: 'Date', mandatory: true },
        author: { type: personPicker, name: 'Author' },
        image: { type: imageMediaPicker, name: 'Image' },
        tags: { type: tags, name: 'Tags' },
      },
    },
  ],
})
```

- **The form:** imports, and one exported call to `pageType`, `blockType`,
  `composition`, `mediaType`, `memberType` or `dataType` whose argument is literals,
  arrays, object literals and imported names of other definitions. No functions,
  computed values, spreads or conditionals. The vocabulary is today's, in camelCase.
- **No `components`, no `defaultComponent`, no alias line.** The exported name is the
  alias, the file is named for it, and the template is the file of the same name.
- **Read, never run:** the CMS reads the file's syntax and never imports it. A type
  arriving in a bundle, a change or a workspace stays data, and reading one cannot
  run a stranger's code. The helpers exist for the compiler and completion only.
- **Outside the form is refused,** naming the file, the line and what is allowed, by
  `types check --static` and by boot. Every type that loads can therefore be shown
  and edited as a list.
- **A reference is an import:** data type, composition, allowed child, block element.
  A missing one is a compile error and a rename is a refactor.
- **`description` stays a field** where an editor is to read it under the property; a
  comment is a note to a developer, and a save keeps it.
- **The same model underneath:** the reader gives the `SchemaSet` the TOML reader
  does, one content-type record per file with its kind from the helper, so sync,
  validation, hashing, versions, `since`, keys and what a change costs are
  unchanged. Comments and layout do not change the hash.

### One type underneath, a helper for each kind

Decided 2026-12-02. `pageType`, `blockType` and `composition` return one common type
that differs by its `kind`, and each takes only what its kind may say. A sketch, not
compiled:

```ts
// @crombolo/crombolo/schema

/** What every kind has. */
interface TypeBase<Tabs> {
  name: string
  description?: string
  icon?: string
  compositions?: readonly Composition[]
  tabs: Tabs
}

/** What only a page type may say. */
interface PageOptions {
  variesByCulture?: boolean
  allowAtRoot?: boolean
  /** A getter, always (496): `get allowChildren() { return [contentPage] }`. */
  allowChildren?: any
  siteSettings?: boolean
}

/** What only a block type may say: nothing yet. */
type BlockOptions = Record<never, never>

export type ContentType<Kind extends 'page' | 'block' | 'composition', Tabs> =
  TypeBase<Tabs> & { readonly kind: Kind }

export type PageType<Tabs = unknown> = ContentType<'page', Tabs> & PageOptions
export type BlockType<Tabs = unknown> = ContentType<'block', Tabs> & BlockOptions
export type Composition<Tabs = unknown> = ContentType<'composition', Tabs>

export declare function pageType<const Tabs>(def: TypeBase<Tabs> & PageOptions): PageType<Tabs>
export declare function blockType<const Tabs>(def: TypeBase<Tabs> & BlockOptions): BlockType<Tabs>
export declare function composition<const Tabs>(def: TypeBase<Tabs>): Composition<Tabs>
```

- **What is the same is said once:** tabs, properties, compositions, name and icon.
  Whatever works on a content type takes `ContentType` and does not ask which kind.
- **Each helper refuses what does not apply.** `allowAtRoot` on a block does not
  compile.
- **A reference is checked by kind.** `compositions` takes compositions, a block list's
  elements take block types. A page's `allowChildren` is a getter, always (decided
  2026-12-04, story 496): a type that allows itself does not compile as a plain list.
  The compiler holds each name to existing, and the check to being a page type.
- **The helper and the folder agree,** or the check refuses the file: `pageType` under
  `components/blocks/` is a mistake, named.

### A template is typed from its type

```tsx
// components/pages/blogPost.tsx
import type { PageProps } from '@crombolo/crombolo'
import type { blogPost } from './blogPost.ts'
import { Layout } from '../shared/layout.tsx'
import { Byline } from '../shared/byline.tsx'

export default async function BlogPost(props: PageProps<typeof blogPost>) {
  const { model, culture } = props
  const tags = model.value('tags') ?? []     // string[] | undefined, no cast
  return (
    <Layout {...props}>
      <article>
        <Byline page={model} culture={culture} />
        <h1>{model.text('title')}</h1>       {/* 'titel' would not compile */}
        <p>{model.text('excerpt')}</p>
        <div class="prose">{model.html('body')}</div>
      </article>
    </Layout>
  )
}
```

- **`PageProps<typeof blogPost>` takes a page type** and `BlockProps<typeof heroBlock>`
  a block type. Library elements are typed the same way.
- **A partial asks for properties, not a type:**
  `PublishedContent<{ publishDate: string; author?: PublishedElement[] }>` accepts any
  type that has them.
- **`types check` type-checks the templates.** `generate` stops writing
  `content-types.d.ts`; `generate --delivery` stays for apps outside the site.
- The import is type-only and erased when the template is compiled.

### A save edits the file in place

One writer for the type editors, the CLI (`types new`, `property add`, `update`,
renames) and a hosted site's schema landing in its checkout. An edit touches its own
node, so comments and hand-made order survive. A new file is written canonically. A
rename renames the export, the definition's file, the template's file and every
import, and records itself so stored values follow; a hand edit that renames says so
the same way, or the check sees a removal and an addition.

### In the back office, the template is a tab on its type

Decided 2026-12-02, and its screens 2026-12-04. One tree of content types, and no
tree of templates.

- **The tree lists types under their three kinds:** page types, block types and
  compositions. Under each a person makes folders and moves types between them, as
  today. A folder holds one kind.
- **A type opens with Design, Structure, Settings, Template and Source.** A block
  type has Template too; a composition does not.
- **Template is a code editor and nothing else.** It fills the tab, as an editor's
  window does, with no heading, path or help text around it. A property the template
  reads that its type does not have is marked in the code, with the reason on hover.
- **A panel of the type's properties,** on the right and closed until asked for,
  lists each with its kind, its compositions' included. Choosing one writes it into
  the code at the cursor.
- **One bar under the editor** holds Preview and Save. One Save takes the type and
  its template together, and a template with an error is not saved.
- **A type with no template** says "No template created" on that tab,
  with a short line under it and one button, "New template", to create it, written as `crombolo components new` writes it.
- **Source is the definition file's text,** in the same full-size editor as Template,
  beside Design, which is today's editor. Both edit the same file; a save from Source is checked and refused with the line
  when it is outside the form. Read-only where code is locked (`391`, `388`); the
  workspace's copy in a workspace (`376`). Data, media and member types, forms and
  workflows get the same.
- **A page's Info says which type's template draws it,** with a link to it for those
  who may edit code, and nothing to choose.
- **A short second tree, "Shared components",** holds what belongs to no type:
  layouts, headers, helpers.
- **Every tab of a type is edited by those who may edit code.** Someone with Structure
  alone still sees the types and opens them read-only, as everyone does where the code
  is locked.

### Everything else a site holds, in the same form

- **Set-up:** `schema/schema.ts`, `languages.ts`, `relation-types.ts`,
  `user-groups/*.ts`, `webhooks/*.ts`, and `domains.ts` at the root. Values that
  differ per environment are named by key (`387`).
- **Forms and workflows are code** (decided 2026-11-21: both change with a deploy or
  a change, not on the serving site): `schema/forms/*.ts`, `schema/workflows/*.ts`.
  Logic is named, never written, in the file: a validator or a submit step is a
  function elsewhere. A handler is typed by its form (`FormEntry<typeof contact>`),
  and a workflow imports the types it covers and the groups that approve.
- **Content files:** pages, Library items, media sidecars and the dictionary, typed
  by their content type.

  ```ts
  // content/pages/home.ts
  import { page } from '@crombolo/crombolo/content'
  import { homePage } from '../../components/pages/homePage.ts'

  export default page(homePage, {
    name: { 'en-US': 'Home', 'es-ES': 'Inicio' },
    values: { 'en-US': { title: 'Crombolo' } },
  })
  ```

### No TOML left

Decided 2026-12-04: a hard cut-over. The release that carries this reads TypeScript
only; a site is converted by one command before it upgrades, and a site, bundle or
change still holding TOML is refused, naming the files and the last release that
converts them. The readers, writers and every mention go. `bunfig.toml`, Bun's own
file, is the one exception.

## Alternatives considered

On templates:

- **A default template plus additional ones.** This is what exists. It removes
  nothing.
- **An optional `component` setting, naming another type's template.** Proposed
  first, for the SPA's seven types and for an extension's template, and dropped
  2026-12-04. It needs a warning wherever a shared template is edited and a template
  typed by several types at once; a short file per type costs less than both.
- **Templates in the content tree, beside the pages.** A template belongs to a type,
  and a tree of pages has many pages of one type. There is no one page for it to sit
  beside.

On where the definition lives:

- **The definition in the template's own file,** so that no definition file is left
  at all. One file per page type, and props typed with nothing imported. But every
  added property becomes a change to a code file, so "change structure" becomes
  "install code" or the back office writes into hand-written templates; a type with
  no template, and every type of a headless site, still needs a file elsewhere; and
  the SPA's seven types would share one file.
- **Two mirrored folders,** definitions under `schema/pages/` and templates under
  `components/pages/`. Decided 2026-12-02 and replaced 2026-12-04. It kept one plain
  rule, "under `schema/`, so data", but every folder, move and rename in the back
  office's tree had to be made twice and kept in step.
- **A folder per type** (`components/pages/docsPage/docsPage.ts` and `docsPage.tsx`).
  A level of folders that holds two files.
- **One `contentType()` for every kind, the folder alone saying which.** One thing
  fewer to learn. But the compiler then cannot tell a page from a block, and what a
  kind may say, and what it may refer to, goes back to being found at boot.

On the format:

- **A data file (JSON or YAML) with generated types.** Round-trips trivially, but
  keeps the generation step and loses or mangles comments.
- **Declaration files (`.d.ts`), a type as an interface of literal types.** The
  language itself forbids code, and a template writes `PageProps<BlogPost>`. But typos
  stop being caught (no excess-property check on an interface), completion is worse,
  `skipLibCheck` hides errors inside `.d.ts`, type-level programming still needs
  refusing, and content files would need the value form anyway, giving two styles.
- **Keep TOML and close the gap** (the cheap alternative): run `generate` on every
  schema change in development and make `types check` type-check the templates. One
  story. It gives the checked templates and nothing else on the list of pros.
- **Forms as content, workflows as code.** Considered because editors often make
  forms on the live site. Not chosen: both as code.

## Pros and cons

### One template per type

**For**

- Pages and blocks follow one rule, and it is the one that needs no explaining.
- A type's file loses two settings and their validation; a page loses a stored pointer
  to a code file, which a bundle, a change and a transfer each have to carry and check
  today.
- A new page type is one type file and one template file with a matching name, which
  is what `crombolo components new` already makes for a block.
- Nothing to pick wrongly in the back office, and one tree where there were two.
- No template is shared, so each is typed by exactly one type.

**Against**

- **Changing a type takes the right to change code.** Someone who could add a property
  with Structure alone no longer can, a site with its code locked can no longer edit
  its types, and a change that only alters types needs "Install code".
- **It closes a door Umbraco leaves open.** A site that wants an editor to choose
  between two templates for one type must model it as a property or a second type.
- **Imported types can have several.** `content-type-udt.ts` reads a type's
  `AllowedTemplates` and `DefaultTemplate`. A type arriving with more than one needs a
  rule: keep the default and report the rest is the obvious one, and it loses
  something the source site had.
- **A migration that can change what a page looks like.** A page whose stored template
  is not its type's default renders differently afterwards. None in this repository
  does; a site outside it might.
- **The Management API tells a small lie:** it takes a template and does not keep it.
- **Types that look alike each need a file:** seven short ones in the SPA site.

### Definitions in TypeScript

**For**

- Templates are checked against types with no step in between.
- References are imports: checked by the compiler, renamed by a refactor.
- Comments survive a back-office save.
- One language and one error list for an agent.
- Seed content is checked before it is imported.

**Against**

- A large migration for a change of format: about 460 TOML files, some 200 test
  files and 76 source files that name TOML (counted 2026-11-21), bundles, change
  bundles, the schema store and the public package.
- Reading gets harder: Bun parses TOML natively; TypeScript needs a syntax parser at
  run time and a subset checker maintained from then on.
- "TypeScript you may not program in" needs explaining; TOML cannot be misused.
- Noisier to edit by hand for a non-developer, content files most of all.
- A line-by-line merge can leave a file that does not parse.
- Breaking for everything outside the repository: sites convert, old bundles and
  changes stop applying, and the Umbraco converter in Crombolo Cloud moves in step.

## Recommendation

Decided 2026-12-04: build all of it in one pass, so each file and each carrier is
changed once. The work happens on a branch of its own and is merged when complete.

Two smaller routes were considered and not taken: one template per type on TOML
first, and the cheap alternative above. Either would ship something sooner, and
both would be rewritten by the move to TypeScript.

If the scope has to shrink, content files are the part to leave out: most of the
file count, least of the gain.

## Open decisions

On templates:

- **Imported types with several templates:** keep the default and report the others,
  or refuse the import until the person chooses.
- **`template_id`:** dropped in the same release, or left unread for one release so a
  site can go back.

On the folders:

- **Changing a type's kind** (a page type made an element type) becomes a move of its
  file: allowed from the back office, or only by moving it.
- **The name of the third folder:** `compositions/`, or one for everything that is
  neither a page nor a block.

On the format:

- **Whether content files are in scope.**
- **What reads the syntax:** the TypeScript compiler's parser as a run-time
  dependency, or a lighter parser shown to cover the form. Bun exposes no syntax tree.
- **`notes`:** retired now that comments survive, or kept because the editor shows it.
- **Tabs holding their properties,** or a flatter form with the tab named on each.
- **Source: editable or read-only at first,** and under which permission.
- **How large exports are checked** without the compiler importing thousands of pages,
  and whether long HTML is a template literal or a file beside the page.
## Not yet checked

- Extensions: how an extension's type names an extension's own template today. With
  no type naming a template, an extension ships its template under its type's name,
  and by-name lookup has to search the extension's components.
- Headless sites (`harbourstone-next`): whether the Delivery API exposes a page's
  template, and to whom that matters.
- Workspaces and changes: whether a change records a page's template as part of what
  it compares.
- The back office: how the plugin hooks the type editor, and how the template editor
  of story 455 is mounted. That decides the size of the Template tab.
- Whether the helpers' types carry a composition's properties through, so that
  `model.value('metaTitle')` from `seoFields` is typed on a page that takes it. The
  sketch above was not compiled.

## Outline of the work

One pass, in dependency order. Sizes are estimates.

| | Piece | Size | Needs | Story |
|---|---|---|---|---|
| A | The format and its reader, for page and block types, compositions, media and member types and data types, beside their templates under `components/`, with a helper per kind | L | — | 496 |
| B | The in-place writer, used by the editors and the CLI | L | A | 497 |
| C | One template per type: lookup by name, `components` and `defaultComponent` gone, a page's stored template no longer read, the Management API taking and ignoring it | M | A | 498 |
| D | Templates typed from the definition; `types check` checks them | M | A, C | 499 |
| E | The back office: the tree by kind with folders, the Template tab and its properties panel, Source, the page's Info | L | A, B, C | 500, 501 |
| F | Languages, version, URL settings, user groups, webhooks, relation types, domains | M | A, B | 502 |
| G | Forms and workflows, with typed entries | L | A, B | 503 |
| H | Content files: pages, Library, media sidecars, dictionary | L | A | 504 |
| I | Carriers: workspaces and their merge, changes, change bundles, bundles, the schema store, a hosted site's checkout; a page's template no longer carried | M | A, B, C, F, G, H | 505 |
| J | Imports: a type arriving with several templates keeps its default and reports the rest | S | C | 506 |
| K | Converting a site with one command, and this repository's sites, templates and fixtures | L | A, C, D, F, G, H, I | 507 |
| L | The public package's writers, for tools outside the CMS | M | A, D, F, G, H | 508 |
| M | TOML removed, with a check that keeps it out; the migration that drops a page's stored template | M | all | 509 |
| N | Docs and scaffolds: `schema-as-code.md`, `writing-components.md`, `rendering.md`, `crombolo components new` | M | all | each story |

Notes for whoever cuts the stories:

- **A:** `schema/content-types/` splits into `pages/`, `blocks/` and `compositions/`,
  files named by alias. Every path that names a schema file moves with it: bundles'
  `carries`, a change's keys, the rules of stories 481 and 483, and changes and
  workspaces open at the time.
- **I:** carriers class a file by folder and kind, not extension, since a type's file
  is schema and a template is code and their permissions differ (Apply changes,
  Install code). A merge whose result does not read is a conflict, never a broken
  Shared. Story `392` names `.toml` paths and should be read against G and I. Older bundles
  and changes are refused, not converted.
- **K:** `crombolo upgrade definitions`, with `--dry-run`. It is the one place that
  still reads TOML, and it also reports every type that allows more than one template
  and every page whose stored template is not its type's default, before it changes
  anything. The schema hash is equal
  before and after, so the next boot syncs nothing. Comments are carried where they
  can be placed. Each template is typed from its type, and each that then fails the
  check is reported; a template that drew several types becomes one shared component
  and a short template per type.
- **L:** the Umbraco converter left this repository in `279` and writes through
  `@crombolo/crombolo/transfer` (`278`). The same exports would write TypeScript, and
  a scaffolded template would be typed. The converter's own change is made where it
  lives; a fixture of converter-shaped output kept here would stop the writers
  breaking it unnoticed. The subpath has a compatibility promise, so what changes
  for a caller is listed in the release notes.
- **M:** a site, bundle or change still holding TOML is refused, naming the files and
  the last release that converts them.
