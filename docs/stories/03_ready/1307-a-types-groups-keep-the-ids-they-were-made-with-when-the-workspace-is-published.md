# 1307 — A type's groups keep the ids they were made with when the workspace is published

**Epic:** T — Types and templates · **Priority:** should · **Size:** M · **Release:** 0.120.0 (provisional)
**Depends on:** —

## Story

As someone whose program makes types over the Management API, I want the groups and tabs I made to keep the ids I gave them once my workspace is published, so that I can go on changing the type without reading it again.

## Context

A program that makes a type with a group id of its own finds another id once the workspace is published. Within the workspace it is still the program's.

If it then sends its old group id with a field that holds the new one, the field is left in no group, and nothing says so.

Tried on both releases, 2027-01-01, while `1119` was built:

| A type with a group, made | 0.117.1 | 0.118.0 |
|---|---|---|
| Straight in Main | The id is kept | Refused; through a workspace, as below |
| In a workspace, then published | Another id | Another id |

So a type made in a workspace went this way already, and since `1119` every type does.

**Why:** a publish writes a type from its file, and a group has no key in the file. The sync matches it by its name to a group that the type has in Main, and where there is none it makes an id from the type's key and the group's name (`containerKeyFor` in `packages/schema/src/sync.ts`). Fields aren't affected: their `key` is in the file, or kept from the workspace's own.

Until this is built, the release notes of 0.118.0 tell API clients to read a type again after publishing it.

## Plan

1. **A publish keeps the ids.** To settle first, as it is a decision on the format: the publish hands the sync the ids that the workspace's own type has, or a group gets a `key` line in its type's file, as a field has. The first changes no file. It doesn't by itself cover a change taken from another site, where the ids would differ from those of the site it came from, as they may today. A group that Main has already, by its name, keeps Main's id as now.
2. **A field sent with a group that isn't among the groups sent is refused by name,** in Main (a member type) and in a workspace, for page, block, media and member types: today `content-types.ts` in `packages/data` stores it with no group. A field sent with no group at all is as it was.

**The second part can be built by itself, and first:** it is one check of what was sent, in the Management API's `content-type.ts`, and needs nothing of the first. It closes what goes wrong without a word. Is there a client that sends such a field today and relies on it landing in no group? The builder asks the back office's own designer first, by its tests.

**Commands.** None is added. **Operations.** None is added: making and changing a type are in the pairs and sequences of `938`.

## Acceptance criteria

- [ ] A type made in a workspace with group and tab ids of the caller's has the same ids in Main once it is published, for page, block and media types. A test shows it failing first.
- [ ] A group added in a workspace to a type that Main has keeps its id too, and one that Main has by that name keeps Main's.
- [ ] A field sent with a group or tab that isn't among those sent is refused with 400, naming the field, and nothing is changed.
- [ ] Undoing such a publish, and undoing the undo, leaves the ids as they were.
- [ ] Tested on SQLite and Postgres.
- [ ] Release notes, and the line for API clients in 0.118.0's notes is no longer needed from here.
