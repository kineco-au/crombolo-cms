# 1119 — Main takes changes only from a workspace that is published

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1114, 1120, 1121, 1122, 1126

## Story

As someone who runs a site, I want the server itself to refuse a change made straight to Main, so that no API client, extension or old script can do what the back office no longer offers.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

`mainWorkspaceOnly` (`CROMBOLO_MAIN_WORKSPACE_ONLY`) is this rule as a setting today, read in `workspaces.ts`, `command-place.ts`, `node-operations.ts`, `bundle-install.ts`, `import-staging.ts` and `server.ts`. It becomes how every site works, and the setting goes.

**Decided by the maintainer, 2026-12-30:** an administrator's undo of a published change goes through a workspace as everyone's does. Today theirs is done in Main at once (`docs/changes.md`, “Reverted in a workspace”, story 833). *Undo* makes the workspace *Undo <name>* and opens its *Scheduling*; where a workflow covers it, an administrator publishes it without approval, with a reason.

**To be listed before anything is changed:** everything the setting lets through to Main today that is not a workspace being published, such as the undo of a published change, a restore, an upgrade's own steps, a bundle installed and a change taken from another site. Each stays as it is there. One that looks wrong is put to the maintainer, not changed here.

## Acceptance criteria

- [ ] A table in `docs/workspaces.md` says what may write to Main: a workspace published, and each thing listed above, with why.
- [ ] An administrator's undo makes the workspace *Undo <name>* and changes nothing in Main until it is published, from the back office and from `crombolo revert`. The undo at once is gone, with `inWorkspace`.
- [ ] Every other write to Main of what a workspace can hold is refused by the server, from the back office's API, the management API and an extension, with a sentence that says to make the change in a workspace. It is not a 500.
- [ ] `tests/writers-to-main.test.ts` holds the code to that table, and fails for a writer that isn't in it.
- [ ] `mainWorkspaceOnly` and `CROMBOLO_MAIN_WORKSPACE_ONLY` are gone from the code and the settings reference. A site that still sets it starts, and says once in its log that the setting does nothing now.
- [ ] The `save-draft` of the publishing request in Main is refused the same way (`packages/server/src/publishing.ts`).
- [ ] What no workspace holds is written to Main as before.
- [ ] A server of 0.117.0 beside one of 0.118.0 during an upgrade: what the older one writes to Main is said in the story, with what an operator must do, and the `beside` jobs pass.
- [ ] Tested on SQLite and Postgres.
- [ ] No new `crombolo` command: it refuses, and the commands are `1120`'s. No operation added: those that were done in Main are moved in `1124`.
- [ ] Release notes, and `bun run generate`.
