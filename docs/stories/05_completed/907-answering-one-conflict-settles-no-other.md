# 907 — Answering one conflict settles no other

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 902

## Story

As someone settling what a workspace and Main both changed, I want each answer to settle only what I answered, so that nobody's change is lost without my being asked.

## Context

Found by reading while building `902`, 2026-12-26; not reproduced yet. Answering one field of a page settles its other conflicting fields as the workspace has them. The back office and
`crombolo workspace resolve` send one field at a time, so Main's value of the others is dropped at the publish and nobody was asked. The maintainer asked for every bug found to be fixed in 0.116.0.

## Acceptance criteria

- [x] A test shows it first, over the API and from the command line: a page with two conflicting fields, one answered, or the story says why it isn't a fault.
- [x] A field not answered is still a conflict: it is still shown, and still stops the publish.
- [x] The same for a name, a place, access and a field in one language, for media, Library items and blueprints, and between two workspaces and with a copy on another site.
- [x] Settling asks only for the right to change what is answered (`902`).
- [x] An answer given before the upgrade stands for what it named.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

The fault held: the first test, over the API and the command line, failed for pages, Library items, media and access. `rebaseWorkspacePage` moved the page's
base to Main's latest version, so a field not answered was then compared with Main's own value, and the workspace's won.

- **What is kept.** The base still moves, since a workspace reads Main as of it. Each field still in conflict keeps what it was compared with in
  `workspace_document.kept_bases` (migration 177; `docs/data-model.md`, "A conflict left unanswered"). `staged_changes` was not used: it marks a workspace as staged.
- **Everything reads it in one place,** `workspaceMergePages`: the conflicts, the marks, *Update from Main*, the publish and an export or push.
- **What else moves or ends a base:** *Update from Main* asks for every one left, then keeps nothing. Undoing the page, discarding the workspace and
  publishing remove the row. A copy to another workspace starts a row of its own. A move or the bin is a pending change with a base of its own, untouched. A
  publish that fails is one transaction, undone whole. An import's own bases (story 439) are newer, so win, and are kept in turn.
- **Between two workspaces** the second is compared with Main once the first is published, so it is the same code. **With a copy on another site** each answer already
  settled its own conflict alone (`settlePage`).
- **A shared value whose blocks changed in different languages** isn't asked, as before; until the page is updated from Main its base is kept, so
  both sides' languages are still published. Before, answering another field dropped Main's.
- **Rights:** `mayNotChange` is asked of the fields answered only.
- **An older server** beside a new one leaves the column as it is: answering there, someone may be asked again. If it publishes the page after some
  answers were given on the new one, it settles the rest as the workspace has them, as every server did before; the release notes say to publish from the new one.
- **Found with it:** once a page's base had moved, a type that changed how a property varies by language wrote Main's value over the workspace's when read. The workspace's
  own now wins (`#workspaceView`).
- **Tests:** `tests/answers-apart.test.ts` (over the API), `tests/answers-apart-cli.test.ts` (`workspace resolve`, in a site's folder and hosted), and
  `tests/workspace-kept-to.test.ts` for rights and blueprints. The shared blocks above are from reading; no test holds them.
