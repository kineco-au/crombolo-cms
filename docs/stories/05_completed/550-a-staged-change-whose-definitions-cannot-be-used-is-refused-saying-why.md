# 550 — A staged change whose definitions cannot be used is refused, saying why

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 376, 399, 434

## Story

As a host staging a change on a site, I want a change whose definitions do not hold
together there refused with the problems named, so that I can tell the person what the
site lacks instead of telling them something went wrong.

## Context

Staging a change (`PUT …/changes?stage=true`, and `changes/from-site`) builds the
workspace's rows from its files once a change brings a definition (story 434:
`change-transfer.ts`, `stage`, then `workspace-schema.ts`, `build`). Where the sync refuses
the set, `build` throws a plain `Error`:

```
error: The workspace's definitions cannot be used: the schema has problems
      at build (…/server/src/workspace-schema.ts:483:17)
      at async stage (…/server/src/change-transfer.ts:978:49)
      at async handle (…/server/src/remote-changes.ts:451:42)
```

- The caller is answered `500 Something went wrong!`.
- The sync's `problems` (file, path, message) are dropped: neither the answer nor the log
  carries them. Only the reason, "the schema has problems", is logged.

**How it was met (0.95.3, 2026-12-08).** A change carrying a workflow file,
`components/workflows/<alias>.ts`, which imports a page type's file
(`../content-types/article.type.ts`), was staged into a workspace that did not hold that
type's file, on a site whose Shared did not hold it either. The type had reached the
sending site in a site bundle, outside any change, so no change carried it. The change
before it, a page type on its own, staged without complaint.

Every other refusal of a staged change is a 409 with `conflicts` or `refused` and what it
needs (403, 405). This one is the same kind of refusal: the change needs something the site
does not have.

## Decided in planning (2026-12-08)

1. **The problems travel as `conflicts`,** as every refusal of a staged change does: each one
   `{ change, item: <file>, says: '<path>: <message>' }`, with its own `file`, `path` and
   `message` beside them. What already shows a refused change shows these unchanged.
2. **Staging only.** `build` throws a typed error carrying the problems; staging (and
   `check=true`, `changes/from-site` and apply, which stage) turns it into the 409. The
   back office's types screen, which can meet it only through a bug once staging refuses,
   still fails, but its log line names the problems.
3. **`crombolo changes stage` treats `refused: true` as a refusal** and exits with its
   refusal code, printing each problem. It took any 409 for conflicts and said "staged
   into …", for the refusals of 403 and 462 as well.


- [x] Staging a change whose definitions the sync refuses answers 409, not 500, with
      `refused: true` and each problem as the sync reports it: the file, the path in it
      and the message.
- [x] Nothing of that change is left in the workspace: its files and pages are as they
      were before the request, as now.
- [x] `crombolo changes stage` prints the problems and exits with its refusal code.
- [x] The same holds for `changes/from-site`.
- [x] A definition file that imports another definition's file the workspace and Shared do
      not hold names that file: "imports ../content-types/x.type.ts, which this site does
      not have".
- [x] The log line for the refusal carries the problems.
- [x] Unit tests cover the 409 and its body for a missing import and for a duplicate alias.
      Check and tests are clean.

## Built

- `build` (`workspace-schema.ts`) throws `DefinitionsRefused` (`definition-tree.ts`), carrying
  each problem as `{ file, path, message }`; its message, and so the log line, names them.
- `stage` (`change-transfer.ts`) catches it, logs the change and its problems, and undoes the
  staging: a new workspace is discarded quietly, one staged into has each file put back with
  its base and class. It answers `refused: true` with each problem a conflict, `{ change, item,
  says, file, path, message }`, so stage, check, apply and `changes/from-site` answer 409.
- An import of a file the site lacks says "imports <file>, which this site does not have"
  (`packages/schema/src/definition.ts`, `setup-definitions.ts`), for type references and a
  workflow's or webhook's imports.
- `crombolo changes stage` fails as refused on `refused: true`, one line per problem.
- Tests: `tests/staged-definitions-refused.test.ts` (a missing import on stage, check and
  apply; a duplicate alias; staging into a workspace leaves its rows; from-site).
