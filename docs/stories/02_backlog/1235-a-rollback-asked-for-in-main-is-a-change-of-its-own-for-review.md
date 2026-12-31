# 1235 — A rollback asked for in Main is a change of its own, for review

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1119, 1123

## Story

As an editor, I want going back to an earlier version of a page to be a change like any other, so that it is looked at, approved and published the way everything else is, and can be undone the same way.

## Context

Decided by the maintainer, 2026-12-31, when asked whether Umbraco's version history should go as the recycle bin's own rules did: "retain it but the rollback should create a new change and workspace for review so it follows the new system."

**Why versions stay.** A change exists only once something is published. Inside a workspace the versions are the only record of what was saved, and a rollback is how someone goes back to yesterday's save. An undo takes back a whole change; a rollback takes back one item.

**What a rollback asked for in Main does today.** Traced in the 0.118.0 code, 2026-12-31, and not run:

1. **There are two ways to ask.** *Rollback* in the item's menu opens Umbraco's own dialog, as `workspaces.js` keeps it for Main (`UMBRACO_ROLLBACKS`), for a page and a Library item. The *History* tab has *Restore … as draft* for those and *Restore* for media.
2. **Nothing is changed in Main.** Each sends its request, and `main-ask-model.js` holds it back (`heldWrite` knows the three addresses).
3. **The person is asked where.** The *Edit in workspace* dialog lists the workspaces the item can go in, and *New workspace*.
4. ***New workspace* opens one named after the item,** and the request is sent there. An existing one takes it among whatever else it holds.
5. **The tab moves to that workspace.** The rollback is its newest version of the item. If it was refused, a workspace made for it is discarded.

So *New workspace* already does most of what was asked. **What is left:**

- Being asked where, and the choice to put it among other work.
- Umbraco's dialog in Main, beside the workspace's own (`workspace-rollback.js`), which shows more: whose version each is, and what Main has changed since.
- The words. The History tab still says *Draft*, *Restore as draft* and "Nothing is published" in Main (`historyWords`, `history-model.js`), where there are no drafts.
- For a Library item restored from the History tab, the asking takes it for a page (`known` in `main-ask.js`), so its name isn't found and the workspace is called *New workspace*.

**What is there already, and was in this story:**

- **The command.** `crombolo content rollback <page> <version> --workspace "Undo terms" --new` makes the workspace and rolls back in it (`1120`). `media rollback` is the same.
- **The link from a version to its change:** *See the change*, in the History of a page, a media item and a Library item (`1149`).
- **Media,** whose rollback goes the same way.
- **Without a workspace** the Management API's rollback is a write to Main, which `1119` refuses in words.

## What it waits for

`1119` and `1123`. `1123` takes out the rules for a draft in Main, and may take the words with it, so the back office's part is read again once it is in. The trial in step 1 can be done now.

## To decide

**1. What a rollback asked for in Main makes.** The first doc said that a change with no workspace can't be touched up. It can: *Edit in workspace* on its page makes it a workspace (`1148`).

| | Means | For | Against |
|---|---|---|---|
| **A, a change with no workspace** | *Roll back* makes the change and opens its page, with *Scheduling*: publish it, give it a time or send it for approval. *Edit in workspace* there, to put a link or a date right first | What *Unpublish…*, a restore from the recycle bin and an undo do. It is reviewed by itself, and no workspace is left behind | One step more for someone who wants to edit it first |
| **B, a new workspace named for the item** | The item is opened in it, rolled back | Nearest to the maintainer's words. Editing comes first | A workspace in the list for each small act |
| **C, asked where, as now** | The dialog, with *New workspace* | Least work | It may land among other work and isn't reviewed by itself |

I recommend A: it is a change of its own, for review, and becomes a workspace when somebody wants one.

**2. Which screen asks for it.**

| | Means | For | Against |
|---|---|---|---|
| **A, the History tab, and the menu's *Rollback* opens the workspace's screen in Main too** | Umbraco's dialog goes. Both do the same | One way it looks everywhere | Two ways in, as today |
| **B, the History tab alone** | *Rollback* leaves the menu | One way in | People look for it in the menu |

I recommend A.

**Settled:** whoever has *Rollback* on the item may ask, as now. Publishing it asks what any publish asks.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The trial,** now: a rollback asked for in Main from the menu and from the History tab, for a page, a Library item and a media item, and by the API and the command. This doc is corrected where it is wrong.
2. **Read `main-ask-model.js`, `history-model.js` and `publishing.ts` again** once `1119` and `1123` are in.
3. **The server.** The two rollback routes of the back office (`history/content/versions/{id}/rollback`, `media-history/…/rollback`) take `asChange`, as `unpublish` does since `1118`, and do it with `inOneStep` (`packages/server/src/change-only.ts`). What a rollback asked for in Main does is a function of who asks, the item and the version (made, refused with why, or nothing to change), tried with a table. The change is named *Roll back <name>*. One that changes nothing leaves none.
4. **The Management API's own rollback** without a workspace stays refused, as every write to Main is.
5. **The back office.** `CromboloWorkspaceRollbackAction` loses its condition and works in Main. Umbraco's two actions are excluded. The dialog and the History tab send `asChange` in Main and open the change's page. The three addresses leave `main-ask-model.js`, and `tests/main-ask.test.ts` with them.
6. **The words.** `historyWords` has one set: *Current*, *Restore*. *Draft* goes.
7. **The command** is as it is. Its help names `--new`.
8. **The docs:** `docs/workspaces.md`, "Rolling back in a workspace", `docs/changes.md`, the walkthroughs that name a rollback in both languages, `bun run generate`.

**What is risky.** The plan of a rollback is worked out against Main, and Main may change before the change is published. That is a conflict, asked about as any is; a test has one.

**The first failing test:** `tests/rollback-as-change.test.ts`, a page rolled back in Main with `asChange`, which Main doesn't show until the change is published.

## Acceptance criteria

- [ ] A rollback asked for on a page, a Library item and a media item in Main makes a change with no workspace that holds it alone, changes nothing in Main, and opens the change's page; on SQLite and Postgres.
- [ ] It is sent, approved where a workflow covers it, published and undone as any other, and *Edit in workspace* makes it a workspace.
- [ ] One language, or chosen fields, can be rolled back from the History tab in Main as now.
- [ ] A rollback that changes nothing, or is refused, leaves no change behind.
- [ ] The list a rollback is chosen from shows a publish once. Seen on 2027-01-01 by the browser suite: a publish writes the save and then the publish, two versions, and a Library item's History and the Rollback dialog list both, with the same time, person and “Main” and nothing to tell them apart, where a page's History tab folds them into one. From `1119` every change to Main is such a publish.
- [ ] A rollback in a workspace works as before.
- [ ] Somebody without *Rollback* is refused, in words, by the back office, the API and the command line.
- [ ] No screen says *draft* of a version, and Umbraco's rollback dialog is not offered.
- [ ] No command is added: `crombolo content rollback` and `media rollback` do it with `--workspace <name> --new`, and without a workspace they say so.
- [ ] A rollback made as a change joins the pairs and sequences of `938`, in `tests/operation-one-step.test.ts`.
- [ ] There is no migration. The docs and release notes have it.

## Design

A design board is drawn and approved before the build:

- the rollback dialog in Main, for a page and a Library item;
- the History tab in Main without drafts, for a page and a media item, with the line for *Public access* (`1232`);
- the change's page for a rollback.

## Size

S to M, less than the M written: most of it is there.
