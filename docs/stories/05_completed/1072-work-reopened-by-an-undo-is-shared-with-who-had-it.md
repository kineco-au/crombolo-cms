# 1072 — Work reopened by an undo is shared with who had it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor whose published work was undone, I want to find it in the workspace it is reopened in, so that I can carry on with it without asking whoever undid it.

## Context

Reported by people who host Crombolo, 2026-12-30, on 0.116.0: a workspace with two members was published and undone, and the one reopened had none. Confirmed in the code; not yet reproduced here.

An undo in Main can reopen the work of the change in a new workspace (`reopen` in `packages/server/src/changes-api.ts`, `reopenedInWorkspace` in `change-undo.ts`). It is made with an owner, whoever pressed undo, and nothing else of the workspace that was published: not its owner, members, groups or who may see it.

- Undone by an administrator, the people whose work it is are told *There is no such workspace.*
- Undone by an API client, it belongs to a client that nobody signs in as. An administrator can only publish or discard it.

A change can hold several workspaces published together. Sharing what is reopened with the people of all of them would show some of them work that was never shared with them.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] The reopened workspace is shared with the owner, members and groups of the one that was published, and is as open to other editors as that was. Whoever undid it owns it, as now.
- [x] Undone by an API client, a person who had the workspace can work in it and share it.
- [x] Somebody removed or disabled since is left out, and a group deleted since, and the undo goes through.
- [x] Where the change held several workspaces, nobody is given what they could not open before: the story settles how, and the docs say it.
- [x] The undo's answer and the audit log say whom it is shared with, naming nobody to a person who may not see who is in the workspace.
- [x] A change with no workspace behind it reopens as it does now.
- [x] It is the same from the back office, `crombolo revert` with its work reopened, here and with `--profile`.
- [x] Tried undone by its owner, by an administrator and by an API client, with groups, and with a member deleted since.
- [x] No operation is added, so nothing joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

`shareReopened` (`packages/server/src/reopened-for.ts`) runs in the undo's own transaction, once `undoInWorkspace` has made the workspace. `publishedWith` (`packages/data/src/repositories/workspaces.ts`) says which workspaces the change published.

- **Shown first.** All ten tests of `tests/reopened-is-shared.test.ts` failed: the reopened workspace had no members, no groups and no openness, an API client owned what it undid, and the answer had no `shared`.
- **One workspace.** Its owner, members, groups and `visibility` are carried over, and whether others are told of it. Deleted people and groups have no record, so they fall out by themselves. A disabled person is left out.
- **Several published together.** A person is in the reopened one if they were in every one, by themselves or through a group; a group if it was in every one; open to editors only if every one was. This gives nobody work they couldn't open, and still reaches the people who had all of it. Where nobody did, it stays with whoever undid it and the answer says so.
- **Which they were.** The release holds its workspaces for good. A change of one bears its name or key. For several published together the events of each publish name the change; they are cleared away in time, so what they give is held against the change's name, and anything short of all of them counts as not known: it is shared with nobody, and that is said. No migration was made for it.
- **An API client.** The owner is the first of these who isn't an API client: an owner of those published, somebody else who was in all of them, somebody in a group of them all. The client is made a member, so a pipeline that undoes and carries on still can. Where there is nobody, or the workspaces can't be told, it stays the client's, and the answer says so.
- **What is said.** `shared` in the answer has a sentence for each. Whoever reads it is in the reopened workspace, whose members they may see. The audit log has a `Share` entry for each, people by key, and `Reassign` where it was given an owner.
- **The same everywhere.** The back office, `crombolo revert` here and with `--profile` all go through this one route. `tests/change-undo-cli.test.ts` tries both of the command's ways. The back office's Changes view doesn't offer to reopen the work, so nothing changes on its screen.
- **938.** No operation is added and none does anything else to content: who has a workspace is in no rule of the pairs and sequences.

**Taken out by `1119`, 2026-12-31,** as the maintainer decided: an undo is a change to publish, and undoing that undo brings the work back, so nothing reopens it.
