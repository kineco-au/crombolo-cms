# 499 — A template is typed from its type's file

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
**Depends on:** 496, 498

## Story

As someone writing a template, I want its props typed from the type's own file, so that
reading a property the type does not have fails the check and not the page.

## Context

Templates are typed through `schema/content-types.d.ts`, which `crombolo generate` writes
and nobody is made to re-run. A template can read a property its type lost, and nothing
says so until the page renders.

## What to build

- **A template imports its type** (`import type { blogPost } from
  './blogPost.ts'`) and takes `PageProps<typeof blogPost>`. Blocks take
  `BlockProps<typeof heroBlock>`; Library elements the same way.
- **The import is type-only,** erased when the template is compiled, so the type's file is
  still never run.
- **A partial asks for properties, not a type,** and accepts any type that has them.
- **`types check` type-checks the templates.**
- **`generate` stops writing `content-types.d.ts`.** `generate --delivery` stays, for apps
  outside the site.

## Not in this story

- Showing these errors in the back office's editor (501).

## Acceptance criteria

- [ ] `model.value('tags')` in a template has the property's type with no cast.
- [ ] A template reading a property its type does not have fails `types check`, naming the
      file and the line.
- [ ] A property that comes from a composition is typed on the page that takes it.
- [ ] A template compiles and renders with its type's file never imported at run time.
- [ ] `generate` writes no `content-types.d.ts`, and `generate --delivery` still writes
      its types.
- [ ] `docs/rendering.md`, "Typed pages", describes this.

## Decided when planning (2026-12-04)

- **`content-types.d.ts` stays for TOML types, until 509.** `generate` writes it for the
  types still in TOML and leaves a TypeScript type out of it; that type's template
  imports the type's own file. With no TOML type left it writes nothing and removes a
  file it wrote before. No site in the repository changes in this story, and 509 takes
  the generator away with TOML. The criterion "`generate` writes no `content-types.d.ts`"
  holds for a site with no TOML types.
- **A data type's value is inferred from its editor, with an override.** The built-in
  data types are declared with theirs. For `dataType({ editor, ... })` the compiler
  works it out from the editor named, by the table `generate` uses today (pickers that
  can name media as promises, a single-pick picker as one or null, a block list as the
  union of the block types it allows). An editor the table does not know is `unknown`
  unless the definition says `dataType<Value>({...})`.
- **`PageProps`, `BlockProps` and `PublishedContent` take either** a definition
  (`typeof blogPost`) or a plain interface of properties, in the one name. A template of
  a TOML type compiles untouched; a partial asks for `PageProps<{ title: string }>` and
  takes any type that has one.
- **The compiler ships with the CLI.** `typescript` becomes a dependency of
  `@crombolo/cli`, so `types check` always type-checks. My default, not asked: the site's
  own `typescript` is used where it has one, so the check agrees with its editor, and the
  shipped one otherwise; `components check` uses the same step and loses its "types were
  not checked" note.

Found when planning:

- A definition carries its properties' definitions today, not their values:
  `PropertiesOf` gives each property's settings, and every built-in data type is a bare
  `DataType`. The value of a property is its data type's value, possibly undefined
  unless `mandatory: true`, as the generated interfaces have it.
- `components check` already runs `tsc --noEmit -p <site>` (`checkTypes`,
  `packages/server/src/components.ts`) and adds a hint to a message about an unawaited
  promise; `types check` and `types check --static` share it and exit 20 on an error.
- A type-only import is erased by the transpiler, and the component import check
  already lets one reach outside `components/`. A value import of a definition from a
  template would run the file: the components check refuses it.
- `types new` and `components new` write a template that imports its type and takes
  `PageProps<typeof alias>` when the type is a TypeScript one; a renamed type's template
  keeps the name it imports (498).
- A block's component takes `BlockProps<typeof heroBlock>`; its settings type is the
  second argument, as today.
- A test holds the editor-to-value table in step with `generate`'s, for as long as both
  exist.
