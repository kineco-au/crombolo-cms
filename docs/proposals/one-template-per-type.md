# One template per type

**Status:** proposed · **Date:** 2026-12-02

Give every page type exactly one template, found by its name as a block's already
is, and take away the list of templates a type allows, its default, and the choice
a page stores.

## The problem

A page type names the templates it may use (`components`), which of them a new
page starts with (`default-component`), and each page then stores the one it uses.
That is three places for a choice nobody makes:

- **No type in this repository allows two templates.** All 42 page types that have
  a template list exactly one.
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

## The proposal

### A type has one template, or none

- **By name, as a block's is.** A page type with the alias `docsPage` is rendered by
  `components/pages/docsPage.tsx`. Nothing in the type's file says so.
- **Or the one it names.** `component = "pages/appPage"` in the type's file renders it
  with that template instead. This is for types that share one (the SPA's shell), and
  for a template an extension brings (`brochures/brochure`).
- **Or none.** A type with no file by its name and no `component` has no page of its
  own: a settings type, a folder. It says so (`component = false`, or by being one of
  the kinds that never has one) so that a missing file is told apart from a mistake.

`components` and `default-component` go. A type's file is one optional line shorter
or two lines shorter, and most name nothing.

### A page stores no template

- The `template_id` a page carries is no longer read. Rendering asks the type.
- **The Management API still takes it.** The back office's client sends
  `template: { id }` on every save. It is accepted and not kept, and a page is
  answered with its type's one, so the client has something to show.
- **The picker shows one choice or is hidden.** Which, is an open decision.

### Where a page must look different

- **An editor's choice of layout is a property.** "Wide", "with a sidebar", "landing":
  a dropdown on the type that the one template reads. It is validated, shown in the
  editor, and travels with the page as any value does.
- **Another form of the same page** (print, a feed, JSON) depends on the request, and
  is a route's to answer.
- **A page that is really something else** is another type.

### Two folders that mirror each other

Decided 2026-12-02. A type's definition and its template stay two files, data under `schema/` and code
under `components/`, and are found by the same name in the same place:

```
schema/pages/docsPage.ts          components/pages/docsPage.tsx
schema/blocks/heroBlock.ts        components/blocks/heroBlock.tsx
schema/compositions/seo.ts        (none: a composition has no template)
```

- **`schema/content-types/` splits by kind.** The folder says what a type is, so
  `is-element` goes: a file under `blocks/` is an element type. A flag and a folder
  cannot disagree.
- **A type with no template sits where its kind puts it.** A settings type is edited
  as a page and lives under `pages/`; an element type no template draws, such as a
  block's settings, lives under `blocks/`; a composition under `compositions/`.
- **An alias is still unique across all three.** `pages/hero` and `blocks/hero` are
  refused together.
- **The template imports its definition** (`../../schema/pages/docsPage`), which is
  where its props get their types. This assumes "Definitions in TypeScript": with TOML
  the split of folders still stands, and the import does not.
- **Other folders are as they are:** `media-types/`, `data-types/`, `forms/` and the
  rest.

Putting both files in one folder, or in one file, was considered and is not
proposed: see the alternatives.

### What a type's file looks like

This assumes "Definitions in TypeScript", whose form it follows: imports and one
exported call with literal values, read and never run. The demo site's blog post, from
`schema/content-types/blog-post.toml`:

```ts
// schema/pages/blogPost.ts
import {
  pageType,
  textstring,
  textarea,
  richtext,
  datePicker,
  tags,
} from '@crombolo/crombolo/schema'
import { personPicker } from '../data-types/personPicker.ts'
import { imageMediaPicker } from '../data-types/imageMediaPicker.ts'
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
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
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

```tsx
// components/pages/blogPost.tsx
import type { PageProps } from '@crombolo/crombolo'
import type { blogPost } from '../../schema/pages/blogPost.ts'
import { Layout } from '../shared/layout.tsx'

export default function BlogPost(props: PageProps<typeof blogPost>) {
  const { model } = props
  return (
    <Layout {...props}>
      <article>
        <h1>{model.text('title')}</h1>
        <p>{model.text('excerpt')}</p>
        <div class="prose">{model.html('body')}</div>
      </article>
    </Layout>
  )
}
```

- **No `components`, no `defaultComponent`, no alias line.** The exported name is the
  alias, the file is named for it, and the template is the file of the same name.
- **A reference is an import:** the data types and the composition.
- **`description` stays a field** where an editor is to read it under the property; a
  comment is a note to a developer, and a save keeps it.

### One type underneath, a helper for each kind

`pageType`, `blockType` and `composition` return one common type that differs by its
`kind`, and each takes only what its kind may say. A sketch, not compiled:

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
  allowChildren?: readonly PageType[]
  component?: string | false
  siteSettings?: boolean
}

/** What only a block type may say. */
interface BlockOptions {
  component?: string | false
}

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
  elements take block types, a page's `allowChildren` page types;
  `PageProps<typeof blogPost>` takes a page type and `BlockProps<typeof heroBlock>` a
  block.
- **The helper and the folder agree,** or the check refuses the file: `pageType` under
  `schema/blocks/` is a mistake, named.
- **The same model underneath.** The reader gives one content-type record per file, its
  kind from the helper, as the TOML reader gives one today.

### In the back office, the template is a tab on its type

Decided 2026-12-02. One tree of content types, and no tree of templates.

- **A type opens with a "Template" tab** beside its others, holding the code editor
  for its one file. A block type has it too.
- **No template yet:** the tab offers to create one, written as
  `crombolo components new` writes it.
- **A shared template** is shown with a note of the other types that use it, so an
  edit is understood to change them all.
- **A type with no page** has no such tab.
- **A short second tree, "Shared components",** holds what belongs to no type:
  layouts, headers, helpers.
- **The permissions under it are unchanged.** The tab can be edited by someone who may
  install code, on a site that installs code while it runs; anyone else who may change
  structure still edits the type's properties.
- **With both in one screen** a property added can be offered to the template, and one
  removed that the template still reads can be said before saving.

## Alternatives considered

- **A default template plus additional ones.** This is what exists. It removes
  nothing.
- **Strictly by name, with no `component` setting.** The purest rule, and it makes the
  SPA site write seven files that each re-export `appPage`, and an extension's template
  need a file in the site to point at it. Files that exist to satisfy a rule.
- **The definition in the template's own file.** One file per page type, and props
  typed with nothing imported. But every added property becomes a change to a code
  file, so "change structure" becomes "install code" or the back office writes into
  hand-written templates; a type with no template, and every type of a headless site,
  still needs a file elsewhere; and the SPA's seven types would share one file.
- **One `contentType()` for every kind, the folder alone saying which.** One thing
  fewer to learn. But the compiler then cannot tell a page from a block, and what a
  kind may say, and what it may refer to, goes back to being found at boot.
- **One folder per type, definition and template together**
  (`schema/content-types/docs-page/docs-page.toml` and `docs-page.tsx`). Easier to
  browse. But `schema/` is data and a template is code, and that line is load-bearing:
  a change or a bundle that carries a `.tsx` needs "Install code on this site", and one
  that carries schema does not (stories 481 and 483, `changeFileProblem`,
  `codeFilesOf`). Every rule that reads "under `schema/`, so data" would have to learn
  otherwise. It could follow later as a move of files alone; it is not needed for this.
- **Templates in the content tree, beside the pages.** A template belongs to a type,
  and a tree of pages has many pages of one type. There is no one page for it to sit
  beside.

## Pros and cons

**For**

- Pages and blocks follow one rule, and it is the one that needs no explaining.
- A type's file loses two settings and their validation; a page loses a stored pointer
  to a code file, which a bundle, a change and a transfer each have to carry and check
  today.
- A new page type is one type file and one template file with a matching name, which
  is what `crombolo components new` already makes for a block.
- Nothing to pick wrongly in the back office.

**Against**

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

## Recommendation

Do it, with the optional `component` setting, the two mirrored folders, and the
template as a tab on its type; keep definition and template as two files.
The evidence that the list is unused is every site in the repository, and blocks have
shown the rule works. The one real cost is to a site that uses several templates per
type, and the check below finds those before anything is changed.

## Relation to "Definitions in TypeScript"

That proposal keeps `components` and `defaultComponent` and has a page pick one
(`definitions-in-typescript.md`, "Type, view and page stay"). The two disagree on that
point and nowhere else. If both are accepted, this one decides it: a type in
TypeScript would carry at most `component`. It also names a helper per kind
where that proposal has one `contentType`, and moves its files to the mirrored folders.

## Open decisions

- **Saving a type and its template together:** one Save that checks the template
  first, so a template that does not compile never leaves half a pair saved, or two
  saves, one per tab.
- **The template picker on a page:** hidden, or shown read-only with the one template
  so an editor can see what renders the page.
- **The settings tree's folders:** a type's `folder = "Pages/Blog"` stays a line in its
  file, or becomes a real folder mirrored on both sides (`schema/pages/blog/`,
  `components/pages/blog/`).
- **Changing a type's kind** (a page type made an element type) becomes a move of its
  file: allowed from the back office, or only by moving it.
- **The name of the third folder:** `compositions/`, or one for everything that is
  neither a page nor a block.
- **How a type says it has no page:** an explicit `component = false`, or inferred
  (an element type, a type with no file by its name). Inferring is quieter and turns a
  misspelt file name into a page that silently renders nothing.
- **Imported types with several templates:** keep the default and report the others,
  or refuse the import until the person chooses.
- **`template_id`:** dropped in the same release, or left unread for one release so a
  site can go back.

## Not yet checked

- Extensions: how an extension's type names an extension's own template today, and
  whether by-name lookup should search the extension's components first.
- Headless sites (`harbourstone-next`): whether the Delivery API exposes a page's
  template, and to whom that matters.
- Workspaces and changes: whether a change records a page's template as part of what
  it compares.
- The back office: how the plugin hooks the type editor, and how the template editor
  of story 455 is mounted. That decides the size of the Template tab.
- Whether the restricted TypeScript of "Definitions in TypeScript" can be imported by a
  template and give it types, or was designed only to be parsed.
- Whether the helpers' types carry a composition's properties through, so that
  `model.value('metaTitle')` from `seoFields` is typed on a page that takes it. The
  sketch above was not compiled.

## Outline of the work

1. **A check, shipped first:** `crombolo schema check` reports every type that allows
   more than one template and every page whose stored template is not its type's
   default. A site with none can take the rest without looking.
2. **Lookup by name:** rendering resolves a page's template from its type: `component`
   if named, else `components/pages/<alias>.tsx`. `components` and `default-component`
   still read, as a list of one, with a deprecation note.
3. **The type's file:** `component` added; `components` and `default-component`
   refused when they say more than one thing, then removed. `crombolo generate` and
   the back office's type editor write the new form.
4. **The page:** `template_id` no longer read; the Management API accepts and ignores
   it; the picker changed as decided.
5. **The folders:** `schema/content-types/` split into `pages/`, `blocks/` and
   `compositions/`, files named by alias. Every path that names a schema file moves
   with it: bundles' `carries`, a change's keys, the rules of stories 481 and 483, and
   changes and workspaces open at the time. Done with the move to TypeScript if that is
   accepted, so every file is rewritten once.
6. **The back office:** the Template tab on a type, the tree of templates reduced to
   shared components, the save as decided.
7. **Transfers:** a bundle, a change and a site file stop carrying a page's template;
   older files that carry one are read and the value dropped. This is a bundle format
   change.
8. **Imports:** the rule for a type arriving with several templates.
9. **Migration:** drop a page's `template_id`, and whatever holds a type's list of
   templates and its default, in the release decided above.
10. **Docs and scaffolds:** `schema-as-code.md`, `writing-components.md`,
   `rendering.md`, `crombolo components new`, the sites in this repository.
