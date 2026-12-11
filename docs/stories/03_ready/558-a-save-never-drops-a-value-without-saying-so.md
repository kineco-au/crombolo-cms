# 558 — A save never drops a value without saying so

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** —

## Story

As an editor or a client saving a page in a workspace, I want a value I send either kept or
refused, so that a save answered "Document saved" never quietly loses what I picked.

## Context

Found on 0.97.1 (Postgres), by a client driving the Management API:

1. A person's own workspace ("Changes by …") is opened by a save, and left open.
2. Hours later, a document type `proofEntriesPage` is made with a property `enquiry` (a Form
   Picker) in a named workspace, which is merged into Shared.
3. A page of that type is made and published in Shared.
4. `PUT /umbraco/management/api/v1/document/{id}` with `crombolo-workspace: mine` and
   `values: [{ alias: 'enquiry', value: '<form key>' }]` answers 200, with
   `umb-notifications` "Document saved".
5. The page read back in that workspace has `values: []`. Publishing it there and merging the
   workspace carries the page, without the value, into Shared and on to every site the
   change goes to.

The same save into a person's workspace opened after step 2 keeps the value
(`values: [{ editorAlias: 'Crombolo.FormPicker', alias: 'enquiry', … }]`), and merging that
workspace carries it.

So a workspace opened before a type gained a property drops a value for that property on
save. It still reads the page and the type as they are now, and the save answers success.

Seen again on 0.97.1: a form made in a named workspace and merged into Shared, then picked
(`Crombolo.FormPicker`) on a page in a named workspace opened seconds later. The save answered
"Document saved" and the page read back with `values: []`. The same save a few minutes later,
in a new workspace, kept the pick. So a value naming something only just merged can be dropped
the same way, and the fix should cover it: kept, or refused naming why.

## Acceptance criteria

- [ ] A save in a workspace naming a property the page's type has (in Shared, or in that
      workspace) keeps the value, whenever the workspace was opened.
- [ ] A save naming a property the page's type does not have is refused (400) with a problem
      naming the property, never answered "Document saved" with the value dropped. This holds
      in Shared too.
- [ ] A test opens a workspace, adds a property to a type in Shared, then saves a value for it
      in the workspace, on both dialects.

## To settle in planning

- Whether a workspace's view of a type that only Shared holds follows Shared (as its view of
  pages does), or is fixed when the workspace opens. If fixed, the save is refused, naming the
  property, and says how to bring the workspace up to date.

## Found in planning

- The drop: `#appendValues` (`packages/data/src/repositories/documents.ts`, ~4139) skips a
  value whose alias isn't among the type's properties (`if (!propertyType) continue`), in
  Shared as in a workspace. `operations.save` checks no alias against the type; only PATCH
  refuses one (422, `document.ts` ~614, by the workspace-aware `propertyAliases`).
- A workspace's types: built lazily from the files snapshotted when it opened
  (`workspace-schema.ts` `snapshot`/`build`, at its first schema write or change applied), then
  read through `#readTypeNodeId` (its own copy, else Shared's) and kept until
  `updateFromShared`. Nothing refreshes them when Shared's types change.
- The second case (opened seconds after a merge): the snapshot reads Shared's files from this
  node's disk, which may not have taken the merge yet.
- `propertyTypeKeys` (used by `propertyRefusal`) always reads Shared's type; `propertyAliases`
  is workspace-aware.

## Decided in planning

- **A workspace follows Shared's types.** A type the workspace has not changed itself is read
  as Shared has it now; one it changed keeps its own version (a save naming a property only
  Shared's version has is then refused, saying to update the workspace from Shared). How:
  copies the workspace hasn't changed are refreshed, or read through to Shared, when Shared's
  types change, decided while building.
- The snapshot is taken from the current schema in the database, not this node's disk.
- **Refused, never dropped:** save, save-and-publish and create check every alias against the
  type the request sees (workspace-aware) and answer 400 naming the property, in Shared and in
  workspaces; `#appendValues` throws rather than skips, as a backstop.
- `propertyTypeKeys` reads the type the request sees, as `propertyAliases` does.
