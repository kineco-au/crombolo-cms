# 1251 — A type takes the name another leaves in the same publish

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1242

## Story

As someone who works on a site’s types in a workspace, I want to rename one and give its old name to another, so that I can publish what the workspace shows me.

## Context

Found 2026-12-31 by the tests of `1242`. The workspace takes each step, and its publish then stops with a server error, `UNIQUE constraint failed: content_type.alias`. A sync saves the types one after another, and an alias is one type’s at a time in Main. So a type saved before the one that is letting its name go finds it taken. Which are saved first is by chance, so some publishes pass.

## Plan

1. Tests that fail, each publishing a workspace, for page, form, block and media types, with aliases that come before and after each other: a type renamed and another made under its old name; one renamed to the name of a type deleted there; two that change names. The same tried on land-118 before `1242` and on 0.117.1, with what a failed publish leaves behind.
2. The same tried for a type of one kind taking a name of another kind, for a type’s fields, for data types and for templates.
3. Before any type is saved, one that is removed goes, and one that is renamed lets go of a name another takes.

No command and no operation is added. What a publish takes in is as it was, but for those that failed.

## Acceptance criteria

- [x] A type renamed in a workspace with another made under its old name is published: page, form, block and media types, whatever the names are.
- [x] So is one renamed to the name of a type deleted there, and two that change names.
- [x] So is a type of one kind that takes the name a type of another kind leaves.
- [x] Each keeps its key, its fields, its items and its template.
- [x] Fields and data types that take each other’s names in one change are saved as the files have them.
- [x] Undone, each has its name back, its key and its values: types, fields and data types, where the files state no key.
- [x] The doc says since when it has been so, and what a failed publish left behind.
- [x] The three tests of `1242` publish again.
- [x] The tests fail before the change, and pass after it on SQLite and Postgres.

## Implementation

**What failed first** (SQLite, `tests/names-taken-over.test.ts`): 20 of the 24 publishes, and 10 of the 24 syncs of files. The four publishes that passed made a new type under a name that comes after the renamed one’s new name. Of the page types renamed to a deleted one’s name, the workspace had stopped at the rename itself: see *Templates* below.

**Since when:** the same publishes were tried on land-118 before `1242` (`2241a68ae`) and on 0.117.1. Both answer 500 each time, so it isn’t new in 0.118.0.

**What a failed publish left behind:** nothing. The site’s definition files and every row of every table (164 on land-118, 162 on 0.117.1) were read before and after each failed publish, and were the same. The workspace stays open with its changes, and can be published after the upgrade.

- `namesTaken` (`packages/schema/src/names-taken.ts`) says, of the types a site has, which have an alias that the files give to another: those that go, and those that only change their name. It looks at every kind together, as an alias is one type’s whatever its kind.
- The sync retires the first and has the second let go of their aliases (`letGoOfAlias`), before it saves any type. Each then gets the alias its file has. A type removed that still has items is refused as before.
- Prepared ahead of a cut-over, a removed type stays for the servers on the old files, so files that give its name to another are refused with that reason, as `1013` does for another kind.

**The same collision elsewhere:**

- **Fields** of a type were right already, in each case tried.
- **Data types** had a fault with no error. One made under the old name of a renamed one was saved over it, where its file was read first, and the renamed one’s key was written into its file. One renamed to the name of a removed one left both, with the same alias. The back office keeps a data type’s alias as it is renamed, so this was only by files changed by hand, `crombolo types rename`, or an import. A data type is now the one with its key, those renamed are saved first (`renamedFirst`), and one is retired by its key.
- **Templates:** a type deleted leaves its template, and another page type renamed to its name was a server error, in Main and in a workspace. It is now refused, 409, “Nothing was changed: there is already a template named "last".”, as `crombolo types rename` says it. With the template deleted too, it is renamed.

**Undone, the names went back and not what they named.** An undo puts the files back as they were, and most state no key. The sync then took a definition by its alias: the one that had the alias since, not the one the file had been of. For types this couldn’t be reached, as their publish failed. For **fields** it could, and it was so in 0.117.1, tried there: two fields that change names, published and undone, left each page with the one’s value in the other’s field. A field renamed with a new one under its old name, undone, kept the new one and took the renamed one away with its values.

A definition whose file states no key is now the one that has its derived key, where the site has that, and only then the one with its alias (`keysClaimed`, `resolveTypeKeys`). 18 of 19 tests of this failed first: six changes each to types, fields and data types, and the pages of two types. The same rule holds for a file written by hand, and is what “the key it would get” meant already (`161`).

A page whose fields an earlier release left so by an undo isn’t mended: nothing says which was meant. Its versions from before the undo have the values where they were.

No operation or command is new. An undo of a change to types now gives names back as above. It isn’t added to the pairs and sequences, which rename no two types or fields into each other’s names: `tests/names-taken-over.test.ts` tries it, on both databases.

**Mended after it was merged.** Two tests this story hadn't run failed with it.

- `tests/workspace-schema-api.test.ts`: the same type made in two workspaces couldn't be joined by *Update from Main*. The workspace's own type was taken for one the files had removed, and refused as in use, where its pages are to take Main's type as that is saved (`#yieldAlias`). It is left for that now: `namesTaken` says whether what takes the name is leaving another for it (`joins`), and `givesWayTo` whether it is Main's and the other the workspace's own.
- `tests/type-made-again.test.ts`: a release that makes a type another kind of type says so again.
