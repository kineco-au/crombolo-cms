# 1155 — Everything that names the recycle bin still answers after the upgrade

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1151, 1152

## Story

As someone who runs a site, I want my scripts, my integrations and what is already in my bin to go on working after the upgrade, so that a new kind of bin isn’t my problem.

## Context

**Decided by the maintainer, 2026-12-30:** the recycle bin is a list, not a place. The rows stay as they are, under the bin’s root, with their ids, versions and comments. Nothing in the bin can be edited, moved, nested, sorted or published, in Main or from a workspace. *Restore* is a change with no workspace (`1148`), to where the item was or to another place. *Delete permanently* and *Empty* stay. What is in the bin goes by itself after a number of days. Every command, protocol capability, Management API route and webhook that names the bin keeps answering.

The commands and the remote protocol, and the upgrade with the pairs and sequences, are one story: each is a test that what was there before still holds.

## Plan

**What names the bin today,** and what it answers from this release

| What | From 0.118.0 |
|---|---|
| Management API: `recycle-bin/{document,media,element}` with `root`, `children`, `siblings`, `referenced-by`, `{id}/original-parent` | As now |
| `…/{id}/restore` | As now, with `change` added (`1151`) |
| `DELETE` of one, of all | As now; one that went with another is 409 (`1150`) |
| Protocol: `recycle-bin`, `recycle-bin-empty`, `recycle-bin-empty-library`, `recycle-bin-permanently`, `library-recycle-bin` | Offered still. A list row gains `goesAt`, a restore `change`. `recycle-bin-permanently` is of media still, and erases the item as well as its files. Erasing pages and the Library is a capability of its own, which is `1036`’s to add and to try |
| `crombolo recycle-bin list`, `restore`, `empty`, with every flag, and their MCP tools | As now, with the same added |
| Webhooks `…MovedToRecycleBin`, `…EmptiedRecycleBin` | As now, raised by the publish that deletes |
| The rights `Umb.DocumentRecycleBin.Restore` and `pages:recycle-bin-restore` | Kept, meaning what they mean today |

**What is in a bin at the upgrade.** Nothing is moved or rewritten: there is no migration.

| In the bin on 0.117.0 | After |
|---|---|
| Deleted by a change | Restored as `1151` says |
| Changed there since | It comes back unpublished with its newest text, and what was live is among its versions |
| Put in another order there | Listed by what it is in, and restored with it, in that order. 0.117.0 moved nothing into what was deleted: it answered 400, for pages, media and the Library |
| Media deleted by hand, so in no change | Restored to where the row says it was |
| No date, or its place gone | Listed so. It asks for a place |

**What is done, in order**

1. `tests/bin-contract.test.ts`: the requests the 0.117.0 command line and its Umbraco client make, kept as they were sent, against this server, with the shape of each answer. It is written before `1151` changes the routes.
2. `@crombolo/remote-conformance` accepts the added fields.
3. `954`’s site gets one item of each row of the second table. `upgrade-from-release.test.ts` lists, restores and empties them.
4. The `beside` jobs: a 0.117.0 server restores, edits and empties while this one runs.
5. The pairs and sequences have the frozen bin since `1150`. Their steps rewritten as publishes, and the number before and after in `docs/testing.md`, are `1124`’s.
6. `crombolo upgrade check` says how many items are in the bins, how many were changed there, and from when they go.

**What may break.** Nothing for a 0.117.0 command line: a restore answers as it did.

**Order and size.** M. Step 1 with `1150`, the rest last, before the clear runs of `1100`. Nothing to draw.

## Acceptance criteria

- [ ] Each route, capability, command, flag, MCP tool, right and webhook in the first table answers as it says, tried with the requests 0.117.0 makes.
- [ ] Each item of the second table is listed, restored and emptied after an upgrade from 0.117.0, as it says, for pages, media and the Library.
- [ ] A 0.117.0 server beside this one leaves no item that this one can’t list, restore and delete.
- [x] The pairs and kept sequences of `938` and `1049` hold that nothing in the bin changes. *Done by `1150`: in `tests/support/operations.ts` every operation on an item in the bin but a copy is meant to be refused, and a restore or a deletion of what was deleted alone is not; `operation-pairs-*.test.ts` and `operation-sequences.test.ts` hold it, and `bin-is-frozen.test.ts` asks each way in. No sequence was dropped. The steps rewritten as publishes, and the counts in `docs/testing.md`, are `1124`’s.*
- [ ] `crombolo upgrade check` says what is in the bins. No other command is added or changed.
- [ ] Tested on SQLite and Postgres. `docs/remote-protocol.md` and `docs/api-contract.md` say what was added. Release notes, heading *Upgrading*, with what can’t be done in the bin any more. `bun run generate`.

**Moved by the coordinator, 2027-01-01:** the random run of twenty minutes on each database, with the second site, is one of `1100`’s. This story no longer waits for `1124`, nor for `1153`, which is in 0.119.0.
