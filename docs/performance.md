# Performance: the published cache

How the published cache behaves as a site grows and is published to, what it
is measured against, and when a different topology is the right answer (story
`175`). The benchmark itself, and how to run it, is in
[`testing.md`](testing.md), "Large-site budgets".

## What a change drops

Each node holds one **snapshot** of the published site: every published
document in every culture, its routes, navigation, the Library's elements,
domains and the redirect rules. Media is cached apart from it (story `197`).
Pages render from the snapshot; a change that could alter one drops it, and
the next read builds it again in full.

| Change | Drops | Where |
| --- | --- | --- |
| Publish, unpublish, move, delete, sort, restore or copy a page | the whole snapshot | `node-operations.ts` (`onChange`), and every other node through a `content` cache instruction |
| Publish or change a Library element | the whole snapshot | as a page |
| Change a page's domains or a hostname | the whole snapshot | `node-operations.ts` (`afterDomains`), `server.ts` |
| A redirect rule written, from a moved page or by hand | the whole snapshot, after the routes are read | `redirects.ts`; a publish that can change no address reads none (story `945`) |
| The address settings | the whole snapshot | `url-settings.ts` |
| The schema (a content type, a property) | the whole snapshot, and the media cache | `server.ts` (schema watch, `schema` cache instruction) |
| A content bundle or transfer applied | the whole snapshot, and the media cache | `server.ts` |
| A media item | the media cache's entry only; the snapshot is kept and marked as covering the change | `server.ts` (`covered`) |
| A view or component edited, or a publish or revert that writes one | nothing in the cache: a new views generation, taken before the answer; another node takes its own as it hears of it (story 609) | `server.ts`, `workspace-schema.ts` (`components` instruction) |

What depends on what a page change drops, so a targeted update would have to
recompute it too: the page's routes in every culture and those of every
descendant (a move or a rename), its parent's and siblings' navigation, any
page whose pickers, links or block lists name it, the domains above it that
pick its root and culture, and the redirect rules tracked from its old routes.

A rebuild reads in slices of 500 and looks each content type up once (story
`086`). Requests that arrive while a rebuild runs are answered from the
previous snapshot (story `175`). The request that starts a rebuild, or queues
the one after a running build, waits for it only for a grace of 50 ms
(`readerGraceMs`), and is then answered from the previous snapshot too (story
`230`): a visitor never waits seconds for a rebuild, and a quick one still
shows the change at once. Before the first build there is no previous
snapshot, and readers share the one build however long it takes. A request that
changes content (anything but `GET` and `HEAD`) is answered only once the
rebuild it caused has finished, so the editor who published sees the change at
once; for the rebuild's length other visitors may still see the previous
version, as a node of a cluster does until it next polls. A publish that left
every page at the address it had waits for that rebuild 2 s at most
(`PUBLISH_WAIT_MS` in `answer-wait.ts`, story `945`), so on a site that takes
longer to read, whoever published may see the previous version until it is
read too. A first publish, a rename, a move and every other change wait for
all of it. Changes made while a
build runs share one build after it, rather than each starting a build of its
own. A build that a later change overtook is not kept (story `174`).

## Measured workloads

`tests/load/large-site.bench.ts` at three sizes (`CROMBOLO_BENCH_SIZE`):

| Size | Pages × cultures | Media | Budgets: memory / rebuild | Runs |
| --- | --- | --- | --- | --- |
| Small | 1,000 × 1 | 200 | 100 MB / 1 s | every release, both engines |
| Medium | 25,000 × 3 | 1,000 | 300 MB / 5 s | every release, both engines |
| Large | 100,000 × 3 | 10,000 | 1 GB / 20 s | weekly and on demand (`bench-large.yml`) |

Every size shares the render budgets: 20 ms p95 for a warm render, a render
during a rebuild, and renders through sustained and burst publishing; a cold
render after a publish, unpublish or move within the rebuild budget plus 50 ms;
and 1,000 ms for the slowest single render through sustained and burst
publishing (story `230`), which a few multi-second waits would pass at p95.
A publish has a budget of its own (story `945`): 500 ms at Small, 3 s at Medium
and 4 s at Large. In a burst, seventeen are sent at once and wait their turn, so
each has 1.5 s at Small, 5 s at Medium and 7 s at Large. Each is of an edit in a workspace of its own: on a developer
machine one alone took 69 ms on SQLite and 120 ms on Postgres, and the last of seventeen 0.5 s
and 0.8 s; a CI machine takes about twice as long. It grows with the site: in 8,000 pages
of three cultures on Postgres one took 0.7 s and the last of seventeen 1.9 s, about as in 0.117.2, and in 25,000 a CI machine
took 2.5 s and 7.5 s. Every answer is checked, so a publish that is
refused fails the run.
A run fails only past twice a budget.

*Cache memory* and *rebuild peak* are measured on a cache of the benchmark's
own (story `945`), from before it is built: the first is one snapshot, the
second the most held while it is built again, the snapshot kept included. The
server's own cache is held throughout and counts in neither.

Measured 2026-10-31, before story `945`, in the Docker test services on a developer machine (8 GB
for Docker), with a library of 2,000 items and 100 uploads. SQLite is a file in
the checkout's `output/`, which Docker mounts from the host; that is slower to
read than a disk of the container's own, and it is most of the SQLite rebuild's
time at Medium.

| p95 ms unless named | Small SQLite | Small Postgres | Medium SQLite | Medium Postgres |
| --- | --- | --- | --- | --- |
| tree root / children / siblings | 2 / 3 / 3 | 6 / 4 / 5 | 3 / 4 / 5 | 4 / 5 / 9 |
| cache memory (MB) | 2.8 | 2.7 | 151 | 150 |
| rebuild peak (MB) | 2.8 | 2.7 | 297 | 342 |
| cache rebuild | 11 | 24 | 2,585 | 638 |
| page render | 0.8 | 1.6 | 2.8 | 1.4 |
| render during rebuild | 0.7 | 3.8 | 1.4 | 4.0 |
| queries per slice of 500 | 6.0 | 6.0 | 2.2 | 2.2 |
| cold render after publish / unpublish / move | 4 / 4 / 2 | 3 / 19 / 21 | 54 / 3 / 57 | 4 / 61 / 3 |
| renders while publishing | 0.7 | 1.1 | 0.8 | 1.6 |
| slowest render while publishing | 9 | 39 | 55 | 95 |
| renders in a burst | 0.7 | 1.8 | 0.9 | 3.8 |
| slowest render in a burst | 12 | 47 | 55 | 56 |

At Medium the slowest render, and a cold render that met a rebuild, is the
50 ms grace and then a render from the previous snapshot (story `230`); before
the grace, cold renders at Medium took 600 ms to 1.3 s on Postgres, the length
of the rebuild they waited for.

The whole snapshot is kept: at Medium it takes 150 MB and rebuilds well within
its budget, and memory stays flat through two minutes of publishing under load.
A rebuild gives the thread up every 250 pages, so a render waiting on it gets
its turn: SQLite reads without ever giving it up otherwise, and assembling the
snapshot is work in memory on either engine. Large is measured by the weekly
workflow; its output is kept as that run's artifact.

**On SQLite, everyone waits while a very large publish runs.** It hardly gives the thread up, so a visitor's page and a list in the
back office are answered once it has ended: 11 to 18 s beside a publish of 50,000 items in one workspace, which took as long.
An ordinary publish on a site of that size takes under 0.1 s. Measured 2027-01-01 on a developer's machine (story `1263`),
which changed nothing in it. Postgres wasn't measured.

## Saving and publishing a type

Story `1101`. `tests/load/type-saves.bench.ts` makes two sites of 10, 50 and 200 types, each with fields, blocks and data types, and does in turn what a person waits
for: the first and a later type saved in a workspace, the workspace published, and that change staged and published on the other site.
The figures are the middle of five rounds after one that isn't counted, before the story's change → after it, both on 2026-12-30 on a developer's machine, one close after the
other. Other tests ran beside them, so read a time as rough. The statements vary by some twenty, as a server reads a little in its own time.
The rows of a type in Main are of 0.117.0: since 0.118.0 no type is saved there (story `1119`), and the benchmark no longer has them.

| On SQLite | 10 types | 50 types | 200 types | Statements at 10 and 200 |
| --- | --- | --- | --- | --- |
| new type in Main | 42 → 20 ms | 81 → 49 ms | 255 → 113 ms | 845 to 5,119 → 171 to 188 |
| type saved in Main | 39 → 26 ms | 84 → 47 ms | 262 → 124 ms | 883 to 5,157 → 217 to 219 |
| first type saved in a workspace | 119 → 31 ms | 293 → 57 ms | 1020 → 121 ms | 3,762 to 32,588 → 399 to 433 |
| type saved in a workspace | 52 → 19 ms | 101 → 30 ms | 282 → 61 ms | 1,663 to 9,209 → 307 to 332 |
| workspace published | 106 → 66 ms | 288 → 138 ms | 921 → 345 ms | 1,745 to 16,000 → 402 to 407 |
| change staged elsewhere | 68 → 22 ms | 191 → 41 ms | 721 → 76 ms | 1,944 to 23,229 → 302 to 316 |
| change published there | 92 → 63 ms | 235 → 118 ms | 848 → 315 ms | 1,470 to 15,725 → 399 to 402 |

| On Postgres | 10 types | 50 types | 200 types | Statements at 10 and 200 |
| --- | --- | --- | --- | --- |
| new type in Main | 122 → 44 ms | 241 → 72 ms | 802 → 151 ms | 847 to 5,121 → 188 to 190 |
| type saved in Main | 136 → 46 ms | 257 → 79 ms | 2577 → 153 ms | 885 to 5,159 → 219 to 221 |
| first type saved in a workspace | 444 → 83 ms | 1173 → 130 ms | 4167 → 290 ms | 3,763 to 32,605 → 398 to 432 |
| type saved in a workspace | 341 → 59 ms | 400 → 92 ms | 1174 → 164 ms | 1,679 to 9,210 → 308 to 348 |
| workspace published | 269 → 147 ms | 808 → 209 ms | 2525 → 493 ms | 1,750 to 16,005 → 409 to 412 |
| change staged elsewhere | 254 → 75 ms | 879 → 100 ms | 3026 → 196 ms | 1,947 to 23,233 → 303 to 318 |
| change published there | 251 → 108 ms | 693 → 188 ms | 2553 → 436 ms | 1,475 to 15,730 → 404 to 407 |

**What grew was the number of statements sent to the database.** On the benchmark's machine the database is beside the server and a statement takes a fraction of a millisecond. Where it is
across a network each waits for an answer, and nothing else is done meanwhile. At half a millisecond there and back, the 23,229 statements of staging one change at 200 types are 12 seconds, with
the server mostly idle. That fits what was reported to `1101` from a hosted site, seconds a save and little processor use. It was worked out from the count: that site was not measured.

| What was repeated for every type | Now |
| --- | --- |
| Reading the site's types, five or six statements for each and its data types and folders beside it, three times a save | read together, in a fixed number of statements up to 400 types |
| Writing every type and data type again on each publish and each change staged, some 75 to 115 statements each | one whose rows are already what would be written is left alone. In a workspace a type is written again where it names one of Main's that the workspace has its own copy of by now: a built-in changed there later, or a composition |
| Copying every type of Main into a workspace, one by one, as its first type is saved | copied together, a statement for each table |
| Laying out and reading the whole set of definitions five times to plan a publish and four to apply it | three times each |
| Comparing each type written with every field stored, as a change of language is looked for | looked up by key and by name |

**What is still done for every type,** and why the times rise a little with their number while the statements don't:

- **The whole set of definitions is read and checked** on each save and each publish: a type may name any other, so one alone can't be known to be right. A publish reads
  Main's, what they would be, and that at its new version, once as it is planned and again as it is applied, since Main may have changed between. This is most of what still rises.
- **A workspace holds a copy of every type,** made with its first (story `901`): it keeps its types as they were while Main's change.
- **A publish that writes under `components/` checks every component,** as any of them may use what changed (story `377`).

**Budgets,** each at up to 200 types: 500 ms to save a type or to stage a change, 1.5 s to publish one, and 500 statements for any of them. A run fails past twice a time, as above, and past the
statements themselves. `tests/type-statements.test.ts` holds the same in the default suite on both databases: it counts what each step sends at 8 types and at 40 and fails where one rises by more than twenty: published pages may be read again beside it, some 15 statements, and one for each type would be 32.

`CROMBOLO_BENCH_TYPES` (`10,50,200`) and `CROMBOLO_BENCH_ROUNDS` (5) make it other sizes, and `CROMBOLO_BENCH_CALLERS=1` prints what sent the most.

## Supported workloads and resources

- A site of up to 1,000 pages runs in 512 MB, everything it starts included, and each release is
  held to that (story `698`, [operations](operations.md), "The memory a site needs").
- Up to Medium (25,000 pages in three cultures) on one node, on either
  engine, with 1.5 GB of memory for the process: Medium measured 870 MB
  resident at its peak.
- Large (100,000 pages in three cultures) is sized by the weekly run rather
  than here; expect about four times Medium's cache and a rebuild of seconds,
  through which visitors are served the previous snapshot.
- Past that, or with publishing so frequent that rebuilds run back to back,
  run several `web` nodes on Postgres behind a load balancer beside one `api` node
  (several `api` nodes is story `185`) and
  move background work to a worker (story `223`, [operations](operations.md)).
