# 912 — A type that allows itself keeps that when it is made

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** 906

## Story

As someone making a type, I want what I said may go under it to be kept, so that a tree of the same kind of page works from the start.

## Context

Reported by people who host Crombolo, 2026-12-26, on 0.115.0 with SQLite and `mainWorkspaceOnly: true`. The maintainer asked for every bug found to be fixed in 0.116.0.

1. A page type made in a workspace with itself among the types allowed under it answers 201 and is read back with none. A second save of the same list keeps it. Nothing says it was dropped.
   From reading, a type is stored before the types it allows are looked up, and one not found is passed over.
2. In that workspace a page of the type could then be made under a page that doesn't allow it (201). Only the publish refused it.

To settle first: whether 2 is so for any type in a workspace, or only for one made there, and what Umbraco answers to each.

## Acceptance criteria

- [x] A test shows each first, in Main and in a workspace, for page, media and element types.
- [x] A type made with itself among those it allows keeps it, in the back office, over the API and from the command line.
- [x] A type named there that does not exist is refused by its key and nothing is made, or the story says what Umbraco does and why this differs.
- [x] An item is made, moved or copied under a parent in a workspace only where the workspace's types allow it, with the answer Main gives.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **Settled first.** Point 2 was so for every type in a workspace, not only one made there: its pages and media were placed by Main's types. A rule the
  workspace tightened was passed over, and one it opened was refused. One made there is unknown to Main, so it went anywhere.
- **What Umbraco does** (from its source, `ContentTypeEditingServiceBase.UpdateAllowedContentTypes`): a type it does not find among those allowed is left
  out and the save answers as if it was kept, the type being made included. This differs: a type keeps itself, and one that does not exist is refused, 400,
  *There is no type "…" to allow under this one.* Leaving it out hides a mistake until someone looks for the page. One the type already allowed is not asked about again.
- `ContentTypeRepository.#asStored`: a type naming itself is stored by its copy's key the first time too. In Main it was always kept.
- `types-as-placed.ts` (`@crombolo/content`): pages and media are placed by the workspace's types. `placementRefusals` reads a workspace's copy of a type as the type it stands for.
- `adapters/content.ts`: the refusal, and an imported type that allows itself keeps that, which it lost in Main as well.
- Found on the way: `types new --workspace` in a workspace whose types were not built yet left the type out of it until something else built them, so
  `content new --type` did not find it. Now the edit builds them.
- An element type has nothing beneath it, so a list sent for one is left out, as before.
- `tests/type-allows-itself.test.ts`, in Main and in a workspace, over the API and from the command line. The back office saves through the same API as these tests, which is what its criterion rests on; it was not tried in a browser.
