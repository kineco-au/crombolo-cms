# 502 — A site's set-up in TypeScript

**Epic:** T — Types and templates · **Priority:** should · **Size:** L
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
  `schema/languages.ts`, `schema/user-groups/<alias>.ts`, `schema/webhooks/<alias>.ts`,
  and `domains.ts` at the root.
- **References are imports** where one definition names another.
- **Values read from the environment** are still named by key.
- **The writer of 497** writes them, from the back office and the command line.

## Decided when planning (2026-12-05)

- **A language is a named export, and is imported.** `schema/languages.ts` holds one
  `export const enGB = language({ iso: 'en-GB', name: …, fallback: enUS })` a language;
  the export's name is made from the ISO code. A group's `languages: [enGB]` and a
  domain's `culture: esES` import it, so a wrong one is an error in the editor and in
  `types check`. Removing or recoding a language rewrites the imports of it. Not chosen:
  one `languages([...])` list named by ISO code everywhere, checked only when the site
  starts.

## Found when planning

- **A user group names no types.** It names sections, permissions, languages and the
  groups that own it. A **webhook** names types, and the workflows it hears, so the
  criterion about a type that does not exist is a webhook's; a group's is a language or
  an owner group that does not exist.
- **There is no relation-types file.** Relation types are built in (`RELATION_TYPES`)
  and no site declares one, so `relation-types.ts` is out.
- **Set-up holds no 387 values.** What set-up reads from the environment is `env:NAME`
  in a webhook header, `${VAR}` in a domain's host, and `schema.toml`'s `environments`.
  They stay strings, written as they are now.
- **These files are read in many places,** not only by the schema loader: the webhook
  service reads its folder, domains are read by the server and the command line, and
  `schema.toml` by about twenty places in data, server and CLI. Each goes through one
  reader that takes either form; that is most of the work, and why the size is L.

## Plan

- **Helpers** in `@crombolo/crombolo/schema`: `site` (`schema/schema.ts`: version, urls,
  environments), `language`, `userGroup`, `webhook` and `domains`. Each typed, so a
  known section, permission or event completes in the editor; one an extension adds is
  still a string, checked when the site starts as now.
- **Reader:** `locate.ts` finds the files and `definition.ts` builds each model, the
  model underneath unchanged. A group's `owners` imports the other groups; a webhook's
  `contentTypes` imports its types and `workflows` names workflows by alias until 503
  makes them files. A type still in TOML is named by its alias.
- **One reader each** for `schema.toml`, the webhooks folder and `domains`, used by
  every place that reads the file now.
- **Writer:** 497's edit-in-place for each helper; every back-office and command-line
  writer of these files writes the form the file is in. A new file is written in the
  form the site's types are in. In a workspace a set-up file in TypeScript is read-only
  until 505, as a type is.
- **Docs:** `docs/schema-as-code.md` for schema, languages and groups,
  `docs/webhooks.md`, and the domains section of `docs/rendering.md`, each naming its
  file.

## To confirm when built

- That a TypeScript definition may name a type still in TOML by its alias; if 496 does
  not allow it, a webhook follows whatever 496 does.

## Not in this story

- Forms and workflows (503), content (504).

## Acceptance criteria

- [ ] A site with each of these as TypeScript boots to the same set-up as from TOML.
- [ ] A webhook naming a type that does not exist, and a user group naming a language or
  group that does not exist, do not compile.
- [ ] A save of each from the back office keeps the file's comments.
- [ ] A webhook's header and a domain's host still take their value from the environment.
- [ ] The docs for each say where its file is.
