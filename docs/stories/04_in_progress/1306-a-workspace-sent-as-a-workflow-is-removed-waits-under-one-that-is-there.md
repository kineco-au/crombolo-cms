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

The moment is as long as the workspace takes to be tried out, which is longer where it holds much. The first was seen on 0.117.1 by a run; the two others by a run of this release without the mend.

## Acceptance criteria

- [ ] A workflow removed while a workspace is sent leaves nothing waiting on it: the others that cover it are asked, and where none does the send is refused, *No workflow covers this workspace: publish it instead.* (`tests/sent-as-workflows-change.test.ts`)
- [ ] One added or changed in that moment is asked as it is now
- [ ] One that was to be skipped and is gone is not a refusal; one added where every other is skipped is still asked
- [ ] Workflows turned off for the site in that moment leave nothing waiting
- [ ] Somebody who removes a workflow waits for a send that has read it, and then finds its request
- [ ] The answer says who is asked
- [ ] The same tests pass on Postgres, and `tests/definitions-raced.test.ts` on both

## Implementation

- **Test first.** Without the mend, eight of the nine cases failed; the ninth is of the read that holds the workflows, which is new.
- **Read again under a lock.** `readWorkflowsHeld` (`packages/data/src/workflow-store.ts`) reads the workflows that apply inside the send's transaction, their rows held in share, after the workspace's own row, so that a change of them waits. On SQLite one transaction is at work at a time. Two sends don't wait for each other.
- **The decision** is `sameWorkflows` (`packages/server/src/workflows-since.ts`), with a table of cases: the same workflows by key, alias and version, in any order. Where they aren't the same, nothing is written and the send is worked out again from the start, with every check. After five times it is refused: *The workflows are being changed. Try again in a moment.*
- **A skip** that named a workflow which covered the workspace the first time and no longer does is left out (`skipStillThere`). One that never did is refused as before.
- **The point** `send:worked-out` lets a test change the workflows in that moment.
- **Pairs and sequences** (`938`) gain no case: their sites have no approvals, and there is no operation of theirs to pair a send with. `tests/definitions-raced.test.ts` runs the two at once, and `tests/sent-as-workflows-change.test.ts` in each order.
- **A workflow added after a workspace was sent** is still not asked of it, by design: the request keeps to what covered it as it was sent.
