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

**The second part can be built by itself, and first:** it is one check of what was sent, in the Management API's `content-type.ts`, and needs nothing of the first. It closes what goes wrong without a word.

### The second part, as built on `story-1307-check`

It waits there for the maintainer, as it refuses what was taken without a word.

`fieldInNoGroup` (`packages/api-management/src/handlers/type-groups.ts`) decides it, for a new type and a changed one of each kind.

**It refuses less than point 2 says.** A field in a group that the type has as it is, and that the request leaves out, is still taken, and is then in no group. The type screen can send that: while a group is dragged to another tab, the group is taken out and put in again, with its fields left where they are. A mistyped or outdated id is in neither, and is refused.

**What the back office's type screen sends,** read in its `content-type-structure-manager.class.ts`. None of its saves is refused:

| What a person does | What is sent |
|---|---|
| A new group or tab, and a field in it | Both, the field with the group's new id |
| A field in no group | No group |
| A group renamed or moved | The group with the id it had |
| A field put in a group of a composition | A group of the type's own with a new id and the same name, and the field in that one |
| A group removed | Neither the group nor its fields |

So a composition's own group id is refused from a program too, and the refusal says to use one the type has. Before, such a field was in no group.

**Provisional words,** under *Could not save the page type* and its like: *The field "Extra" is in a group or tab this type doesn't have: 1f0c…. Read the type again and use an id it has, or send the group with the field.*

**Not covered:** a type brought in as a file or in a change, which doesn't come this way, and a group whose own tab isn't sent, which goes to the top level as before.

**`938`'s pairs gain no case.** A refusal changes nothing. They already send a new group and its field in one request, and that has to go on being taken.

**What the test showed first** (`tests/type-field-in-no-group.test.ts`): for each of the four kinds, a field with an unknown group was saved (200), a new type with one was made (201), and a field with a composition's group id was saved (200).

**Commands.** None is added. **Operations.** None is added: making and changing a type are in the pairs and sequences of `938`.

## Acceptance criteria

- [ ] A type made in a workspace with group and tab ids of the caller's has the same ids in Main once it is published, for page, block and media types. A test shows it failing first.
- [ ] A group added in a workspace to a type that Main has keeps its id too, and one that Main has by that name keeps Main's.
- [ ] A field sent with a group or tab that neither the request nor the type has is refused with 400, naming the field and the id, and nothing is changed. Built on `story-1307-check`.
- [ ] Undoing such a publish, and undoing the undo, leaves the ids as they were.
- [ ] Tested on SQLite and Postgres.
- [ ] Release notes, and the line for API clients in 0.118.0's notes is no longer needed from here.
