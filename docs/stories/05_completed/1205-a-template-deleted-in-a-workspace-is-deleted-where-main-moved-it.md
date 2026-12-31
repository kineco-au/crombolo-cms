# 1205 — A template deleted in a workspace is deleted where Main moved it

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who deletes a template in a workspace, I want it gone once the workspace is published, wherever its type has been moved to in Main since, so that publishing does what I asked or tells me plainly that it didn't.

## Context

Found 2026-12-31 by people who host Crombolo, on 0.117.0, and reproduced by them alone. Here the place was found in the code and nothing was run.

**What happens.** A page type `alpha` with a template is published. A workspace is opened. In Main, `alpha` is moved into a folder. In the workspace its template is deleted. Publishing answers 200 with no `file-removed` question, and a warning: "components/content-types/alpha.tsx is already gone from Main." (`packages/server/src/workspace-schema.ts:1608`). The template is still there afterwards, at `Deep/alpha.tsx`.

Without the move, the same publish answers 409, asks `file-removed`, and deletes it once accepted.

Since `996` a change to a type's file follows the file to where Main moved it. A deletion doesn't: the path is looked for where it was, found gone, and taken as done.

## Plan

An outline, settled when it is built.

1. A file the workspace deletes is looked for where Main has moved it, by the same following `996` gave changes, for a type's file and for its template.
2. Found there, it is a `file-removed` to accept, named by where it is now, and deleted there.
3. Truly gone from Main, it says so as today.
4. `workspace publish` and `types check` say the same from the command line.

No operation is added. The pairs of operations on types (`938`) gain "moved in Main, template deleted in a workspace".

## What the tests showed first

It was not the deletion. Any request in a workspace first brings it the types Main has moved, and a workspace that had changed no file yet was brought them by path: its types went to the new folder and their templates stayed at the old one (`takeMain`, `workspace-schema.ts`). What was then done to a template was done where Main has none. A deletion was said to be *already gone from Main*, and a change was asked about as a conflict with a file Main had deleted. A workspace that had changed any file before the move was right already.

`tests/types-moved-in-main.test.ts`, before the change: a template deleted or changed in the workspace after Main moved its type failed. The same done before the move passed.

## Implementation

- **`settle`** (`packages/server/src/workspace-places.ts`) puts each type where Main has it, and its template with it, also in a workspace that has changed nothing. It runs before the types are brought, as it did for the others.
- **What the publish says** needed nothing of its own. The plan, the publish and `crombolo workspace publish` read the same list, and name `Deep/alpha.tsx`.
- **The pairs of `938`** have a type *with a template*, moved to a folder and its template deleted, in each order and place. Its undo isn't among them.
- **A workspace that already has the template at its old place** when the site is upgraded isn't mended: nothing in it says where the template went. The release notes say what to do.

## Acceptance criteria

- [x] A template deleted in a workspace, whose type Main has moved since, is asked for as `file-removed` at the publish and is gone once accepted, from where Main moved it. — *deleted in the workspace*, three orders.
- [x] The same for the type's own file deleted in a workspace. — *the type and its template deleted in the workspace, both go*. A type is asked about as `type-retired`, as it was.
- [x] A file Main has deleted too is said to be gone already, as today. — *deleted in Main too*. It is named where the workspace had it last.
- [x] The publish's plan, and `workspace publish` from the command line, name the file where it is now. — The plan and the refused publish are tested; the command prints what they answer, and has no test of its own here.
- [x] The tests fail before the change, on SQLite and Postgres, and the pair joins those of `938`. — They failed on SQLite. On Postgres they were run after it.
- [x] The release notes have it.
