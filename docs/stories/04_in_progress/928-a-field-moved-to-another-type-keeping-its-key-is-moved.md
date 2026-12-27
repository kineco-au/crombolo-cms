# 928 — A field moved to another type, keeping its key, is moved

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 922

## Story

As someone arranging a site's types, I want a field I move to another type to be on that type, with what was written in it, whichever type I save first, so that a move never loses the field.

## Context

Found by story 922, which left it alone. A field moved with a new key is a new field of the same name. Moved with the key it had, over the Management API or by cutting it from one definition file to
another, it is looked up by that key alone, and nothing asks which type it is on:

1. Removed from the first type and then added to the second: both saves answer 200, and the field is back on the first type and not on the second.
2. Added to the second and then removed from the first: both answer 200, and the field is on neither.

## Acceptance criteria

- [ ] Tests show it first: in Main and in a workspace, between a type and its composition and between two types, removed first, added first, and both in one request where one can be; for pages, block types, compositions, media and member types, and a form's type; through the Management API, and by cutting a property with its `key` from one definition file to another (sync, publish, import, a change taken from another site).
- [ ] After a move the field is on the type it was put on and not on the other. Nothing answers 200 and does something else.
- [ ] Its values are not lost. The story says which rule was chosen, and workspaces are held to the same. A page that has the field through neither type keeps its value, unseen, and has it again if the field comes back. A workspace open at the time is asked where what it wrote no longer shows.
- [ ] Two types claiming one key at once are refused by name, never settled silently.
- [ ] No new command and no migration. Tests on SQLite and Postgres, docs and release notes.
