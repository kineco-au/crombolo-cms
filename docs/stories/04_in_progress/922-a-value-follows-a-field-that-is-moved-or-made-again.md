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

- [ ] Tests show each first. Where one proves not to be a fault, the test is kept and the story says so.
- [ ] Main moves a field from a type to a composition it has, or back, keeping its name: a value a workspace has for it, typed before or after, is not lost without a word. What Main does with its own values is found first, and the workspace's do the same at the publish. Where they cannot follow, they are asked about as story 909 asks.
- [ ] Main removes a field and the workspace adds one of that name: the value typed before is carried, where the data type is the same, or asked about by name, and never passed over. The story says which was chosen, and why.
- [ ] The same for pages, Library items, media and one language alone; for Main's item changed there and one made there; and for workspaces published together.
- [ ] *Changes* shows a media item's fields by name, as a page's.
- [ ] No migration and no new command; `crombolo workspace diff` and `publish` say the same. No value is deleted. Tests on SQLite and Postgres, docs and release notes.
