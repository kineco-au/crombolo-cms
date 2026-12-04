# 502 — A site's set-up in TypeScript

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
**Depends on:** 496, 497

## Story

As someone building a site, I want its languages, groups, webhooks and other set-up
written in the same form as its types, so that there is one format to read and one error
list.

## Context

Story 496 moves the types. The rest of `schema/` and `domains` are still TOML, and a
user group or a webhook refers to types and languages by string.

## What to build

- **The same restricted form,** read and never run, for `schema/schema.ts`,
  `languages.ts`, `relation-types.ts`, `user-groups/*.ts`, `webhooks/*.ts`, and
  `domains.ts` at the root.
- **References are imports** where one definition names another.
- **Values that differ per environment** are still named by key (387).
- **The writer of 497** writes them, from the back office and the command line.

## Not in this story

- Forms and workflows (503), content (504).

## Acceptance criteria

- [ ] A site with each of these as TypeScript boots to the same set-up as from TOML.
- [ ] A user group naming a type that does not exist does not compile.
- [ ] A save of each from the back office keeps the file's comments.
- [ ] An environment's value still comes from its key.
- [ ] The docs for each say where its file is.
