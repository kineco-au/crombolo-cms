# 465 — A template has the same key on every site

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 161

## Story

As someone moving pages between sites, I want a template to have the same key wherever it
exists, as a content type, a property and a dictionary item already do, so that a page names
its template the same way on every site and nothing has to translate it on the way.

## Context

A template is its view, `components/<alias>.tsx`. Its row (`template`, with a `node` of
object type Template) is derived from the view, and its key is random on each site:
- the Management API's `PostTemplate` takes the back office's `id`, or makes one;
- a type allowing a template it hasn't got (`adapters/content.ts`) uses `randomUUID`;
- a schema sync making the row for a type's template (`schema/src/sync.ts`) uses
  `randomUUID`;
- `component-templates-api.ts` uses `randomUUID`.

So every way a page leaves its site translates its template's key to the alias and back:
- the site export (`transfer/src/export.ts`);
- the import (`transfer/src/import.ts`);
- the workspace bundle (`change-transfer.ts`, `exportSiteSnapshot`).

A change bundle doesn't, which is `464`'s sign-in page arriving with no template. Every new
way of moving pages has to remember this, or carries the same bug.

Everything else that a site's content names, and that travels with it, is already the same
on every site:

| Thing | Its key on another site |
| --- | --- |
| A page, media item, Library item, blueprint | the node's `unique_id`, carried |
| A content, media or element type; a data type; a property; a block | from its file, else derived from its alias (`derivedKey`, story 161) |
| A dictionary item | derived from its name (`dictionaryKey`) |
| An approval workflow | its alias is its identity (`syncWorkflows`); approvers are user-group aliases |
| A member group (in a page's rule) | carried by name (`460`) |
| A user group | matched by alias, and by key then name for people (`people-apply.ts`): the environment's own, deliberately |

Templates are the one exception, so this story covers templates only. User and member
groups are each site's own people. Their keys are matched on purpose and stay as they are.

## Decisions (2026-11-30)

- **A template's key is derived from its alias** wherever a row is made:
  `templateKeyFor(alias)`, a version 5 uuid of `template` and the alias under the schema
  namespace (story 161). It is not `derivedKey`, which lowercases, because two aliases may
  differ only by case. The foreign keys (`document_version.template_id`,
  `content_type_template`, a type's default) keep pointing at the node, and the
  Management API keeps addressing templates by key. Nothing changes shape.
- **Existing rows are rewritten by a migration** to the derived key. Pages and types point at
  the node by its id, so they follow without being touched.
- **A rename moves the key with the alias** (the user's call). The key it had is kept as
  another name for it, so a rename carried to another site lands on the same key there.
- **Old keys are kept in a table,** `template_key` (old key → template node), filled by the
  migration, by a rename, and by a make that asked for another key.
- **The back office's `id` on `PostTemplate` is ignored, but remembered.** The template takes
  its derived key, the answer names it (`Umb-Generated-Resource`, which the vendored client
  reads the template back by), and the id the back office sent is kept, so it still finds
  the template.

## Acceptance criteria

- [x] A template made any way (the back office, a type allowing it, a schema sync, the
      components API) has `templateKeyFor(alias)` as its key, the same on every site.
- [x] Upgrading rewrites each existing template's key to the derived one; pages, types and
      their allowed and default templates still name the same template.
- [x] A bundle or stored state naming a template by its old key still finds it.
- [x] A renamed template takes its new alias's key; its pages and its old key follow.
- [x] The back office still makes, opens and saves a template.
- [x] Tests on both dialects; `content-transfer.md`'s identity table, the migration, the release
      notes' upgrade notes.

## Implementation

### Changed from the plan

- **The keys move at start, not in the migration.** A migration is planned as the
  statements it would run, without reading rows (`planUpgrade`). Which key a template
  takes needs its alias, so the move can't be planned; the migration only makes the table.

- **The key:** `templateKeyFor` (`packages/core/src/keys.ts`).
- **The repository** (`ComponentRepository`, `packages/data/src/repositories/templates.ts`):
  - `save` makes a new template under its derived key. A key it was asked for that differs
    is kept in `template_key`.
  - A save naming an existing template, by any of its keys, renames it. A changed alias
    moves its node's key to the new alias's derived key, keeping the old one. A key that
    becomes its own again is no longer kept as an old one.
  - `byKey` and `delete` take any of a template's keys; `delete` removes its kept keys too.
  - `templateNodeId(db, key)` resolves a key, its own or kept, to the template's node. A
    page's save (`DocumentRepository` create and update) and a type's allowed templates
    (`ContentTypeRepository`) use it, so a page or type saved naming an old key gets the
    template it names.
- **Who makes rows:**
  - `PostTemplate` answers with the key saved; `TemplatePort.save` now returns the template.
  - A type allowing a template it hasn't got (`adapters/content.ts`), a schema sync
    (`schema/src/sync.ts`) and the components API (`component-templates-api.ts`) all ask
    for the derived key.
- **Migration 113** `DeriveTemplateKeys` (`schema/template-keys.ts`, `0.87.0`, expand) makes
  `template_key`. Each test rewind drops it.
- **The keys move at start** (`deriveTemplateKeys`, after the built-ins in `database.ts`):
  - Each template whose key isn't its alias's moves to it, the old key kept.
  - A derived key some other node already holds is left alone.
  - A template already on its key is left as it is, so every start after the first
    changes nothing.
- **Version 0.87.0,** as the migration ships in it.
- **Tests,** both dialects (`tests/template-keys.test.ts`):
  - the back office's make, answered with the derived key, and found by the id it sent;
  - a schema sync's template and a type allowing one;
  - a rename, followed by the page using it, by a save naming the old key, and by a rename
    back;
  - a delete, after which none of its keys find it;
  - a template on a random key moved at start, and moved nothing the second time.
  - `tests/keys-per-workspace.test.ts` lists the new query by key.
- **Docs:** `schema-as-code.md` (the derived keys' table, and a paragraph on templates),
  `content-transfer.md` (identity), the release notes.
