# 766 — A page renamed in a workspace is found by its new name

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.109.0
**Depends on:** 627

## Story

As someone working in a workspace from the command line, I want a page's path to be read by the names
pages have there, so that the name I am told is the name I can use.

## Context

Reported against 0.108.0, 2026-12-23. With `--workspace`, a page renamed there was found only by the
name it has in Main:

```
crombolo content update /One --name Two --workspace W     # works
crombolo content update /Two --name Three --workspace W   # "/Two": nothing named "Two" — there is "One"
```

while `workspace status` and `content show` named it "Two". A workspace's names were read for pages that
vary by language (`workspace_document_culture`) and not for the rest, whose name is their version's. So a
page there that took the old name could also be mistaken for the renamed one.

## Decisions

1. **The workspace's name comes first,** then Main's for a page it has not changed. The name a renamed
   page has in Main still finds it there, as long as no other page has that name, so a script that uses
   it goes on.
2. **The path answered is the new one,** in Main too, where `content update --name` said the old.

## Acceptance criteria

- [x] With `--workspace`, `content show`, `update`, `publish`, `unpublish`, `sort`, `move` and `delete` find
      a renamed page by its new name, and a page below it through that name; Main is as it was.
- [x] A page that takes the old name there is the one it finds.
- [x] What each says, its `path` and names in `-o json` and the names a failed path lists, is the
      workspace's.
- [x] A page renamed at the other end of a link and pulled is found by its new name.
- [x] No new command. The release notes.
- [x] Tests on SQLite. Postgres is run by CI on the push to `main`.

## Implementation

- `NodeRepository.#mainName` (`packages/data/src/repositories/nodes.ts`) reads a page's name in a workspace
  from its default language there, then Main's, then the page's latest version there. A workspace's versions
  are never marked `current`, so the latest is the newest. `namedIn` gives rows those names; `resolveNodeRef`,
  `namedPath`, `content publish --descendants` and `content sort` use it.
- **Found on the way:** `content sort --dry-run` in a workspace refused an order holding a page made there,
  which the sort itself takes. It now asks what the sort asks (`operations.ts`).
- Tests: `tests/content-workspace-cli.test.ts`, `tests/linked-workspaces-cli.test.ts`.
