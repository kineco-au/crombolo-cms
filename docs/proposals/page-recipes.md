# Recipes: start a page from a working example

**Status:** proposed · **Date:** 2026-12-23

Offer a short list of recipes, "Left menu", "Article list", "Contact page", on the back office's Home
and from the command line. Choosing one writes a page's type, its component and the parts it uses into
the site, and makes a page to look at. The files are the site's from then on. Builds on what
`crombolo types new` and `crombolo components new` write, and on the site templates of
`crombolo init`.

## The problem

There is a start for a whole site and a start for one file, and nothing between.

- **`crombolo init` starts a site,** from a template with types, components, styles and content. It runs
  once, in an empty directory. A site a month old cannot take the landing page from another template.
- **`crombolo types new` starts a type,** with a component that draws its heading. The layout, the menu
  beside it, the list of what is below it and something to look at are all still to write.
- **The back office's snippets** ("Breadcrumb", "Navigation", "List Child Pages…", in
  `component-snippets.ts`) are single components with no type, no style and no page.
- **Home's way to start a page** offers the types the site has. On a new site that is a content page
  and a search page.

So the first page of each common kind is built from nothing, by someone who has not yet learned how the
parts fit: that a menu is `nav.children()`, that a list needs paging, that the parent has to allow the
new type before a page of it can be made.

## The proposal

**A recipe is a small set of files and a page.**

- It has a type or two, their components, any shared parts, and a sample page with placeholder words.
- Adding one copies the files into the site. There is no link back: nothing updates them later, and
  removing the recipe from the CMS changes no site. It is what `init` does, for one page.
- What it writes reads as if written by hand: the same formatting and shapes as the scaffolds, with no
  comments saying where it came from.

**The first set.**

| Recipe | What it writes |
|---|---|
| **Left menu** | A section page in two columns, its menu the pages below the section's first page, the open one marked |
| **Three columns** | The same menu, the content, and a side column an editor fills |
| **Landing page** | A page built of blocks: a hero, rows of features, a quote, a call to action |
| **Article list** | Two types, a list with paging by date, and the article |
| **Questions and answers** | A page of question blocks that open and close with no script |
| **Contact page** | A page with a form: its type, its markup and an action that stores what is sent (stories `740`–`746`) |
| **People** | A directory page and a person, with a photo, a role and an address |

**Layouts are shared, not one a recipe.**

- "Two columns" is an arrangement and "article" is a kind of page. A type for each arrangement would
  leave a site with several types that hold the same fields, and an editor to choose between them.
- So the arrangements are components, `components/layouts/left-menu.tsx` and
  `components/layouts/three-columns.tsx`, which a page's component wraps its content in. Each recipe
  that needs one uses that file, and writes it only where it is not there.
- A page type the site already has can use one too. `crombolo recipes add left-menu --layout-only`
  writes the layout and prints the lines that use it. It does not rewrite a component someone wrote.

**Adding one to a site that exists.**

- **Names.** The recipe's name for its type can be changed, `--name "Guide"`, and its alias and file
  names follow. A file or a type that is already there is refused by name, before anything is written.
- **The shell.** A recipe draws inside the site's own shell, `components/shared/layout.tsx`, as the site
  templates have it. Where that file is not there or exports no `Layout`, it is asked for
  (`--shell shared/base.tsx`), or a plain one is written.
- **The parent.** A page can only be made below a type that allows its type. Where a page is asked for
  under one that does not, the change to that type's `allowChildren` is shown with the rest and made
  with it.
- **Nothing half done.** The files, the types and the page are checked together first (they compile,
  the schema applies, the page's place is free). One that fails writes nothing.

**From the command line.**

```
crombolo recipes list
crombolo recipes show left-menu                          # the files, the types, the page
crombolo recipes add left-menu --name Guide --page /guides
crombolo recipes add article-list --dry-run
crombolo recipes add contact-page --workspace Contact    # to try, and discard
```

Each with `--profile` where the site's code can be changed from away, and `-o json`. `add` answers with
what it wrote and the page's address, so a coding agent can start from one and change it.

**In the back office.**

- **On Home,** *Start from a recipe*, for someone who has Types and forms, Code and Pages. It is a row of
  small drawings of each arrangement, with its name.
- **In Components,** under *New*, the same list.
- Choosing one asks for its name and where its page goes, lists what will be made, and opens the page
  when it is done, with a link to its component.
- **Where code cannot be changed,** as on a production site whose code is deployed, it is not offered.
  In a workspace all of it is the workspace's until it is merged.
- **An editor** without Code sees none of it. Starting a page from an example someone made is a
  blueprint, which the Library has.

## How it would work

- **Where recipes are kept.** `recipes/<id>/` in `@crombolo/server`, which the command line and the back
  office both reach (the site templates are in the CLI's own package, which the server does not). Each is
  a `recipe.json` (name, one line, what it needs, its names to replace), `components/` and `content/`.
- **Kept working** as the site templates are: a test adds every recipe to the starter site and to an
  empty one, type-checks it, renders its page and runs the accessibility rules on it. A recipe is
  example code, so it is held to `docs/writing-components.md`.
- **One writer.** The files go through what already writes a type, a component and a page, for the
  commands and for the back office, so a workspace, a schema store, the audit log and undo work as for
  those.
- **Styling.** The classes are Tailwind's, which the server compiles from the site's components with no
  build step ([`rendering.md`](../rendering.md#styling-with-tailwind)). They use its own scale and not
  the starter's theme names (`text-ink`, `page-title`), which another site has not got.

## Alternatives considered

- **More site templates,** for `init` alone. No help to a site that exists, which is most of them.
  Declined, though each new site template could be made of recipes.
- **Documentation and walkthroughs** showing the same code to copy. They exist for some of it, and stay.
  They teach; they do not save the hour.
- **Layouts an editor picks on each page,** as a property. It suits a site where editors arrange pages,
  and a block grid does that today. It is a different feature, and a recipe could be built on it.
- **Recipes that stay linked** and can be updated. The files are the site's to change, and an update
  would be a merge with whatever was done to them. Declined.
- **Recipes as extensions.** An extension runs beside the site and is kept apart from its code. These
  are meant to become the site's code. Declined for the built-in ones; see open decision 5.
- **Leaving it to coding agents,** which can write any of these. They do it better from an example that
  is known to work, and `recipes show` and `add` give them one.

## Pros and cons

**For.**
- The first page of each kind takes a minute, and is one that follows the docs.
- It shows how the parts fit, in the person's own site, in files they can change.
- It is mostly joining: scaffolds, page operations, workspaces and Tailwind are there.
- A site template, a walkthrough and the demo can use the same recipes, so there is less example code
  to keep.

**Against.**
- Each recipe is code to keep working and good-looking, in every release.
- What looks right in the starter may not in a site with its own style. They have to be plain.
- Fitting an unknown site's shell is the part most likely to disappoint, and is why the shell can be
  named.
- Changing a parent's `allowChildren` edits a file the person did not ask about, so it must be shown.

## Recommendation

Do it after 0.109.0, as the contact page needs its forms, in three cuts:

1. **The command and three recipes:** *Left menu*, *Article list* and *Contact page*. Between them they
   try a shared layout, two types with paging, and a form with an action.
2. **The back office:** Home and *New* in Components, on a design board approved first.
3. **The other recipes,** then recipes from elsewhere, if decision 5 says so.

## Decided

- **They are called recipes** (maintainer, 2026-12-23), in the back office, the command and the docs. "Page kit",
  "example", "pattern" and "page design" were offered and not chosen.

## Open decisions

1. **Layouts apart from types.** Recommended: as above, shared components any type may use. The
   alternative is a type for each arrangement, simpler to explain and quicker to sprawl.
2. **A site without Tailwind.** `styles: { tailwind: false }` turns it off. Recommended: refuse there,
   saying why, in the first cut. The alternative is a second set of plain stylesheets, which doubles
   what is kept.
3. **A site with its own shell and names.** Recommended: use `shared/layout.tsx`, take `--shell` for
   another, and never merge into a file. The alternative is a recipe that brings its own shell always.
4. **Who may add one in the back office.** Recommended: whoever has Types and forms, Code and Pages,
   with no new permission.
5. **Recipes from elsewhere,** an agency's own or an extension's:
   `crombolo recipes add ./our-recipes/hero`. Recommended: built-in ones only at first, with the directory's shape settled so that others can
   follow. Code copied from elsewhere runs in the site, so it would need showing before it is written.
6. **The sample page.** Recommended: made as a draft, so nothing with placeholder words is public.
   `--publish` publishes it.
7. **Several languages.** Whether a recipe's type varies by language on a site with more than one.
   Recommended: yes, as the site's other page types do, with placeholder words in the default language.

## Outline of the work

- **The recipe's shape:** `recipe.json`, names replaced in files and types, what it needs; read by the
  CLI and the server.
- **The writer:** checked together, then files, types, the parent's `allowChildren` and the page, in a
  workspace or in Main; refusals by name; `--dry-run`.
- **The command:** `crombolo recipes list|show|add`, local and by `--profile`, in the reference, tested,
  and offered to agents over MCP.
- **The recipes:** each with its test on the starter and on an empty site, type-checked, rendered and
  held to the accessibility rules, at phone and desktop widths.
- **The back office:** the design board; Home's row and *New* in Components; what will be made; the page
  opened after. A browser test of one from choosing it to its page.
- **Docs:** `adding-a-page.md` opens with it, `writing-components.md`, `features.md`, the CLI reference,
  the release notes, and a walkthrough on the demo site.
