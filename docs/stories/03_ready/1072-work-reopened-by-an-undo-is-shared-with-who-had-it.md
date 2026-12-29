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

- [ ] A test shows each fault first, committed failing.
- [ ] The reopened workspace is shared with the owner, members and groups of the one that was published, and is as open to other editors as that was. Whoever undid it owns it, as now.
- [ ] Undone by an API client, a person who had the workspace can work in it and share it.
- [ ] Somebody removed or disabled since is left out, and a group deleted since, and the undo goes through.
- [ ] Where the change held several workspaces, nobody is given what they could not open before: the story settles how, and the docs say it.
- [ ] The undo's answer and the audit log say whom it is shared with, naming nobody to a person who may not see who is in the workspace.
- [ ] A change with no workspace behind it reopens as it does now.
- [ ] It is the same from the back office, `crombolo revert` with its work reopened, here and with `--profile`.
- [ ] Tried undone by its owner, by an administrator and by an API client, with groups, and with a member deleted since.
- [ ] No operation is added, so nothing joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
