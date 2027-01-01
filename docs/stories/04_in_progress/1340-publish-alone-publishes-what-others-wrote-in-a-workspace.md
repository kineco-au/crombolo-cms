# 1340 — Somebody with Publish alone still publishes what others wrote in a workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1119

## Story

As somebody who reviews and publishes what others write, and may not write myself, I want to go on publishing their work now that it is in a workspace, so that a site which separates the two can still do so.

## Context

With `993`, Publish puts live what was saved and writes nothing, so a group could hold Publish and neither Create nor Update. It used that in Main. Since `1119` nothing is written or published in Main: what others wrote is in a workspace, and publishing one asked for the right to make each change in it. So that group could publish nothing but a take-down.

Decided by the maintainer on 2027-01-01: they still can, for the content of pages and Library items only.

## What is asked

Publishing a workspace asks **Publish** for what goes live and **Unpublish** for what is taken down, and not Create or Update, where **all** of this is so:

- it is a page or a Library item;
- it goes live, or is taken down, with the workspace, and the person holds the right to that themselves;
- every version of it in the workspace was written by somebody known, and none by the person publishing.

Otherwise Create or Update is asked, as before.

What `993` did in Main settles the rest:

| Case | In Main, by `993` | Here |
|---|---|---|
| A page made by others | Publish alone put it live | The same: Create isn't asked |
| A field with a permission of its own | Asked as it is saved, never as it is published | The same |
| A language they may not change | Refused | Refused, as before |
| Who may see a page | Never part of a publish: *Public access* changed it | *Public access* is asked, as before |
| Hostnames | Not part of a publish | Not held in a workspace, so nothing to ask |
| A time, and a release | Publish alone could schedule | The same |
| A workflow's approver | Approving published it | The same, and where it is held once approved the approver may publish it themselves |
| A page that stays down | No such publish | Update is asked, as before |

`993` gives no answer for these, so they ask as before: what an import, a push, another site or an undo brought; what has no known writer, such as an extension's own writes; and making a change with no workspace one's own without being asked to publish it.

**Nobody publishes their own writing that they couldn't save.** One version by them in the workspace is enough for Create or Update to be asked of that page, whoever saved it since. The ways of writing (a save, a rollback, an undo, an import) ask for what they did, and what somebody rolls back with *Rollback* alone is their own writing.

Everything else a workspace holds is asked for as before: opening the page, moves, order, deletions, media, types, settings, code and files.

## Acceptance criteria

- [x] Somebody with Publish and neither Create nor Update publishes a workspace with a page others edited and one they made, and the same for a Library item, now, at a time and in a release.
- [x] A workspace held once approved is published by its approver.
- [x] Each refusal in "What is asked" stays, by a test: their own writing, no Publish, a language, who may see a page, media, a deletion, a file, an import or an undo, and no known writer.
- [x] The publish plan refuses what the publish refuses, in the same words, and `crombolo workspace publish` and its `--dry-run` the same.
- [x] What is asked is a function of what was read, in its own file, with a table of cases.
- [x] `docs/permissions.md`, the trial of an upgraded site (`954`) and the release notes say it. No operation is added, so nothing joins the pairs of `938`, which pass.
- [x] Tested on SQLite and Postgres.

## Implementation

- **Decided in one place.** `othersWrote` and `writingAsked` in `packages/server/src/written-by-others.ts`. `mergeRefusals` asks them where a workspace is published, planned, scheduled, sent or released (`reviewed`); handing over a workspace, deleting a folder and undoing a change ask as before.
- **The groups asked to publish** (`1138`) now include those with Publish alone, as they may publish it.
- **`mergeRefusals` is shorter:** who may see a page and the languages of it are functions of their own.
- **No migration, no new command and no new words.**
- **Tests.** `reviewed-in-a-workspace.test.ts`, with the two tables of cases, `language-permission.test.ts` for a language, `publish-alone.test.ts` for who is asked, and `reviewed-in-a-workspace-cli.test.ts` for `crombolo workspace publish` and its `--dry-run`. The last runs on SQLite only, as every test of the command line does.
