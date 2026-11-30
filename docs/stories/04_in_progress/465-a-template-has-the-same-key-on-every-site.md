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

- **A template's key is derived from its alias:** `derivedKey('template', alias)` (story 161),
  wherever a row is made. The foreign keys (`document_version.template_id`,
  `content_type_template`, a type's default) keep pointing at the node, and the Management
  API keeps addressing templates by key. Nothing changes shape.
- **Existing rows are rewritten by a migration** to the derived key. Pages and types point at
  the node by its id, so they follow without being touched.
- **Old keys still resolve** where a bundle, a change's history or a stored page state
  carries one. A key that isn't a template here is looked up by what it was.

## Open (to settle when planned)

- **A template's alias renamed** (`PutTemplateById` takes a new alias). Either the key stays
  as it was made, so two sites that renamed differently drift apart again, or a rename moves
  the key with the alias, or an alias can't be changed once made, as its view's file name is
  its identity.
- **The back office's own `id` on `PostTemplate`.** It sends one. Either it is ignored, and
  what the back office does with the key it gets back has to be checked, or it is refused
  when it isn't the derived one.
- **Where old keys are remembered:** a table the migration fills (old key, alias), or
  rewriting the stored page states and change items that carry template keys.

## Acceptance criteria

- [ ] A template made any way (the back office, a type allowing it, a schema sync, the
      components API) has `derivedKey('template', alias)` as its key, the same on every site.
- [ ] Upgrading rewrites each existing template's key to the derived one; pages, types and
      their allowed and default templates still name the same template.
- [ ] A bundle or stored state naming a template by its old key still finds it.
- [ ] A renamed alias behaves as the plan decides, and is tested.
- [ ] The back office still makes, opens and saves a template.
- [ ] Tests on both dialects; `content-transfer.md`'s identity table, the migration, the release
      notes' upgrade notes.
