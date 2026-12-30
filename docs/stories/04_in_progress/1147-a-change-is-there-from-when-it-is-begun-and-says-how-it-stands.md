# 1147 — A change is there from when it is begun, and says how it stands

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who runs a site, I want what waits, what is scheduled and what is published to be one thing under one name, so that I can follow a change from when it is begun to when it is undone.

## Context

**Decided by the maintainer, 2026-12-30.** A **change** is what alters Main. It exists from when it is begun: open, scheduled, published or undone. A **workspace** is where people work on a change: its name, colour, members, comments, preview and link to another site. What is done in one step makes a change with no workspace (`1148`), and the back office lists changes (`1149`).

**Chosen, not asked:** one word, “change”, and never “changeset”. One change to a workspace, as today. No table or column is renamed, and code may go on saying workspace where it means the row.

Today `docs/changes.md` and the `changes` routes know a change only once it is published.

## Plan

**What is so today.** A workspace published alone already makes a change under the workspace's own key (`recordChange`, `packages/content/src/workspace-merge-run.ts`), and exporting it before that uses the same key (`exportWorkspace`, `change-transfer.ts`). So the identity is there from the start, and nothing new is stored. The exceptions stay, and are written down:

- **Staged as it came** from another site: published under the key it had there. Opened to work in, it is a change of its own (story `458`).
- **Linked:** each end has its own.
- **Several published together,** or a release: one change with a key of its own, which holds them all (`workspace_release.change_key`).

1. **`changeKeyOf(workspace)`** in the data package, pure, in place of the same expression in `workspaces.ts` (three times) and `change-transfer.ts` (once).
2. **`changeStateOf`,** beside it: *open*, *scheduled*, *not published* (its time was missed or it couldn't be), *published*, *undone*. For one published it is read from the run: `applied` or `reverted`.
3. **A workspace says its change:** `change: { key, state }` in the answers of the list, the workspace and its status.
4. **A change says its workspace:** `state`, and `workspace` with its key and name where the reader may open it, in `changes-api.ts` and `remote-changes.ts`. `GET changes/<id>` also answers one not published yet, to someone who may open it (`mayOpen`), and otherwise 404. One published with others answers the change that holds it.
5. **`GET changes?state=`** `open` or `scheduled` lists those the reader may open. Without it the list is as now, since older command lines read it.
6. **Commands:** `crombolo changes --state <state>`, `crombolo changes <id>` for any state, and the change's id and state in `workspace status` and `workspace list -o json`.
7. **The words** open `docs/workspaces.md` and `docs/changes.md`: which word means what, and the exceptions above.

**Tests,** the first failing first: `changes.test.ts` (one key from open to undone, alone, staged, linked, in a release; a private one is 404 to someone else), on both databases; `changes-cli.test.ts`; `mcp-tools.test.ts`.

**What may break.** Nothing at an upgrade: no migration, and only additions to answers. A new command line against a 0.117.0 site gets no `change`, and `--state` is refused in words, not answered with the plain list.

**Order and size.** M. Nothing comes before it. `1148` stands on it.

## Acceptance criteria

- [ ] A workspace's change has one id from when it is opened to after it is published and undone, given by the API and the command line. The exceptions are in `docs/changes.md`, each with a test.
- [ ] A change says its state: open, scheduled, not published, published or undone.
- [ ] `crombolo changes --state open` and `--state scheduled` list changes not published yet, and `crombolo changes <id>` shows one. Neither names or shows one the person may not open.
- [ ] `crombolo workspace status` gives the workspace's change and its state.
- [ ] `crombolo changes` with no flag, and `GET changes` without `state`, list what they list in 0.117.0, tried with the requests of its command line.
- [ ] `docs/workspaces.md` and `docs/changes.md` each say at the start what a change is and what a workspace is, and agree.
- [ ] Nothing in the supported API is renamed or taken away.
- [ ] Tested on SQLite and Postgres.
- [ ] No operation added: it reads, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes, and `bun run generate`.

## Implementation

**What a change says it touched is held to what its reader may open.** `GET changes/<id>` named every page, media item and Library item of a published change to anyone with *Content*. It now leaves out what taking the change would refuse them (`closedItems`, `workspaces.ts`), but for what they may open where it stands now. The keys an undo left as drafts and the notes on open pages follow it, and an undo they may not make says “It holds something you may not open.” in place of the names of those. The remote protocol and the command line answer from the same route. The list only counts. No count of what is left out is said: the back office has no sentence for it there, and `pages` counts them all. Tested in `recorded-change-kept-to.test.ts`, for each kind, on both databases.
