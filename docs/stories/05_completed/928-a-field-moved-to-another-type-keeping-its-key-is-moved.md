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

- [x] Tests show it first: in Main and in a workspace, between a type and its composition and between two types, removed first, added first, and both in one request where one can be; for pages, block types, compositions, media and member types, and a form's type; through the Management API, and by cutting a property with its `key` from one definition file to another (sync, publish, import, a change taken from another site).
- [x] After a move the field is on the type it was put on and not on the other. Nothing answers 200 and does something else.
- [x] Its values are not lost. The story says which rule was chosen, and workspaces are held to the same. A page that has the field through neither type keeps its value, unseen, and has it again if the field comes back. A workspace open at the time is asked where what it wrote no longer shows.
- [x] Two types claiming one key at once are refused by name, never settled silently.
- [x] No new command and no migration. Tests on SQLite and Postgres, docs and release notes.

## Implementation

**What was wrong.** A save finds a property by its key, and wrote what it was sent to that row wherever it was: the type it was on was
neither asked about nor changed. Three more ways to the same loss were found:

- A property put where one of its name had been removed, or was being replaced, broke the rule of one alias to a type, so the save failed.
- A field moved with the id of a group the first type still has was in no group of the second.
- Publishing kept Main's `key` where a workspace had put another field in the place of one of its name, so the move was undone in Main.

**What it does now.**

- **Its values go with it.** A new key is a new property (story 922); the same key is the same one, so its row moves (`#takeProperty`,
  `content-types.ts`) and nothing is written again. A page that has the field through the new type shows them; another keeps them, unseen, and has them
  again if the field comes back. Workspaces are the same, and the question of story 909 is asked where what was typed no longer shows.
- **Refused while the first type has it,** over the API: `"Extra" is on "Page". Take it off there first.` Moving it at once would change a
  type the save never names, and an old copy of the first type, saved later, would pull it back.
- **Files say both at once,** so a sync moves it whichever type is saved first (`takesProperties`). `validateSchemaSet` refuses a key two types claim, counting
  the key a property with no `key` line is given, and those of the types the framework ships. A sync also refuses two that come to one key in the database.
- **A prepared sync defers the move,** listed as `second.extra (moved from first)`.
- **One of its name already removed there** gives up the alias, stored as `extra-12` (its row's id), and is read by the name it had. It comes back by its key, or by its
  name once that is free.
- A group's id that is another type's is given a new one on this type.
- A sensitive field of a member type is moved, or comes back on another type unmarked, only by someone in the Sensitive data group (story 854).
- A move that also changes the data type is checked by `crombolo upgrade check`, as a change of data type is.

**Not able to cause it:** `crombolo types property move` and `update` work within one type. A workspace has no member types, so those are moved in Main and in files.

**Left as it is:** the changes of a workspace and of a deploy still say of a move that the field is removed from one type and added to the other, and ask for
`property-retired`, also where every page keeps it.

Tests: `tests/field-moved-keeping-its-key.test.ts` and `tests/field-moved-in-files.test.ts`, on SQLite and Postgres; `change-transfer`, `type-file-merge` and
`sensitive-member-fields`.
