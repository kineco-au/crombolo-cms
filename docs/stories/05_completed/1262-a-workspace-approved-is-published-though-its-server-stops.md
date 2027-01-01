# 1262 — A workspace approved or sent past approval is published though its server stops in between

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1257

## Story

As someone whose workspace has its last approval, I want it published whatever becomes of the server, so that it is never left approved, unpublished and closed to everybody.

## Context

The last approval of a workspace publishes it, and so does sending one with every approval skipped. The approval is one transaction and the publish the next. A server stopped between the two leaves the request waiting with nothing left to approve:

- Approving again and sending again are refused, and so is withdrawing it: it was decided already.
- Nothing finishes it. `finishLeft` (`workspace-requests.ts`) publishes only such requests as have a time or are in a release, left by a server of 0.110.0.

An administrator's *Publish without approval* publishes it. This is so in the releases before this one too.

It is also why these two are the only publishes that `1257` doesn't make jobs: "Nothing was changed. Try again." would be wrong of them twice.

**Decided by the coordinator of the release, 2026-12-31:** a story of its own, after `1257`. The next server finishes the publish.

## Plan

1. **The next server publishes it,** as whoever sent it, as it does one with a time or in a release: `finishLeft` takes every request whose last approval was given more than two minutes before.
2. **Where the publish can no longer be made,** because Main has changed or its sender may no longer publish it, the request goes back to its sender with the reason, in the words there are for an approval that meets the same.
3. **A request that an older server set aside for *Publish without approval*** is left as it is: that publish was asked for by name and with a reason, and is asked for again.
4. **Then both take `Prefer: respond-async`** as the others do. A job whose server stopped after the approval doesn't say that nothing was changed.

## Acceptance criteria

- [x] A server is stopped between the approval and the publish, for the last approval and for a send past every approval: the next one publishes the workspace. The test fails first, on both databases. *`left-approved`, "is published by the next server", for both. Failed first on both databases.*
- [x] Where Main has changed in the meantime, the request goes back to its sender with the reason. *`left-approved`, "one Main has changed under since goes back to its sender with the reason".*
- [x] A publish that is still being made when it is looked for isn't made twice. *`left-approved`, "one that is still being published isn’t published twice".*
- [x] Both requests, asked with the header, are answered 202, and each job ends with what the request alone would have been answered. What it says of a server that stopped is true. *`left-approved`, "waited for as a job, says how it ended once that is so", for both; `approval-sent-again`.*
- [x] The back office and the command wait for both as they do for *Publish*. *The command: `change-jobs-cli`, "so do a last approval and a send past every approval". The back office: through the waiting that `change-jobs-plugin` tests; its two screens aren't tested or tried in a browser.*
- [x] The release notes name the fault, and what to do about such a workspace on 0.117. *`docs/release-notes.md`, with what to do under *Upgrading*.*

## Implementation

**The next server publishes it.** `finishLeft` runs with the scheduled publishing, each minute, and takes every request whose last approval, or whose sending past every approval, was more than two minutes ago (`leftApproved`, `left-approved.ts`, pure). It publishes it as whoever sent it. Where that can't be done, the code an approval has for the same sends it back with its reason, so no sentence is new. One set aside for *Publish without approval* by an older server is left, as decided.

**It isn't made twice.** The publish takes the locks a publish takes, and a request that is published is waiting no longer.

**As jobs.** The approval, or the sending, marks the job in its own transaction with the request it was for. So of a server that stopped:

- before that commit, the job is `failed` and nothing was changed, which is true.
- after it, the job is `finishing` until the next server has published the workspace or sent it back. Then its answer is the request as it stands (`decided`, `workspace-requests.ts`).

**Every send and approval asked for so has a job,** not only one that publishes. One that is over within a second is still answered directly, with its own status.

**A fault found on the way, and never released:** a client whose answer is lost sends the request again with its key. While only an approval that publishes had a job, one that wasn't the last had nothing to match the key. Sent again it was taken for a new one, and approved the next stage where the same person may, without their having looked at it. `approval-sent-again` failed first. No release has this, and nor has `1257` by itself: before this story neither the command nor the back office sent an approval again. A person who approves by hand a second time after a lost answer still approves the next stage, as in every release.

**The back office** waits in *Send*, sent past every approval, and in *Approve*. An approval is remembered by its request, apart from a publish of its workspace, so that both can be come back to. **The command** waits in `workspace send`, `changes send` and `approvals approve`, each with `--timeout`.

**Tests:** `left-approved`, `left-approved-decisions`, `approval-sent-again`, with cases in `change-jobs-cli` and `job-decisions`. `left-approved` failed first on both databases, for both ways.
