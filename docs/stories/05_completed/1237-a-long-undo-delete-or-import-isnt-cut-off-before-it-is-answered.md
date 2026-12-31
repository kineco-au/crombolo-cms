# 1237 — A long undo, delete or import isn't cut off before it is answered

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who undoes, deletes or imports something large, I want the site to answer when it is done, however long it takes, so that I'm not told of a failure for something that was done.

## Context

The server closes a connection on which nothing is sent for 10 seconds. Story `607` let a list of requests wait 30: a change's export, staging and preview, and the publish of a workspace. The list was kept by hand, and later requests weren't added to it.

**What was tried, 2026-12-31.** The question was whether publishing a release is cut off, as it isn't in the list. It isn't: Bun (1.4.5) stops counting once it has read a request's body, and that request has one. With its answer held back 13 seconds, only a request with no body was cut off, at about 12 seconds:

| Cut off | Used by |
|---|---|
| `GET changes/{id}/revert`, in the back office and on the remote | what an undo would do: asked before the back office offers one, and by `crombolo revert` without `--yes` |
| `POST users-file/runs/{id}/revert` and `members-file/runs/{id}/revert` | `crombolo users revert` and `crombolo members revert` on a hosted site |
| `PUT document/{id}/move-to-recycle-bin`, `POST document-version/{id}/rollback`, `DELETE recycle-bin/document` | the back office's own delete, rollback and *Empty recycle bin* |

**It happens with real pages.** A page with 20,000 below it was deleted, on Postgres. What undoing that would do took 30 seconds to work out and was cut off before, so the back office could not offer the undo. Emptying the bin of them took 9 seconds, so a somewhat fuller one is cut off. On SQLite the two took 2 and 1 seconds. After the change the same preview was answered, in 21 seconds.

**The site carries on.** A deletion whose connection had closed was done all the same: the page was in the recycle bin, and whoever deleted it had been told that it failed.

**30 seconds isn't enough either.** `1215` measured an undo of 50,000 items' order at 42 seconds on SQLite and 301 on Postgres.

## Plan

1. A failing test over a real connection, and a table of requests and who sends them.
2. A rule in place of the list: a request to one of the site's own APIs is waited for once it is found to be from somebody signed in.

## Acceptance criteria

- [x] A request to the back office's, the remote's or the content API from somebody signed in isn't cut off while it is answered, whatever it does. An hour is the most.
- [x] One from nobody signed in, a member of the site, a refused token or cookie, or a user since disabled keeps the server's own limit. So does a request for a page of the site, whoever asks.
- [x] Once it is answered, the connection has a limit again.
- [x] No list of requests has to be kept.
- [x] A deletion slower than the limit is answered, over a real connection.
- [x] The tests fail before the change, and the release notes have it.

**Commands.** None is added. **Operations.** None is added, and none does anything else than before.

## Implementation

**The failing tests first,** in `tests/answer-limits.test.ts`. The table stopped at the first request, the preview of an undo, which got no longer limit. A request from nobody signed in to preview a publish got the 30 seconds. The slow deletion ended in `ECONNRESET` with the page deleted. They pass on SQLite and Postgres.

- **The rule** is `mayWait` in `packages/server/src/answer-limits.ts`. The server answers each request to its own APIs in it, and `authenticate`, and the remote's own check, say when they have found somebody (`askedBySignedIn`). Until then, and for anyone else, nothing is changed. `change-requests.ts` and its list are gone, and so are the longer limits of a trial of packages (`1220`) and of a report that waits for the type check (`806`): both are asked for by somebody signed in.
- **Reads too.** What an undo or a publish would do is a read, and takes as long as the thing itself. Telling those from plain reads would be a list again.
- **An hour, then 30 seconds.** Bun takes no limit past 255 seconds: 260, 300 and 3,600 were each closed at 256. So the limit is lifted, and one is set again after an hour, or once it is answered. An upload that stops halfway is let go then.
- **What is left.** A proxy in front of the site has a limit of its own, and the site carries on when that closes the connection. `docs/operations.md` says what to look at. `crombolo` says that it may still be running for a publish and a staging, as before, and not for an undo or a deletion.
