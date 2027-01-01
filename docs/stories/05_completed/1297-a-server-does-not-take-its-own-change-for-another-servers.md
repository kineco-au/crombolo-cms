# 1297 — A server doesn't take its own change for another server's

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who changes a site twice in quick succession, I want the second change taken, so that I'm not told the site is being updated when nobody but me is changing it.

## Context

Met once on 2027-01-01, in a Postgres run of `tests/definitions-there-cli.test.ts` on a busy machine: `crombolo workflows remove`, soon after another change to the same server, was refused with "This site is being updated, so nothing was changed. Try again shortly." It passed when run again. Nothing is lost: the change is refused whole, and is taken a moment later.

**Cause, shown by a test.** `createSchemaFollower` (`packages/server/src/schema-follow.ts`, from `1066`) looks every second or two for definitions another server has raised:

1. `follow` copies the state this server is at, then reads the database's.
2. Where this server raises the definitions itself between the two, the copy is older than what it reads. It takes its own change for another server's.
3. `mark` then holds this server's files back until `bring` has found them in step, which it does under the lock that changes take. A change that has the lock first is refused.

So the read has to start before the server's own change and be answered after it. That can happen when the read waits for a free connection: a server has five on Postgres unless it is set otherwise. That this is what happened in the run above is not proved: the words and the timing fit, and that is all.

**What was tried** (`tests/own-change-taken-for-anothers.test.ts`, SQLite and Postgres):

- 25 changes in a row by publishing a workspace, and 25 by the route for the site's own settings, while the server looked for others' without a pause: all taken.
- One change made while such a read waits, and a second straight after it: the second is refused on both databases, in the words above.

**Since 0.117.0,** which brought `1066`. 0.117.1 has the same code.

## Plan

1. In `follow`, once the database has been read, ask again whether this server is still behind what was read. Where it has got there itself, nothing moves and nothing is held back.
2. The test that fails passes, and `tests/definitions-on-every-server.test.ts` still does: another server's change is taken up as before.

## Implementation

- **`stillBehind`** (`packages/server/src/still-behind.ts`) decides, from where the server was as it began to read, where it is since, and how far the database was read to go. `follow` asks it once the database is read; where the answer is no, it moves nothing and holds nothing back.
- **Where the server went to an earlier version meanwhile,** as a replace takes it, the read is from before that and says nothing: the next look decides.
- **Since `1260`** a server is at the version it raises only once that has committed, and `compareStates` knows one that has committed and isn't yet said. The table of cases has that one too.
- **A `crombolo` command, and the pairs of `938`:** none, as no operation is added or changed.

## Acceptance criteria

- [x] A change made while the server is looking for others' doesn't hold back the next, on SQLite and Postgres.
- [x] A change that another server made is still taken up, its files too.
- [x] No command or operation is added, so nothing joins the pairs of `938`.
- [x] The release notes say it, under *Fixed*, with the releases it was in.
