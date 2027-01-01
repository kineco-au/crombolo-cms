# 1318 — A staging that a stopped server cut short is said before its workspace is published

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** 1257, 1314

## Story

As someone who publishes a workspace, I want to be told where a staging into it was cut short, so that I don't put a file live that belongs to a change nobody finished.

## Context

Found with story 1314. Staging into a workspace that is there already writes its rows in one transaction, and its media files beside it. Where the workspace holds a file for the same media item, the new file overwrites it before the transaction commits. A staging that fails puts the earlier file back. A server that is stopped there can't.

**What is left:** the workspace has the rows it had, and the new file in the earlier one's place.

- Staging the same again puts it right, as nothing of it counts as staged yet. Tried on 0.117.1 and on 0.118.0's code (`site-staging-again`).
- Where nobody does, publishing the workspace puts the new file live with the old change, and nothing says so.

**Tried on 0.117.1 and on 0.118.0's code,** on SQLite: an image was staged into a workspace, then another file for it from a second source, and the server was stopped once that file was in place. The publish was answered as any other, naming the image, and the file live was the second one.

**What can leave it,** by the code: `crombolo changes stage` from a source that hadn't been staged there, `crombolo workspace pull` and `push` between workspaces linked already, and an import into a workspace that is there.

**Since:** 0.105.0 by the code, when a change's media began to be held for its workspace (story 659). The rows have been one transaction since 0.115.0 (story 860). Story 1314 leaves it as it is.

**The other half:** a source staged again with `--keep-edits` overwrites such files after its commit instead (since 0.113.0). Stopped in between, the workspace has the new rows and the earlier file. By reading, not tried.

## Ways to mend it

| Way | What it takes |
| --- | --- |
| **A.** A note in the database, written before the first file is overwritten and deleted in the staging's own transaction, or once the last file is in place. A publish reads it and refuses, saying to stage again | Small. The person has to stage again, or discard the workspace |
| **B.** The new file is held beside the earlier one, and takes its place at the commit | The rows have to name which of the two counts, so that no file is copied after the commit. Nothing is left to say |

Proposed: A. It covers both halves with one note. It is to be chosen as the story starts, and A's words approved.

## Acceptance criteria

- [ ] A server is stopped once a file has taken another's place, before the staging commits. Publishing the workspace is refused, names it and says what to do, and nothing live has changed. With way B, the publish puts the earlier file live. The test fails first.
- [ ] The same for a source staged again with `--keep-edits`, stopped after its commit and before its last file is in place.
- [ ] Staging the same again puts it right, and the workspace can be published.
- [ ] Discarding the workspace leaves no file and no note.
- [ ] A staging that fails, or is refused, leaves nothing that stops a publish.
- [ ] A publish while a staging is under way waits for it, as now.
- [ ] `crombolo workspace publish` and `crombolo changes publish` say the same as the back office, and `crombolo health` names the workspace.
- [ ] The publish of a workspace with such a staging is in the pairs of operations.
- [ ] SQLite and Postgres.
