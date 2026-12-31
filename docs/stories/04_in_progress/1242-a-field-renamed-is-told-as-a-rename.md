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

- [ ] A field with no `key` in its file, renamed in a workspace, is told as renamed: of a page, block, form, media and member type.
- [ ] A field removed beside a new one of another name is told as removed and as added, with a stated key or none.
- [ ] A field renamed beside a new one under its old name is told as renamed and as added.
- [ ] A type or a data type with no `key` in its file, renamed, is told as itself and not as removed, its fields with it; so is one whose old name another takes.
- [ ] The publish does what it said: the field or type told as renamed keeps its key.
- [ ] The tests fail before the change and pass after it.
