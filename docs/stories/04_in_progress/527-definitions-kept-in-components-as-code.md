# 527 — Definitions kept in `components/`, as code

**Epic:** U — The Components tab · **Priority:** must · **Size:** L
**Depends on:** 520

## Story

As someone building a site, I want every definition the Components tab shows kept in
`components/`, so that one folder holds the site's types, forms and workflows and the
code that draws them.

## Context

Decided planning `520` (2026-12-06). Every definition is TypeScript that the CMS reads and
never runs, so whether a file falls under the code rules is a choice of folder, not of
what is in the file. Today `components/` is code: changed only with Code, not changed
where the code is locked, carried by "Install code", and left out of the schema export
(story `342`). `schema/` is the rest, changed with Structure. It was decided to move the
definitions into `components/` and make them code.

What this costs, accepted when it was decided: someone without Code can no longer change
a form, a workflow, or a data, media or member type, and nothing can change them where
the code is locked.

## Decided when planning (2026-12-06)

- **Forms, workflows and data, media and member types move into `components/`,** and are
  code there.
- **`schema/` keeps the site's own settings:** `schema.ts`, `languages.ts`,
  `user-groups/` and `webhooks/`.
- **Every type is `.type.ts`, a form `.form.ts`,** beside its component, which a plain
  `.ts` of the same name would hide from the compiler, as it did in `499`. A workflow
  stays plain `.ts`: nothing sits beside it.
- **One release with `520` and `521`, a hard cut-over.**

```
components/data-types/ticketKinds.type.ts
components/media-types/image.type.ts
components/member-types/subscriber.type.ts
components/forms/contact.form.ts
components/forms/contact.tsx
components/workflows/articleApproval.ts
schema/schema.ts
schema/languages.ts
schema/user-groups/editors.ts
schema/webhooks/…
```

## What to build

- **The folders,** each holding its kind at any depth, with the folder still saying the
  kind and the call agreeing with it, as in `schema/` now.
- **They are code:** changed only with Code, and not where the code is locked, in Shared
  or a workspace, as a content type is. The editors for each (the form designer, data,
  media and member types, workflows) show them without anything to change.
- **"Install code" carries them,** and a bundle or change does as it does a content type.
- **The schema export and import** carry only what `schema/` keeps.
- **A workspace's copy** holds them as it holds content types (story `505`).
- **Everything that names their folders follows:** the readers and writers in
  `@crombolo/schema`, `types new` and the other commands, the scaffolds, a save from the
  back office, the imports between definitions (a page type's data types, a workflow's
  types and groups), the editor's libraries, the bundle build, `types check`, and the
  docs.
- **The sites in `sites/`** and the templates `crombolo init` writes are in the new
  layout.

- **Without Code, a form opens in the designer, read-only** (decided 2026-12-06): its
  pages, fields, conditions and handlers as now, with nothing to change, Create and Save
  hidden, and the existing read-only line saying why. It is the read-only mode forms and
  workflows already have (`readOnlyBecause`), given a reason for Code and for locked code.
  Entries stay on their own view.
- **Changing one needs Code as well as the permission it needs now,** as `501` made a page
  type need Structure and Code: designing a form needs "Design forms" and Code.

## Acceptance criteria

- [ ] A data, media and member type, a form and a workflow are read from `components/`,
      saved from the back office, and pass `types check`.
- [ ] A form's definition and component sit side by side and both are type-checked.
- [ ] Someone without Code cannot change any of them; neither can anyone where the code is
      locked, in Shared or a workspace.
- [ ] "Install code" installs them, and the schema export no longer includes them.
- [ ] `docs/schema-as-code.md`, `docs/forms.md`, `docs/workflows.md` and
      `docs/workspaces.md` describe where they are and who may change them.
