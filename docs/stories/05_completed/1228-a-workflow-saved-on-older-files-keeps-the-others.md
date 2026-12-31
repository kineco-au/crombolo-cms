# 1228 — A workflow saved on a site running older files keeps the others

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1224

## Story

As somebody who runs a site whose pages need approval, I want saving one workflow in Settings to leave the others as they are, so that no page goes live without its approval because the site was deployed with older files.

## Context

Found 2026-12-31 while building `1224`, by reading the code, and shown by the tests before the change: a workflow made in Settings was gone after another was saved, and the workspace waiting under it was withdrawn. A site in production starts on files from before a workflow was changed in Settings, and goes by Settings. The next save of any workflow in Settings read them all from the files again. So a workflow made in Settings that the files lack was removed from the site, and what waited under it was withdrawn: its pages could go live with no approval. One changed in Settings went back to what the files say, and one deleted there came back.

## Plan

- Before a workflow is saved, deleted, or turned on or off, a site known to run on older files has its workflow files brought level with Settings. Then the save changes the one it names.
- Only files known to be the older ones are written over: their hash is the one `1224` kept. A file changed by hand is never one of them.
- A workflow's *Source* shows what Settings has, not the older file.

## Acceptance criteria

- [x] On older files, another workflow saved in Settings leaves one made, changed or deleted there as it is, and what waits under it still waits.
- [x] One the files lack can be turned off, deleted and saved as its source there.
- [x] The site starts again afterwards on its own files, and on the older files deployed again.
- [x] A workflow's file changed by hand isn't written over.
- [x] The tests fail before the change and pass after, on SQLite and Postgres.
- [x] No new command, as no operation is added: `crombolo workflows off` and `on` use the same code. Nothing joins the pairs of `938`: a workflow is no content and no workspace holds one.
- [x] Release notes, and `docs/workflows.md`.

## Implementation

- **`workflowTextsAhead`** (`packages/schema/src/older-files.ts`) answers the workflow files that differ from Settings, as Settings has them, and none unless `olderFiles` says the files are the ones kept from before the change.
- **`bringWorkflowsLevel`** writes them, under the definitions' lock. A save, a delete and a source save in `approvals-api.ts` ask it first, and so does the switch in `workflows-switch.ts`. A save that is then refused leaves the files level, which changes nothing on the site.
- **The older files deployed again** still start the site, as `1224` keeps their hash through each save. A start on the site's own files forgets them, as before.
- **The command line's own edits** (`crombolo workflows new`, `update`, `remove` and `stage`) change the files of the folder they run in and apply them as a deployment does. In production files that differ at the same version are refused, so they remove nothing there. Read in the code; the refusal is `1224`'s test of files changed by hand.

**What is left as it was.** Files changed by hand while the site runs are not known to be older. A save then reads every workflow from them, so one they lack is removed.
