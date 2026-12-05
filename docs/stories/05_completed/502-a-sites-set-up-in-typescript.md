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

## Built (2026-12-05)

- **Reading.** `setup-definitions.ts` reads each set-up file through the 496 parser
  (`parseDefinitionModule`, several exports a file) and a `SetupShaper` built on the
  definitions' `TableShaper`, into the tables the TOML readers already take, so both
  forms give one model. `load.ts` reads `schema.ts`, `languages.ts` and
  `user-groups/*.ts`; `webhook-files.ts` and `domains.ts` in the server read theirs. Both
  forms of one file is refused, naming the two.
- **Helpers.** `siteSettings`, `language`, `userGroup`, `webhook` and `siteDomains` in
  `@crombolo/crombolo/schema`, with `admin`, `editor`, `writer`, `translator` and
  `sensitiveData` to name as owners.
- **Writing.** `setup-write.ts` (`setupText`, `writeSetup`) patches a file in place
  through the 497 writer's patcher, or prints a new one, and reads it back before
  writing. The back office's languages, URL option, version bump, user groups, webhooks
  and domains, and `crombolo languages`, `site urls`, `users groups`, `webhooks` and
  `domains`, all write through it; a new file follows the form the types are in.
- **Following.** A type moved or renamed is followed into the webhooks that import it
  (`followingSetup`, called from `definitionEdits`).
- **Workspaces.** A language change in a workspace is refused while Shared's languages
  are in TypeScript (until 505), with a 409 the screen shows.
- **Fixed on the way.** The back office's URL option save and version bump dropped
  `[environments]` from `schema.toml`; they keep it now.
- **Tests.** `tests/setup-definitions.test.ts` (TOML and TypeScript give the same model
  for each kind, refusals with lines, the compiler failing a missing import, `setupText`,
  following a type, the workspace refusal) and `tests/setup-saves.test.ts` (each back
  office save keeps the file's comments).

## Not as planned

- Permissions, sections and events stay plain strings in the helpers' types, checked
  when the site starts as in TOML.
- Taking a language out leaves the imports of it, which then fail as TOML's did.
- A webhook in TypeScript cannot name a type still kept in TOML: that save is refused,
  naming it (the "to confirm" item).
- A group's `owners` is typed loosely (`any`), so that a group may own itself without a
  circular type.
- A group naming a language the site has not got is refused by `types check` itself,
  before the compiler runs.

## Not in this story

- Forms and workflows (503), content (504).

## Acceptance criteria

- [x] A site with each of these as TypeScript boots to the same set-up as from TOML.
- [x] A webhook naming a type that does not exist, and a user group naming a language or
  group that does not exist, do not compile.
- [x] A save of each from the back office keeps the file's comments.
- [x] A webhook's header and a domain's host still take their value from the environment.
- [x] The docs for each say where its file is.
