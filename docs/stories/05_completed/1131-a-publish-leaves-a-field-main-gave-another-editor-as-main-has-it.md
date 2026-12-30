# 1131 — A publish leaves a field Main gave another editor as Main has it

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 975

## Story

As an editor, I want a publish to change only what its workspace changed, so that a field I filled in Main isn't emptied by somebody who never touched it.

## Context

A review of 0.117.0 on 2026-12-30 read this from the code, and the tests then showed it.

A workspace with its own copy of a type reads Main's values as its own editor has them (`975`). Its publish saved every field of a page it changed with the value so read.

1. A workspace adds a field to a type, and edits another field of a page of that type.
2. In Main, a field of the type that holds one choice is given tags, and the page is given two.
3. The workspace was published. Two tags can't be read as one choice, so the field was emptied in Main, and nothing was asked.

Where the value could be read, it was saved in the old editor's form: lines of text as one text. So was what the workspace typed by the old editor, and a word typed where Main now has a number was dropped.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. — `tests/field-editor-in-two-places.test.ts`.
- [x] A field the workspace didn't change is left as Main has it, whether or not the old editor could read it, on pages, media and Library items and in blocks. — “what can’t be the old one’s…” and “what can be…”.
- [x] So it is where the field was given its editor by a workspace published before it in one go. — “published after another workspace that gave it, in one go”.
- [x] What the workspace typed by the old editor is published as the new one keeps it. — “what the workspace typed by the old one…”.
- [x] What Main's field can't hold stops the publish, naming the item, the field and why. — “what it typed that can’t be the new one’s…”.
- [x] A value the workspace can't read, changed in Main since, is asked about where the workspace typed in the field. — “one it can’t read, changed in Main since it began…”.
- [x] No operation is added, so nothing joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes. — `docs/schema-as-code.md`, “A field given another editor”.

## Implementation

- **What is saved:** `asMainKeeps` (`packages/data/src/repositories/documents.ts`) goes over a page's values just before the publish saves them, once the types are in. A field kept otherwise in the workspace, or one whose blocks have such a field, takes Main's value as it is then, unless the plan takes the workspace's, which is converted by `keptInMain` (`recast-fields.ts`). A site's own converters go first. A workspace with no such field costs one query.
- **What is compared:** a value of Main's that the workspace reads as empty is compared as Main has it (`unread`), so a newer one is seen as newer. Before, both sides read as empty, and the workspace's went over it.
- **Refused in the publish itself, and its dry run:** what stops it depends on the types the publish makes, so the list of changes before it doesn't say so.
