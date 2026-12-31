# 1235 — A rollback asked for in Main is a change of its own, for review

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1119, 1123

## Story

As an editor, I want going back to an earlier version of a page to be a change like any other, so that it is looked at, approved and published the way everything else is, and can be undone the same way.

## Context

Decided by the maintainer, 2026-12-31, when asked whether Umbraco's version history should go as the recycle bin's own rules did. The choice was between dropping versions and keeping only the undo of a published change, or keeping them with a rollback that follows the new system. The maintainer chose to keep them: "retain it but the rollback should create a new change and workspace for review so it follows the new system."

**Why versions stay.** A change exists only once something is published. Inside a workspace the versions are the only record of what was saved, and a rollback is how someone goes back to yesterday's save. An undo takes back a whole change; a rollback takes back one item.

**Today** (`docs/workspaces.md`, "Rolling back in a workspace"; `packages/backoffice-host/plugin/workspace-rollback.js`, story `691`):

- **In a workspace** a rollback brings a whole version back as the workspace's newest, removing none, and shows first what it rolls back. `crombolo content rollback` and `media rollback` do the same with `--workspace`.
- **In Main** Umbraco's own rollback screen stays, with its words (*Restore as draft*). Since `1114` what it asks is refused in Main and the person is led to choose a workspace, where it is done.

So a rollback already reaches Main only through a publish. What is left of Umbraco's is a second screen, words about drafts that Main no longer has (`1123`), and a rollback that lands among whatever else the chosen workspace holds.

**What is proposed.** One rollback, with one screen:

- **Asked for on an item in Main,** it makes a new workspace named for the item, holding that rollback alone, and opens the item there. It is then sent, approved, scheduled and published as any workspace is, and its publish is a change that can be undone.
- **Asked for in a workspace,** it is as now.
- **The History tab in Main** lists the versions as now, and each one a publish made leads to its change.
- Umbraco's own rollback screen and its words go.

Read in the 0.118.0 code and docs and not run. The first step tries a rollback from Main in the back office and from the command line, and corrects this doc where it is wrong.

## To decide

**1. What a rollback from Main makes.**

| | Means | For | Against |
|---|---|---|---|
| **A, a new workspace named for the item** | The item is opened in it, rolled back, and can be touched up before it is sent | As the maintainer put it; a rollback often needs a link or a date put right before it goes live | One more workspace in the list for a small act |
| **B, a change with no workspace** | As *Publish…* and *Unpublish…* on a page in Main (`1118`): the change's page opens, to publish or request | Nothing to tidy away; the pattern is there | It can't be touched up, so a second change follows |
| **C, the workspace the person chooses, as now** | Nothing changes but the screen | Least work | The rollback isn't reviewed by itself |

I recommend A.

**2. Who may ask.** Whoever has *Rollback* on the item today, or whoever may change it in a workspace. I recommend *Rollback*, as now.

**3. Media.** Whether a media item's rollback, which brings its file back too, goes the same way in this story. To be read first.

The screen is the workspace's own, so no new one is drawn unless decision 1 changes it. The maintainer chooses each before the build.

## Plan

An outline. It is planned in full before it is built.

1. The trial of what happens today, from the back office, the Management API and the command line, for a page, a Library item and a media item.
2. One function decides what a rollback asked for in Main does, from who asks and what the item is, with a table of cases.
3. The back office: the item's *Rollback* action in Main opens the workspace's screen, with what rolls back shown, and its button makes the workspace (as decided in 1) and opens the item there. Umbraco's screen and *Restore as draft* go.
4. The Management API's rollback routes without a workspace do the same, and answer where the item now is.
5. `crombolo content rollback` and `media rollback` take `--new-workspace <name>`, beside `--workspace`, as `types new` does.
6. The History tab's link from a version to its change.
7. The docs (`docs/workspaces.md`, `docs/operations.md`) and the walkthrough that names a rollback.

## Acceptance criteria

- [ ] A rollback asked for on a page, a Library item and (as decided) a media item in Main makes what decision 1 says, changes nothing in Main, and says where it went; on SQLite and Postgres.
- [ ] It is sent, approved where a workflow covers it, published and undone as any other, and the publish says what it changes.
- [ ] A rollback in a workspace works as before.
- [ ] Somebody without the right is refused, in words, by the back office, the API and the command line.
- [ ] `crombolo content rollback` and `media rollback` do it with `--new-workspace`; without that or `--workspace` they say which to give.
- [ ] No screen says *draft* of a version in Main, and Umbraco's rollback screen is not offered.
- [ ] A version a publish made leads to its change from the History tab.
- [ ] A rollback from Main is in the pairs and sequences of `938`.
- [ ] The release notes have it.
