# 922 — A value follows a field that is moved or made again

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 909

## Story

As someone writing in a workspace, I want what I typed in a field to follow it when the field is moved or made again, or to be asked about, so that nothing I wrote is lost without a word.

## Context

Left open by story 909, which asks about a value whose field Main no longer has. A field of the same name hides that:

1. Main moves a field from a type to a composition of it, or back. It is another field of the same name, so a value typed in a workspace for the first is passed over.
2. Main removes a field, and the workspace adds one of that name. It starts empty there, and the value typed before is passed over.
3. *Changes* shows a media item's fields by their aliases, where a page's are shown by name.

## Acceptance criteria

- [x] Tests show each first. Where one proves not to be a fault, the test is kept and the story says so.
- [x] Main moves a field from a type to a composition it has, or back, keeping its name: a value a workspace has for it, typed before or after, is not lost without a word. What Main does with its own values is found first, and the workspace's do the same at the publish. Where they cannot follow, they are asked about as story 909 asks.
- [x] Main removes a field and the workspace adds one of that name: the value typed before is carried, where the data type is the same, or asked about by name, and never passed over. The story says which was chosen, and why.
- [x] The same for pages, Library items, media and one language alone; for Main's item changed there and one made there; and for workspaces published together.
- [x] *Changes* shows a media item's fields by name, as a page's.
- [x] No migration and no new command; `crombolo workspace diff` and `publish` say the same. No value is deleted. Tests on SQLite and Postgres, docs and release notes.

## Implementation

**What Main does with its own values.** A field moved between a type and its composition is a new property of the same name: what pages had in it
stays on the removed one, the new one is empty, and moving it back brings the values back. A field removed and added again on the
same type is the property it was, so its values return with it.

**What was wrong.** Values were matched by name alone.

- After a move, a workspace's value was passed over once a definition had been saved there. With none saved, or one saved before, it was
  put in the new field without a word, and so was Main's own value on a page the workspace had changed elsewhere.
- A field made again in the workspace was a new one there, so it was empty, and its publish emptied Main's revived field too.
- A field Main added and filled, which a workspace's own types did not have yet, was emptied by the workspace's publish.
- Of workspaces published together, the later was not asked about a field one before it removed or moved.
- *Changes* looked for a media type among the page types, so it found no names.

**What it does now.**

- **Moved:** the workspace's value stays with the removed field, as Main's do, and is asked about as `value-on-removed-property`. Where the workspace moved
  the field itself, nothing is asked. A value typed in the field where it is now is published there.
- **Made again: carried, where the new field is stored as the old one was.** The copy's property stands for Main's removed one (`#madeAgain`, `content-types.ts`), so
  the value is in the field at once, seen before the publish. It is what Main does at the publish whatever the workspace shows, so
  starting empty was the unsafe one: it would clear a value nobody had seen. It goes by how the value is stored, not by the
  data type, as Main does.
- **Made again, stored another way:** asked about, and kept as it was stored. Where the new field has a value, the old one is an earlier version of it.
- `#mergedProperties` (`documents.ts`) reads each value by its property: one for each name, and beside them those whose name is another's
  now, in fields with an id of their own (`extra||||12`), which a publish writes back to the property they came from.
- Workspaces published together are asked again, each after those before it.

**Not faults,** with their tests kept: Main's own value on a moved field, a value typed after the move in the field where it is now, and the
names of a page's and a Library item's fields. A Library item has no moved field, as a block type takes no composition (story 904).

Tests: `tests/value-on-removed-field.test.ts`, on SQLite and Postgres.
