# 1260 — The types' version is the server's once its publish commits

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1098

## Story

As someone who runs a site, I want a server to say which types it has only once the database has them, so that what it says, and the pages it draws, are never of a publish that didn't happen.

## Context

Each server keeps the version of the types it runs (`nodeState`). A server behind the database refuses changes, and says so on `/health`. A publish or an undo that changes types raises the version. It set the server's own **inside its transaction**, as its own page writes would be refused otherwise, and put it back where it failed.

A request answered in between found the new version while the database still had the old one:

- `/health` named the new version.
- Pages read then were taken for ones of the new types (`definitions`), and held the old. Where the publish failed, `/health` went on saying that the server was catching up until its next change.

On Postgres requests are answered during every publish, so this was so on any site there. On SQLite it needs the publish to wait for something. `1257` lets requests in during a long one, so it depends on this.

**Decided by the coordinator of the release, 2026-12-31:** a story of its own. Only the publish itself sees the new version until the commit, everybody else the old one, and the server's own changes once it has committed.

## Acceptance criteria

- [x] During a publish that changes a type, `/health` and the pages read say the version from before, and still do after the publish fails. The test fails first, on both databases. *`version-once-committed`. Failed first on both.*
- [x] The same for an undo. *`version-once-committed`.*
- [x] A page saved beside the publish is saved, not refused as if the server were behind. *`version-once-committed`.*
- [x] What the publish itself runs sees the new version, and a request that arrives meanwhile never does: shown for a timer, for work after an await, and for one begun outside. *`version-once-committed`.*
- [x] Every reader and writer of the version, and each settings file's own `apply`, is read and listed here. *Below.*
- [x] The tests of types, definitions and publishing pass on both databases, with the pairs of `938` for types in a workspace, and `test:stops` for five minutes on each. *102 files on Postgres, 2,404 passed; 130 on SQLite, 2,997 passed. What failed is not this story's: a test that needs the vendored client, on both, and on SQLite the check that no migration names a release that isn't out yet. No fault in the stops on either.*
- [x] The release notes say it.

## Implementation

**The rule** is in `schema-state.ts`. A publish, an undo, or types taken in from files says what the server moves on to (`movesOn`), and the server's own version stays as it is until `made`, just after the commit and before what follows it. Meanwhile it is found moved on in two cases only:

1. **By what the transaction itself runs** (`stateHere`). It is known by the open transaction that its async context carries (`ambient`), the one its statements use. Work it begins on a timer, in a hook or in branches carries that too, for as long as the transaction is open. A request has a context of its own, so one that arrives or waits meanwhile never does.
2. **By whoever compares it with a state the database shows them** (`compareStates`). The new state can be read there only once it has committed. So a page saved at that very moment, or the minute's look, doesn't take the server for behind before it has moved on. This holds what `1046` made for types saved in Main.

`MergeUndo` runs `made` for a publish and an undo alike, also where the commit's answer was lost and it is found to have been made.

**A staging** never set the server's version: a workspace's types are built beside Main's. One applied at once goes through the publish.

**What writes the version,** each read:

| Where | What it does |
| --- | --- |
| `workspace-schema.ts`, `applyOf` | a publish and an undo: mended here |
| `schema.ts`, `syncSchemaDirectory` (`movedOn`, `1046`) | types saved in Main, and files taken in: set it before the commit in the same way, so it is on the same rule now |
| `schema-follow.ts`, `follow`; `followRaised` | moves on to what another server committed: right as it was, but for the copy it compares, which now says what is coming |
| `schema.ts`, `bootSchema` | as a server starts, before it answers |
| `followingState` | a command's own, read from the database at each write |

**What reads it:** `compareStates` with a state from the database, everywhere a server asks whether it is behind (the poll, `/health`'s checks, saving, scheduled publishing, a workspace's copy of the files, reading values as of a state, a property that waits for a version). By its text: `/health`, a worker's health, the list of servers, Settings' system information, an import's answer and the log, all of which now say the old one until the commit. Three needed the version of whoever asks: the definitions of a site with no `schema/` folder, a workspace's types built inside an undo that reopens its work, and which types the published pages are of. A workspace's own process is given it as it starts, and follows the database.

**Each settings file's `apply`** (the dictionary, search and sharing, an extension's settings, media access, redirects, synonyms, and rows of the site's tables) writes rows on the publish's transaction and nothing in memory. What tells servers of them is written in it or follows it.

**Shown failing first** by `version-once-committed`, on SQLite: the server said 1.1.0, and held pages as of 1.1.0, with 1.0.0 in the database. On Postgres the same, and there a server also went on saying that it was catching up after the publish had failed.
