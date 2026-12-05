# 503 — Forms and workflows in TypeScript, with typed entries

**Epic:** T — Types and templates · **Priority:** should · **Size:** XL
**Depends on:** 496, 497, 511

## Story

As someone building a site, I want forms and workflows written as TypeScript files, so
that a handler knows the fields of its form and a workflow names real types and groups.

## Context

Decided 2026-11-21: forms and workflows are both code. They change with a deploy or a
change, not on the serving site.

## What to build

- **`schema/forms/*.ts` and `schema/workflows/*.ts`,** in the restricted form.
- **Logic is named, never written, in the file.** A validator or a submit step is a
  function elsewhere, named in the file.
- **A handler is typed by its form:** `FormEntry<typeof contact>`.
- **A workflow imports** the types it covers and the groups that approve.
- **The form editor and the workflow designer** save through the writer of 497, and each
  gets Source as types have (501).

## Decided when planning (2026-12-05)

- **A form's own workflows are its handlers** (511, before this story), so they are not
  confused with the approval workflows. The TypeScript key is `handlers`.
- **A site may write a handler, typed by its form, and the story builds it.** Kept
  together rather than split into a story of its own, so 503 is XL. Today only the
  built-in handlers and a bundle's run on a submission, and a bundle's serves every form,
  given `Record<string, string[]>`.
- **Its code is in `handlers/` at the site root,** found by folder as `routes/` is, with
  no entry in the config. A form imports a handler only from there; an import from
  anywhere else is refused with its line. It is code: changed with the Code grant and
  carried as a site file. Not chosen: modules listed in the config as jobs are, or files
  beside the form under `schema/`.
- **A form may name one validator,** `formValidator<typeof contact>(…)`, run after the
  fields' own checks and before anything is stored. It answers messages by field alias,
  shown against those fields, or one for the whole form. A paged form runs it on the last
  page's submit. Not chosen: a validator per field, or none.
- **Values are typed by field.** Short and long answers, e-mail, date, dropdown and
  single choice are `string`; number is `number`; checkbox and data consent are
  `boolean`; multiple choice is `string[]`; an upload is its files; a presentational
  field is left out. A field that is mandatory and has no condition, on itself or on its
  group or page, is always there; any other may be `undefined`. A choice's label is in
  `entry.labels`. A bundle's field type reads as the kind it declares it stores. Not
  chosen: every field a `string[]` as stored.

## Found when planning

- **There are two kinds of file:** a form (`schema/forms/**`, in folders, story 289),
  which holds its pages, groups, fields, conditions and handlers; and an approval
  workflow (`schema/workflows/**`), which covers types and names the groups that approve.
- **Both parsers already read tables** (`parse-forms.ts`, `workflows.ts`), so the 502
  approach carries over: the TypeScript is shaped into the same tables, and the model
  underneath does not change.
- **A form's handler settings are a free table.** The built-ins' keys are kebab-case
  (`reply-to`, `include-sensitive`), and a bundle's are whatever it declares. The
  built-ins' are written camelCase in TypeScript (`replyTo`) and mapped, because their
  keys are known; a bundle's are written as it declares them.
- **The writer matches list items by alias, name, host or node** (497, 502). Pages and
  groups have none, so they are matched by the fields they hold, then their caption;
  handlers by key, then name; stages by alias.
- **What may run on a submission is decided now by type alone:** `runWorkflow` switches
  on the built-ins, then the bundles' map. A site handler is a third source, named in
  the model by its file and export.
- **The form designer and the workflow designer write through `saveForm` and the
  approvals API,** which write TOML whole; both get Source as types did in 501, which
  left them for this story.

## Plan

- **Helpers** in `@crombolo/crombolo/schema`:
  - `form({…})`, with a `const` type parameter so that its fields' aliases and types stay
    literal for `typeof contact`. Pages, groups and fields as in TOML, camelCase; a
    field's `type` is a built-in or, as a string, a bundle's.
  - `workflow({…})` for an approval workflow: `appliesTo.contentTypes` imports its types,
    a stage's `approvers` imports its groups (or the built-in ones). Branch roots stay
    keys; `next` and `sendBack` name stages; canvas positions stay in the file.
  - A handler is `{ type: 'sendEmail', name, on, settings }` for a built-in or a
    bundle's, or `{ run: tellCrm, name, on }` for a site's. `saveAsContent`'s
    `contentType` imports the type.
  - Conditions name fields by alias, as strings, checked when the form loads.
  - `{#key}` dictionary words stay strings.
- **Helpers** in `@crombolo/crombolo/server`: `formHandler<F>(fn)`, `formValidator<F>(fn)`
  and `FormEntry<F>`, which maps the form's fields to their typed values as decided.
  A handler gets what a bundle's gets (`fetch`, `sendEmail`, `log`, `signal`,
  `attempt`) and answers as a bundle's does.
- **Reader:** `setup-definitions.ts` gains the `form` and `workflow` kinds, building the
  tables `parseForm` and `parseWorkflow` read once split into `formFromTable` and
  `workflowFromTable`. `load.ts` reads `.ts` in both folders, at any depth, and refuses
  one alias written in both forms. A site handler or validator is recorded in the model
  as `{ file, export }`; an import from outside `handlers/` is refused with its line. A
  TOML form cannot name a site handler.
- **Site code:** the server loads `handlers/*.ts` as it starts, on every node (forms
  submit on `web` nodes, and handlers run on the queue). A form naming an export the
  module has not got is refused at boot and by `types check`, and does not compile.
  `runWorkflow` runs a site handler with the bundles' capabilities and retries; the
  submission runs the validator after the fields' own checks. `handlers/` joins the site
  files a change carries (`SITE_FILES`).
- **Writer:** the form designer and the workflow designer save through 497's writer
  when the file is TypeScript, keeping its comments; a new form or workflow follows the
  form the site's types are in. Each gets Source, as types have it. The designer lists
  the site's handlers to add, and shows one as a row it can move, switch between submit
  and approve, or take out, but not edit. `crombolo forms new` and
  `crombolo workflows new` write the form the site's types are in. A type moved or
  renamed is followed into the forms and workflows that import it, as webhooks are
  (502). In a workspace these files in TypeScript are read-only until 505.
- **Docs:** `docs/forms.md` (the file, handlers and validators in `handlers/`, typed
  entries) and `docs/workflows.md` (the file).

### Slices

1. **Approval workflows** in TypeScript: helper, reader, writer, the designer's save and
   Source, the command line, following a type.
2. **Forms** in TypeScript, built-in and bundle handlers only: helper, reader, writer,
   the designer's save and Source, the command line.
3. **Site handlers and the validator:** `handlers/`, the server helpers and `FormEntry`,
   loading and checking, running, the designer's picker.
4. **Docs, release note, and the full suites.**

## To confirm when built

- That `FormEntry<typeof contact>` stays readable in the editor's hover for a form of a
  few dozen fields; if not, it is named per form with an interface the helper builds.
- That a built-in handler's settings in camelCase read clearly beside a bundle's, which
  are written as the bundle declares them.

## Not in this story

- Form submissions and workflow requests, which are data and stay where they are.
- Carrying these files in workspaces, changes and bundles (505).

## Acceptance criteria

- [ ] A form and a workflow as TypeScript behave as their TOML did.
- [ ] A handler reading a field its form does not have does not compile.
- [ ] A workflow naming a group or a type that does not exist does not compile.
- [ ] A save from the form editor and from the workflow designer keeps comments.
- [ ] A file that writes logic inline is refused, with its line.
- [ ] A form naming a handler from outside `handlers/`, or one its module does not export,
  is refused with its line.
- [ ] A site handler runs on submit and on approve with the retries a bundle's has, and a
  form's validator refuses a submission with its messages against the fields it names.
- [ ] Forms and approval workflows each get Source, as types have it.
- [ ] `docs/forms.md` and `docs/workflows.md` describe the files.
