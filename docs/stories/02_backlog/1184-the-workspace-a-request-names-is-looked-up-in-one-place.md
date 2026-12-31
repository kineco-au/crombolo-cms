# 1184 — The workspace a request names is looked up in one place

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1091, 1196

## Story

As an approver, I want to see the history of a page I can see, so that I can judge what I am asked to approve.

## Context

Item 13 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). An approver's *History* tab says there is no such workspace.

**Read in the code 2026-12-31, nothing run. The premise holds.** A request names a workspace in the `Crombolo-Workspace` header, and it is looked up in more than six places:

| Where | For | Who it lets in |
|---|---|---|
| `createWorkspaceScope`, `workspaces.ts` | Pages, media, Library, types | Members; whoever decides on its request, to read |
| `inWorkspaceNamed`, `server.ts` | History and comparison, media history, the recycle bin, environment values, the search preview | **Members alone** |
| `namedWorkspace`, `remote.ts` | The remote protocol, so `--workspace` with `--profile` | **Members alone** |
| `workspaceAsked`, `command-place.ts` | `--workspace` in a folder, and content commands; by name or key | Members |
| `workspaceNamed`, `page-comments.ts` | Comments | Members, approvers, and those told |
| `developer-tools.ts` | The page inspector | Whoever may preview it |
| `workspaceOf`, `workspaces.ts` | `/workspaces/{key}` | Members, and approvers and those told where the route says so |
| `approvedHere` in `server.ts`, `middleware-api.ts` | Whether a workflow covers an act; middleware | By key |

They differ in what they check after that too: whether it was published, waits for approval, holds definitions left behind, or is brought up to date with Main's types first. The second and the third don't look for definitions left behind; the first does.

An approver is somebody who decides on a request that waits, or that they sent back (`decidesOn`). Since `1138` somebody can also be asked to publish a workspace they aren't in (`isTold`).

**So today** an approver opens the page, its media and its comments, and is told on the *History* tab that there is no such workspace.

## What it waits for

`1091`, which has each route say what it asks and touches the same tables, and `1196`, which moves code in `workspaces.ts`. `1200` stands on this one. Step 1 is firm.

## To decide

**What somebody who is asked to approve or publish may read in the workspace.** Writing is for members, whichever is chosen.

| | Means | For | Against |
|---|---|---|---|
| **A, what they are asked to judge** (recommended) | Of pages, media and Library items they may open: the item, its history, a comparison, the search preview, the comments, what the workspace put in the bin. The same from the command line, with `--workspace`. Not environment values or the page inspector | An approver can see what changed, which is what they are asked. What they may not open in Main stays closed | One more kind of reader to keep right in each route |
| B, the *History* tab alone | History and comparison in the back office | The least that mends the complaint | `crombolo content history --workspace` says there is no such workspace to the same person |
| C, all a member reads | An approver reads as a member does | One rule | Environment values can hold what an approver has no need to see |

It ends as their part does: when the request is decided or withdrawn, they are as anybody else.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The table as a test,** `tests/workspace-asked-for.test.ts`: each place above, as a member, an approver, one asked to publish, an administrator who isn't a member, and somebody else; for a workspace that is open, sent, approved, published, and that has definitions left behind. It holds what is answered today, before anything moves. The approver's *History* fails.
2. **`mayInWorkspace(workspace, person, asks)`** in `packages/server/src/workspace-asked.ts`: pure. `asks` is `read`, `judge` or `change`; `judge` is `read` that is open to whoever decides or was told. It answers yes or the refusal, with one wording for each.
3. **`workspaceAskedFor(request, person, asks)`** there reads the header, the key or the name, and asks 2. It checks what every place should: published, sent, taken whole, definitions left behind. Then it brings the types up to date for whoever will run something in it.
4. **The places move over,** a commit each: `inWorkspaceNamed` and `namedWorkspace` first, as they mend the complaint; then `createWorkspaceScope`, `command-place.ts`, comments, the inspector, `workspaceOf` and the rest.
5. **Each route's `asks`,** from `1091`, says which of the three it is. The routes that judge are the ones decided above, and are listed in the test.
6. A test over the source: nothing else reads the header.

**What may break.** This decides who gets in. Step 1's table is reviewed before anything moves, and a cell that changes is named in the commit. An extension that answers on a workspace's site is let in by its own proof (`vouchedWorkspaceOf`), and that stays.

## Acceptance criteria

- [ ] Every route finds its workspace through one function, and a test fails where another reads the header.
- [ ] An approver, and somebody asked to publish, who aren't members read what is decided above of the items they may open in Main, and nothing else of the workspace. They change nothing. The test failed first.
- [ ] It ends when the request does.
- [ ] Nobody else reads a workspace they couldn't before: the table from before the change is the test.
- [ ] `crombolo content history --workspace` answers the same for the same person, in a folder and with `--profile`.
- [ ] A workspace that is published, sent or has definitions left behind is refused with one wording everywhere.
- [ ] SQLite and Postgres. No migration.
- [ ] No new command and no operation added: the pairs and sequences of `938` try operations, and who may ask is `1034`'s, which has the approver as one of its kinds of person.
- [ ] `docs/permissions.md` and `docs/workspaces.md` say what an approver reads. Release notes, with what people would notice.

**Design.** None: the *History* tab is there.

**Size:** M, right.
