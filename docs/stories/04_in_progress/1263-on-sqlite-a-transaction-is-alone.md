# 1263 — On SQLite, a transaction is alone: no other request’s statement runs inside it

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who works on a site beside others, I want what the site tells me is done to stay done, so that what somebody else tries out or is refused doesn’t take it back.

## Context

SQLite has one connection. A transaction on it was kept from another transaction, but not from a single statement of somebody else’s: that ran inside whatever was open, and was undone with it. Each await in a transaction lets another request go on, so it needs no slow disk and no held thread. Postgres gives each transaction a connection of its own and never had it.

**Shown with ordinary requests over HTTP,** on a file, beside a person who tries out a publish that takes a field away:

| What the other person did | Lost |
| --- | --- |
| opened a workspace, answered 201 | in the first rounds; not in 120 openings beside gentler work |
| renamed a page and published it, beside two such people | its old address was gone once in 20 publishes, and at the 39th in another run |
| signed out | still signed in, in that browser, in the first round |
| disabled an account | active again, its session answered, in the first round |
| revoked a command-line token | it went on working, in the first round |
| the same beside nobody | never |

Eighty media reads by a visitor inside such a trial were all right. What a publish’s own follow-up writes was in the dispatcher’s transaction on every publish looked at, and was never seen lost.

**How likely with two people at work:** one has to write in the moment that the other’s trial or refused publish is open, which is tens of milliseconds on a small site and grows with what is published. Most working days have none, and nobody is told when it happens.

**What was the tests’ own doing:** of the 384 statements that a first trial saw run inside somebody else’s transaction, 377 came in the same turn of the event loop, with nothing held or slowed. Four came of a test’s own sleep.

**Since when:** the form shown came with 0.113.0, whose driver lets others in between a publish’s statements. A workspace’s loss was shown on 0.117.1. The driver has kept no single statement out in any release.

## Plan

1. The harm shown with ordinary requests, failing first.
2. A queue in the driver: a transaction has the connection from its beginning to its end.
3. Every place where work begun in a transaction waits for work outside it, found by the whole suite with the queue on.
4. What waits, and how long, behind a large publish.

No `crombolo` command is added, as nobody has anything to do. `content check` and `upgrade check` say more.

## Acceptance criteria

- [x] On SQLite, nothing another request asks runs inside an open transaction: it isn’t undone with it, and reads nothing that isn’t committed.
- [x] Each harm shown fails before the change and passes after it: a workspace that was opened, a page’s old address, a sign-out, an account that was disabled, a command-line token that was revoked.
- [x] What a transaction’s own work asks goes on, by whichever handle or query builder, also inside a transaction on another database.
- [x] Nothing waits for ever: what waits for a transaction that has run nothing for as long as a lock is waited for is answered as busy, and in the tests fails with both stacks.
- [x] A long publish is waited for however long it works. A job that runs meanwhile isn’t called dead and isn’t run twice, and a save that waited is saved.
- [x] Files left by a workspace that is gone are named by `content check` and `upgrade check`, and go as a workspace is opened under its number.
- [x] A test refuses a query builder that would keep an order of its own.
- [x] Postgres is as it was, and the same tests pass there.
- [ ] The whole SQLite suite passes, with no request that waited for a transaction which ran nothing. *Every file finished with the queue in, in several runs; the whole at once is the release’s own run.*
- [x] The pairs, the sequences and the stops of `938` pass on SQLite: 4,114 tests, and 388 stops in five minutes.
- [x] The cost of a publish with 30 and with 50,000 pages is measured before and after.

## Implementation

**The queue** (`packages/data/src/connection-queue.ts`, `docs/architecture.md`, “One queue for SQLite”). A transaction has the connection from its beginning to its end. A statement with no transaction open waits for nothing. What another chain asks waits, in the order asked. A chain is the transaction’s own where `ambient` has it, so work it calls with the site’s own handle goes on.

- **One order and not two.** Kysely’s SQLite adapter lets one statement of a builder through at a time. With the queue under it the two could each hold what the other waited for, and did, in the first try. Every builder now has an adapter that leaves the order to the queue. `tests/query-builders.test.ts` refuses another.
- **A wait that can’t end** is one for a transaction that waits for the waiter. No limit is put on a long transaction. The one that waits gives up when the open transaction has run no statement for the lock’s time.
  - Time in which the process is at work counts an eighth. The first form counted all of it, and refused six waits in a suite that had frozen for 40 s. A transaction that builds the published pages of a large site would have looked stuck as well.
  - So with the 15 s set at first, two that wait for each other are refused after 15 s on a quiet server and 120 s on one that never rests. What the thread was held for comes on top.
  - In the tests it is 2 s, and the test fails with what waited and what was last run.
- **The two minutes** a request may hold a content lock don’t count the time it waits here. A save behind a three-minute publish would otherwise be refused after it had waited.
- **Postgres** gives each transaction a connection of its own, so nothing there is changed but which adapter is named.

**What was lost, and what is left of it.** A workspace lost as it was opened left its files under a number that SQLite gives again, so the next workspace opened got a server error. Those files now go as a workspace is opened, and the two checks name them until then.

What else can be left without its row is what names another by number with no foreign key: the staged changes of a change’s source, comments on pages, translation jobs, the record of versions, raised conflicts, links and times between workspaces, what a workspace has pending, what was published before a change, command-line tokens, removals a search provider is still to hear of, and the keys of templates. The list was read from the schema’s files and may miss one. Only a workspace’s files are named by the checks, as only they were seen left, and only they stop something.

**Since when, for the sign-in:** all three were shown on 0.117.1, in the first round of each test.

**What waited, in the tests.** One SQLite suite was counted. Two of its six processes were ended by the machine, so 312 files aren’t in it or didn’t finish, and a fault since mended failed some of its tests. It shows the kinds, and not what a site would see.

| | Times |
| --- | --- |
| Transactions, from 472 places | 648,260 |
| Savepoints, all in an undo tried out alone | 142 |
| Reads that waited | 74,398 |
| Writes that waited | 43,569 |
| Transactions that waited for another | 4,959 |
| Of all 122,926 that waited, those where the event loop had gone round since the transaction began | 307 |

| Waited for | Times |
| --- | --- |
| a publish’s own follow-up, `content-dispatch.ts` | 85,352 |
| one whose trace had no line of ours | 35,197 |
| indexing for search | 1,669 |
| clearing texts that nothing keeps | 189 |
| bringing a site’s files in line | 183 |
| a workspace going live, a release, and the rest | 336 |

Most of what waited were a server’s own rounds: whether there is something new to follow, work left behind, leases.

What the count can’t see: another process’s statements, those on the read-only connection, and where the trace has no line of ours. The queue also changes when things run, so a fault that needs statements to slip in between doesn’t show with it on.

**What it costs,** over HTTP on a file, the release branch without the queue and with it, two runs of each in turn:

| | 30 pages, without / with | 50,000 pages, without / with |
| --- | --- | --- |
| an ordinary publish, median of 20 | 22.7, 22.9 / 17.4, 20.2 ms | 63.8, 64.5 / 69.8, 64.1 ms |
| a trial that takes a field away, median of 5 | 40.8, 38.9 / 40.1, 39.3 ms | 268, 279 / 284, 266 ms |
| one publish of the order of every page | 15, 19 / 19, 15 ms | 11.0, 12.1 / 11.5, 10.6 s |
| the longest a list waited beside that publish | 10.9, 10.9 / 13.7, 11.1 ms | 12.6, 14.2 / 12.5, 11.4 s |

A workspace opened beside the publish of 50,001 items waited 15.7 and 13.6 s, and was opened. Nobody was refused.

**What is asked beside that publish waits for all of it, with the queue or without.** The publish hardly gives the thread up, so no request is answered meanwhile. A visitor’s page, 0.4 ms alone, waited 11.3 to 13.5 s in three tries without the queue and 11.7 to 17.8 s in three with it, each as long as its publish took. Three tries on a machine shared with other runs can’t tell those apart, and the table above shows no difference. `docs/performance.md` names it. `1257` frees the look at a running job from it, on a connection of its own; other requests go on waiting. `945` is about how soon the publish itself is answered. No story shortens it for the rest.

**A workspace opened beside a trial was a server error** on the release branch without the queue, `UNIQUE constraint failed: workspace_file`, in both rounds of the measurement. That is this story’s fault seen from outside: the workspace’s row was undone with the trial, its files were not, and SQLite gave its number to the next one.
