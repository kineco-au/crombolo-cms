# 1242 — A field renamed in a workspace is told as a rename

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who publishes a workspace, I want a field that was renamed to be told as renamed, so that I don’t refuse a harmless change, or accept a real removal thinking it is the same.

## Context

Found 2026-12-31 while `1240` was built. A field whose file gives it no `key` has one all the same, derived from its type’s key and its alias. Renamed in the designer it keeps that key, which its file then says. The publish renames it, and its values stay.

What is asked of the person compares only the keys the files state. The file before states none, so the field was told as two things: “"Message" is added” and “"Note" is removed”.

`describe-changes.ts` is the same in 0.117.1, so 0.117.1 tells it this way too. That is read from its code and wasn’t tried on it.

## Plan

1. Tests that fail: a table of definitions before and after, and a workspace’s publish.
2. Fields are paired by the key each has, stated or derived, then by alias, each once, by a function of the two definitions in a file of its own.
3. A type or data type renamed is followed by its key in the same way where another takes its old name in the same publish.

What a publish does isn’t changed, so no operation and no command is added.

## Acceptance criteria

- [x] A field with no `key` in its file, renamed in a workspace, is told as renamed: of a page, block, form, media and member type.
- [x] A field removed beside a new one of another name is told as removed and as added, with a stated key or none.
- [x] A field renamed beside a new one under its old name is told as renamed and as added.
- [x] A type or a data type with no `key` in its file, renamed, is told as itself and not as removed, its fields with it; so is a type whose old name another takes.
- [x] A type renamed to the name of one deleted in the same workspace is told as renamed, and the deleted one as removed.
- [x] The publish does what it said: the field or type told as renamed keeps its key.
- [x] The tests fail before the change and pass after it.

## Implementation

**What failed first** (SQLite): 36 cases of the table in `tests/schema-changes.test.ts`, a rename of each kind of type’s field, and the first nine tests of `tests/renamed-is-told.test.ts`, which publish a workspace of a site whose files state no key. A field renamed was “added” and “removed”. A real removal beside a new field was told rightly already, stated key or none.

**Found by those tests:** a type renamed alone was told rightly (`1026`). With another type made under its old name, it was told as a type added, and as its fields removed from a type that is really new. The publish of a page or form type like this then stops with a server error and changes nothing, as the new type is saved before the old one has let its name go. That is the sync’s and was so before; it isn’t changed here, so the tests ask only what is told.

- `fieldsPaired` (`packages/schema/src/fields-paired.ts`) pairs the fields of a type before and after: by key, stated or derived, then by alias, each once. A field that is under the old name of a renamed one is a new one.
- `cameFrom` (`definition-identity.ts`) says which file a definition had, by its key, and whether the one whose name it took is gone, which is then told as removed.
- **Everywhere it is said:** a publish, its rehearsal, a time being set, an import’s change and the `crombolo` commands over them read the one plan (`describeWrites`). `types check` and `upgrade check` compare the files with the site’s own keys, and told a rename rightly before.
- **A data type** keeps its alias when it is renamed in the back office. It is told as changed, and one made under its old name as added.

**Not told:** where a site’s files are read only, state no key, and the site has another key for the field than the derived one, a rename is still told as a removal and an addition. The files alone don’t say it. A site that can write its files writes such a key into them as it starts.

No operation changes what it does, so the pairs and sequences are as they were.
