# 1337 — A field in a group or tab its type doesn't have is refused by name

**Epic:** T — Types and templates · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone whose program changes types over the Management API, I want to be told when a field I send names a group or tab that the type doesn't have, so that the field isn't saved outside every group without my knowing.

## Context

A field is sent with the id of its group or tab. Where neither what was sent nor the type had that id, the field was saved in no group, with a 200 and nothing said.

It matters from 0.118.0, as a type goes live by publishing a workspace, and its groups may then have other ids than the ones they were made with (`1307`). A program that goes on with its old ids meets this.

**Decided by the maintainer, 2027-01-01:** it is refused, by name.

## Plan

One check of what was sent, in the Management API's `content-type.ts`, for a new type and a changed one of each kind: page, block and Library, form, media and member types. Member types are changed in Main, and the others in a workspace.

Taken as before:

- a field sent with no group;
- a field in a group that the type has and the request leaves out, which is then in no group. The type screen takes a group out and puts it in again while it is dragged to another tab, with its fields left as they are.

## Acceptance criteria

- [x] A field sent with a group or tab that neither the request nor the type has is refused with 400, naming the field and the id, and nothing is changed: `tests/type-field-in-no-group.test.ts`, for page, block and Library, and media types, each made in a workspace, of Main's and changed in a workspace, and asked of Main, which since `1119` goes through a workspace; and for member types, which are changed in Main itself.
- [x] So is a new type with such a field, and it isn't made: the same file.
- [x] An id the type had is refused once its group is gone, of a tab as of a group: the same file.
- [x] Nothing a person does on a type's screen is refused: `tests/browser/type-groups.browser.ts`, on a page type and a media type.
- [x] `crombolo types` can't send such a field: `tests/types-in-workspace-cli.test.ts`.
- [x] Release notes.

## Implementation

`fieldInNoGroup` (`packages/api-management/src/handlers/type-groups.ts`) decides it, tried with a table of cases. The handlers that make and change a type ask it before anything is saved.

**Words,** approved by the maintainer 2027-01-01, under *Could not save the page type* and its like: *The field "Extra" is in a group or tab this type doesn't have (1f0c…). Use one the type has, or add the group in the same request.*

**The type screen.** The test makes each of these by hand and saves after each. Every save was taken, and the type read back as it was drawn:

| What a person does | What is sent |
|---|---|
| A field added to a group of a composition | A group of the type's own with a new id and the same name, and the field in that one |
| A new group, and a field in it | Both, the field with the group's new id |
| A field dragged to another group, or to another tab | The field with the id of the one it was put in |
| A group dragged to another tab | The group with the id it had, and its fields as they were |
| A tab deleted | Neither the tab nor its groups nor their fields |

Block, form and member types have the same screen, and weren't tried by hand. A composition's own group id is refused from a program too: before, such a field was in no group.

**The command line.** `crombolo types` changes the type's file, where a field is written inside its tab or group and nothing has an id, so there is no such field to refuse. `types property add --tab` with a tab the type doesn't have makes the tab: tried in a workspace that is then published, and on a member type in Main. For the same reason a type brought in as a file or in a change isn't asked.

**Not covered:** a group whose own tab isn't sent goes to the top level, as before.

**What the tests showed first.** With the check taken out, 40 of the 76 tests in `type-field-in-no-group` failed: in each of the ten places, the four that ask for a refusal. Each save was taken, 200 or 201.

**Commands.** None is added. **Operations.** None is added: making and changing a type are in the pairs and sequences of `938`, and a refusal changes nothing.
