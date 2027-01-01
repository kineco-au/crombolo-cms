# 1306 — A workspace sent for approval as a workflow is removed waits under one that is there

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1097

## Story

As somebody who sends a workspace for approval, I want it to go to the workflows there are as it is sent, so that what somebody else changes in Settings in that moment doesn't leave it waiting for the wrong people.

## Context

Found by `tests/definitions-raced.test.ts` while `1097` was built. Sending worked out which workflows cover the workspace, and then wrote the request in a transaction that never asked whether they still stood. What changed the workflows decides the requests that wait as it is saved, and one written just after was missed:

- **Removed in that moment:** the workspace waited under a workflow that was gone. Its approvers still had it in their Inbox and could approve it, and whoever sent it could withdraw it.
- **Changed in that moment:** it waited on the workflow as it was before, whatever its `onChange` said.
- **Added in that moment:** the new one wasn't asked.

- **Turned off in that moment:** every waiting workspace is decided before workflows are turned off, and one sent after that and before the switch turned was left waiting. With all of them off it was in no approver's Inbox, and could still be approved by its address, or withdrawn by whoever sent it. With one of them off it was in its approvers' Inbox as before.

The moment is as long as the workspace takes to be tried out, which is longer where it holds much. The first was seen by a run on 0.117.1. The others were seen only by runs of this release without the mend, on SQLite; by the code they are in 0.106.0 and later.

## Acceptance criteria

- [x] A workflow removed while a workspace is sent leaves nothing waiting on it: the others that cover it are asked, and where none does the send is refused, *No workflow covers this workspace: publish it instead.* (`tests/sent-as-workflows-change.test.ts`)
- [x] One added or changed in that moment is asked as it is now
- [x] One that was to be skipped and is gone is not a refusal; one added where every other is skipped is still asked
- [x] Workflows turned off for the site while a workspace is being sent leave nothing waiting
- [x] A workspace sent after the waiting ones were decided, and before all workflows or the one it waits on are turned off, is to be decided too: nothing is turned off, and the refusal names it (`tests/workflows-off-as-sent.test.ts`)
- [x] Somebody who removes a workflow waits for a send that has read it, and then finds its request
- [x] The answer says who is asked
- [x] The same tests pass on Postgres, and `tests/definitions-raced.test.ts` on both

## Implementation

- **Test first.** Without the mend, eight of the nine cases of a send failed; the ninth is of the read that holds the workflows, which is new. Two of the four cases of turning off failed; the other two, of a workspace that waits on another workflow and of removing the files, held already.
- **Read again under a lock.** `readWorkflowsHeld` (`packages/data/src/workflow-store.ts`) reads the workflows that apply inside the send's transaction, their rows held in share, after the workspace's own row, so that a change of them waits. On SQLite one transaction is at work at a time. Two sends don't wait for each other.
- **The decision** is `sameWorkflows` (`packages/server/src/workflows-since.ts`), with a table of cases: the same workflows by key, alias and version, in any order. Where they aren't the same, nothing is written and the send is worked out again from the start, with every check. After five times it is refused: *The workflows are being changed. Try again in a moment.* The maintainer approved those words on 2027-01-01.
- **A skip** that named a workflow which covered the workspace the first time and no longer does is left out (`skipStillThere`). One that never did is refused as before.
- **Turning off** (`refuseSentSince`, `packages/server/src/workflows-switch.ts`) asks once more, in the transaction that turns the switch or writes the workflow's file, with the workflows held, whether anything waits. Where something does, it is refused in the words it has for a workspace nobody decided, and nothing is turned off. What was decided before that stays decided. With the files removed too, such a workspace is withdrawn by the sync, as when one workflow is removed.
- **The points** `send:worked-out` and `workflows:decided` let a test do something else in those moments.
- **Pairs and sequences** (`938`) gain no case: their sites have no approvals, and there is no operation of theirs to pair a send with. `tests/definitions-raced.test.ts` runs the two at once, and `tests/sent-as-workflows-change.test.ts` in each order.
- **A workflow added after a workspace was sent** is still not asked of it, by design: the request keeps to what covered it as it was sent.
