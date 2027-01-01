# 1257 — Making, publishing and undoing a change are waited for as jobs

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1098, 1260

## Story

As someone who publishes or undoes something large on a hosted site, I want to be told how it ended however long it takes, so that I never have to guess whether it is live.

## Context

**Decided by the maintainer, 2026-12-31:** a story of its own in 0.118.0. `1222` depends on it: a whole site becomes a change that is published and undone.

Read in the code, not run, but for what other stories measured:

- **Three writes are answered on their own connection:** `PUT changes/from-site`, `POST workspaces/{key}/publish` and `POST changes/{id}/revert`. The site waits up to an hour (`1237`). A proxy in front of it may not: people who host Crombolo close a connection that is silent for 60 seconds, and read a whole body before passing it on. The site carries on, and nobody hears the end.
- **How long they take:** undoing the order of 50,000 items took 42 seconds on SQLite and 301 on Postgres (`1215`).
- **What is said then:** `crombolo` says that a publish or a staging may still be going on, and how to look (`orCutOff`). It says nothing of the kind for an undo. The back office says that it failed.
- **A pull and a push are jobs already** (`remote_job`, `GET jobs/{id}`). Nothing says that one is alive between two steps, so a single step of more than 10 minutes is shown as *failed* while it still runs, and as *done* once it ends.

People who host want this in the back office as well as the command, in the same release as whole-site changes.

## Read first

| File | For |
| --- | --- |
| `packages/server/src/remote.ts`: `describe`, `run`, `pushWork`, `STALE_SECONDS` | how a job is made, run, and called failed |
| `packages/data/src/repositories/remote-jobs.ts` | the row; `transition` moves it only from the state named |
| `packages/server/src/remote-changes.ts`, `remote-workspaces.ts` | the three routes on the remote |
| `packages/server/src/changes-api.ts`, `workspaces.ts` (`mergeNow`, `mergeApproved`, `:key/publish`), `server.ts` (`changes/from-site`) | the same three at the Management API |
| `packages/content/src/workspace-merge-run.ts` | the publish's transaction, with a hook that runs last in it (`788`) |
| `packages/server/src/change-transfer.ts`: `stageSite` | which staging is one transaction, and which is several |
| `packages/server/src/answer-limits.ts` | how long the site itself waits |
| `packages/cli/src/support/work-site.ts`, `extension-jobs.ts` | `orCutOff`; following a job through a restart |
| `packages/backoffice-host/plugin/workspace-client.js`, `change-undo.js`, `workspace-review.js` | who asks in the back office |
| `docs/remote-protocol.md`, "Jobs"; `1098`, `1237`, `1215`, `964` | the contract, and what was found before |

## Plan (proposed)

**1. The fault of today first, by a failing test.** A push whose one step outlasts the limit is polled meanwhile, and must not be called failed.

- A running job says that it is alive every 10 seconds, by a timer beside the work, and is failed after 60 seconds of silence. Pulls and pushes too.
- A job begun by a server of before says nothing in between, so it keeps the 10 minutes: the row says which it is. Otherwise an upgrade under way would fail an old server's push after a minute.

**2. Asking for a job.** `Prefer: respond-async` on any of the three writes, on the remote and at the Management API.

- What can be refused before the work starts is answered as now: rights, a wrong name, a file cut short. For `from-site` the job begins once the file is received and its hash is right.
- Then 202 with the job, `Location: changes/jobs/{id}` and `Preference-Applied: respond-async`.
- Without the header, nothing changes.
- **The client names the job,** by a key of its own in `Crombolo-Job`. A connection may close before the 202 arrives: the same request sent again with that key is answered with the job there is, and starts nothing. The key is taken only from the same person and for the same request.

**3. Reading it.** `GET changes/jobs/{id}`, in the shape of `jobs/{id}`: `id`, `kind` (`stage`, `publish`, `undo`), `state`, `stage`, `progress`, `pollAfter`, `requestedBy`, `createdAt`, `problem`.

- Once it ends it has `answer`: `{ status, body }`, which is what the request would have been answered. The client reads it with the code it has for that answer, refusals and questions included. Such an ending is `refused`, not `failed`.
- The person who started it reads it, and nobody else: 404. The answer names pages.
- Kept a day after it ends.
- A row in the database, so every server answers. While servers of two versions run, the old one answers 404: the client asks on for a minute before it believes it.

**4. "Failed" is never said of what is live.**

- The last thing in the work's own transaction marks the job as having happened, **only while its row still says `running`**. Where another server has called it failed, nothing is marked and the work is rolled back.
- So a job marked is `done` whatever became of its server, and one that is failed changed nothing. What follows the commit is finished by the next server (`1098`); the job says so in `stage` until it is.
- A publish or an undo is one transaction. **To check first:** a staging into a new workspace may be several (`615`). There the mark goes with the last, and one that stopped before says that its workspace is part filled, or takes it away.
- A server stopped after the commit loses the answer. The job is `done` with the change's key, and the client reads the change.

**5. SQLite.** To measure before building on it: its statements hold the server's one thread, so a long publish may leave neither the timer nor a poll any time to run. A poll that isn't answered is a silent connection again, and a minute without the timer looks like a stop.

- One server has the database, so whether a job lives is asked of the process that runs it, not of the row's age.
- Where the measurement shows it, the work gives way every so often, as some of it does now (`giveWay` in `documents.ts`).
- The timer's write lands in the work's own open transaction there, and is undone with it. Nothing may rest on it.

**6. The command.** `workspace publish`, `changes stage` and `revert` on a hosted site ask for a job wherever the site offers it, poll it and show its stage. Nobody chooses it.

- Its end is told as today, with the same output and exit codes.
- A poll that gets no answer is asked again, through a restart of the site too.
- After 30 minutes without an end (`--timeout`, as for an extension's install) or on Ctrl-C it says that the work goes on there, and which command shows it.
- **`crombolo jobs list` and `jobs show <id>` have these too,** with `--profile`, for whoever started them. `jobs retry` and `jobs drop` refuse them in words: doing it again is the command itself.
- In the site's own folder nothing is waited for over a connection, so there is no job.

**7. The back office.** The same screens, with no new control, so no board is proposed. The button that was pressed goes on waiting, as it does now, and the dialog of an undo stays open.

- After 10 seconds a line says so (below). The page may be left: the work goes on. Returning to the change, or loading the page again, shows its state, and the line while it lasts.
- If the connection goes, the line says that the site is being asked again. It never says that it failed where nobody knows.
- One that ended while the person was elsewhere is told by the notification there is for a publish.

**Words, for the maintainer to approve:**

- "Still publishing. You can leave this page: it goes on." and "Still undoing. You can leave this page: it goes on."
- "The connection was lost. Asking the site how it went…"
- "The server stopped before this finished. Nothing was changed. Try again."
- The command: "It is still going on at <site>. See how it went: crombolo jobs show <id>"

**8. Older and newer.** A capability, `change-jobs`.

| Client | Site | What happens |
| --- | --- | --- |
| Before 0.118 | 0.118 | It doesn't ask, and is answered as today |
| 0.118 | without `change-jobs` | It waits on the connection as today. Cut off, it says that the work may still be going on and how to look, for an undo too |

A host that passes requests on lets `Prefer`, `Crombolo-Job` and `changes/jobs/*` through. `docs/remote-protocol.md` says so.

## Ruled out

- **The queue of background jobs** (`jobs`, `crombolo jobs`). It runs a job on any server, again where it fails, with 64 KB of input. A publish is a person's, isn't tried twice, and its file is on the server that took it. Only the command that shows them is shared.
- **Sending something now and then on the open connection.** A host that reads a whole answer before passing it on still sees silence, and a closed connection still loses the answer.
- **A longer limit.** The proxy is not ours.
- **Taking the change's key in the list of changes as the only proof.** It serves a publish of one workspace, whose key is known before. It serves neither an undo nor a staging, and says nothing of a job that is about to commit.

## To be decided

1. **Publishing a release** (`releases/{key}/publish`) and applying a change's file (`PUT changes`) wait in the same way. Proposed: both take the header in this story, as the publish and the staging they are.
2. **Where a person looks at a job:** in `crombolo jobs`, as above (proposed), or with a command of its own, `crombolo changes jobs`.
3. **Whether an administrator sees everybody's:** that there is one, who started it and how it ended, without its answer. Proposed: no, only whoever started it.
4. **The words above.**

## Acceptance criteria

- [x] A push with one step longer than the limit is never shown as failed while it runs. The test fails first. *`remote`: "one whose step takes longer than a job may be silent is never shown as failed". Failed first.*
- [x] Each of the writes, asked with the header, is answered 202 within 5 seconds of its last byte, and its job ends with what the request alone would have been answered, a refusal and a question included. *`change-jobs`, `change-jobs-cli`, `site-staging`; the page pairs and kept sequences with every change as a job.*
- [x] Without the header each is answered as before. *`change-jobs`, and the statements of a publish and an undo compared with those before: the same in the same order, but for `returning` on one delete and a second read of the types' state after the commit (`1260`).*
- [x] The job is read from a second server, on Postgres; by whoever started it, and nobody else. *`change-jobs`, "another server of the site shows it, and to nobody else".*
- [x] A server stopped at each stop point of a publish and an undo: the job is `done` where the change is in Main, and `failed` within a minute, with nothing changed, where it isn't. The same for a staging, as decided in step 4. *`change-jobs-stopped` and `staging-stopped`, on both databases, alone and beside another server.*
- [x] A job called failed while its server was only slow doesn't commit. *`change-jobs`, "called failed while its server was only slow, it changes nothing".*
- [x] The same request sent twice with one key does its work once. *`change-jobs`, two cases.*
- [x] On SQLite, a poll is answered within 5 seconds while the undo of `1215` with 50,000 items runs. *50,000 items on a database file: the longest poll took 37 ms in the publish (12.8 s) and 46 ms in the undo (110.7 s). In memory a poll waits.*
- [x] Behind a proxy that closes after 60 silent seconds and reads bodies whole, the command and the back office each say how a longer publish and undo ended. *The command: `change-jobs-cli`, behind a proxy that reads bodies whole and gives up after 2.5 seconds, not 60. The back office: `change-jobs-plugin`, by its waiting alone; not tried in a browser.*
- [x] The command goes on through a poll that isn't answered and a restart. `crombolo jobs show` shows the job; `retry` and `drop` refuse it. *`change-jobs-cli`.*
- [x] Against a site without `change-jobs`, an undo that is cut off says that it may still be going on. *`change-jobs-cli`.*
- [x] A migration for what the row gains, with its undo in every rewind. *189; `migrations` and `upgrade-from-release` on both databases.*
- [x] `docs/remote-protocol.md`, `docs/operations.md`, the guides, the command reference and the release notes say it.

**The pairs of `938`:** no operation is added, and none does anything else than before. The kept sequences are run once with every publish and undo asked for as a job, on both databases, to show it.

## Implementation

What a client may ask and is answered is in `docs/remote-protocol.md`, "Jobs for changes". This is how it is built, and what the plan left open.

**A job** (`change-jobs.ts`; what it decides is in `job-decisions.ts`). A request that asks for one is run with a `ChangeWork` around it (`packages/data/src/change-work.ts`), which the work itself tells two things:

- `workBegins()`, once all that can be refused at once has been. The row is written there, and the 202 goes out. A request refused before it, or with nothing to wait for, is answered as it always was.
- `workHappened(tx, made)`, last in the work's own transaction. It marks the row only while that says `running`, and throws where it doesn't, so the work is rolled back.

**Which requests.** The three of the story, publishing a release and applying a change's file as decided, and two more that are the same work: several workspaces published at once (`workspaces/publish`) and publishing without approval. A publish for a later time is answered at once, as it does nothing long.

**Whether a job lives** is judged when it is looked at, by any server: from the row's last sign of life, and first by whether this very process has it in hand. Nothing sweeps for silent ones.

**A staging was several transactions** where it made a workspace, and so was an undo made in one. A server stopped between them left an open workspace with a part of the change, job or no job. Now its opening is noted in the journal of `1097` (`filling-workspaces.ts`, kind `filling-workspace`), and the next server takes the workspace away. The job's mark goes with the last transaction, which takes the note away. Shown failing first by `staging-stopped`.

**SQLite, measured before building:** the undo of 50,000 items took 108 seconds there and the publish 14, and in all of it no timer ran and no request was answered. So a job's work lets go of the thread between two statements once it has held it for 200 ms (`giving-way.ts`), in the SQLite driver alone.

- **The queue of `1263` does the holding** (`connection-queue.ts`): every statement of another chain waits in the driver from a transaction's `BEGIN` to its `COMMIT`, giving way or not. This story adds the turn itself, each 200 ms of a job's own statements and before its `BEGIN`; being told that one waits, by that queue; the look, whose statements go to its own connection before any queue is asked; and a database that closes once what looks left is written. Between two transactions of a job nobody is held.
- Nobody gets at its connection then. Every statement, another job's too, waits until the work has ended: it neither reads half of it nor is undone with it.
- A look at a job reads on a read-only connection of its own (`looking.ts`; `docs/data-model.md`, "Looking on"). At first its whole request, sign-in included, was let through on the shared one. That could have put a token's last use inside the publish and lost it with a rollback, and a look was still held where another statement waited before it in the query builder: up to 56 seconds with 50,000 items.
- **A beat may wait behind a long transaction,** and says when it was asked, by the server's clock, as the beats of imports and background jobs do. So each is asked though one still waits, as theirs are; none takes a job back to an earlier time; and the last statement of the work's transaction is a beat too. Another server that looks as that commits finds the job alive. Before this it called the running job done, without its answer, seen on SQLite (`change-jobs`, "whose beats were all held").
- **The beats of tests are whole seconds.** The tests, and the random stops (`test:stops`), had a server beat every half second. `beat_seconds` is a whole number, and Postgres kept 0 for it, so there every job looked silent at once. The Postgres runs of `test:stops` before this never tried a server that is alive and quiet between two beats. A server beats every 10 seconds, so no site is affected. They beat every second now, and `change-jobs`, "whose server is alive, and quiet for longer than a beat", asks it of both databases.
- **A job may end with nothing said,** as a request answered 500 with no body does. The command then broke on the empty answer (*null is not an object*) instead of saying *The job failed*, seen on Postgres in the test of a proxy that gives up. What that publish failed with isn't known: it was only in the server's log, which a test run doesn't keep. It says so now, and any other empty answer is read as an empty one (`change-jobs-cli`). The back office did already.
- A request sent again with its key looks for its job in the same way, and is given it however far that has got.
- A request that waits so isn't cut off at the server's idle limit, whoever it is from.
- Work that isn't waited for as a job never lets go, and sends the statements that it did.
- What a request sees in memory meanwhile is the state from before. The version of the types was the one thing that wasn't, which is `1260`.

**A server that is told to stop** waits for the changes it has in hand.

**The command** (`packages/cli/src/support/change-jobs.ts`) sends the request again with its key where the connection closed before the answer, and asks on for a minute where a server knows of no such job. `jobs list` on a hosted site has your own changes first, and shows them also to somebody who may not see the background jobs.

**The back office** (`change-jobs.js`). *Publish* of a workspace, a change and a release, *Publish without approval* and *Undo* wait in the same way. What was begun is remembered in the tab until it ends, by the workspace or the change, so its page finds it again after a reload.

**Still answered on the connection:** a workspace sent with every approval skipped (`workspaces/{key}/send`), and the last approval of one, which publishes it (`approvals/workspace/{key}/approve`). The approval is committed before the publish begins, so a job that said "Nothing was changed. Try again." of a server stopped in between would be wrong. Both are `1262`, with the mend.

**How long the locks are held is worked out, not measured.** A large publish or undo keeps its locks from the beginning of its transaction to the end, for as long as the timings in the criteria below say, and the bound of two minutes stays. The measurement, for 250, 1,000 and 4,000 pages on both databases, runs with the whole suites at the end of the release.

***Publish without approval* is a job,** and had the same fault where a request was waiting: its approvals were set aside in a transaction of their own, before the publish. Stopped in between, nobody could approve the request or withdraw it, and trying again published it without a record of who had gone past whom. All of that is now written in the publish's own transaction, under the request's lock. Shown failing first by `change-jobs-stopped`.

**Tests:** `change-jobs`, `change-jobs-look`, `looking`, `change-jobs-stopped`, `change-jobs-cli`, `change-jobs-plugin`, `job-decisions`, `giving-way`, `staging-stopped`, with cases in `site-staging`, `remote`, `large-change`. Any other test runs with its publishes, undos and stagings as jobs where `CROMBOLO_CHANGES_AS_JOBS` is set.
