# Stability: one place for each rule about where content is

**Status:** accepted in part, 2026-12-30: part 1 is stories `1087` to `1090`, part 2 `1092` and `1093`, part 3 `1094` and `1095`, and part 4 `1091`, all for 0.118.0. Part 5 is proposed · **Date:** 2026-12-30

0.117.0 was a release for finding and fixing faults. This counts what it found, says what the
count shows about the design, and proposes five consolidations for 0.118.0. Each is independent:
any of them can be accepted alone.

## The problem

### What 0.117.0 found

138 stories as of 2026-12-30. 14 are work that was asked for (tests, checks, hardening). The other
124 each fix one or more faults. A story is counted once, in the area its title and context put it
in; several hold more than one fault, so these are counts of stories and not of faults.

**How each was found**

| Found by | Stories |
|---|---|
| Reading the riskiest code through (`942`) | 47 |
| Reading beside other work, while a story was built | 21 |
| Random sequences of operations (`938`) | 19 |
| Reported by people who host Crombolo | 16 |
| The second site in the sequences (`1049`) | 10 |
| Pairs of operations (`938`) | 8 |
| Tests that were there before, or other new ones (`1005`, `1046`, `1085`) | 3 |
| Asked for, not a fault | 14 |

**Where each is**

| Area | Stories |
|---|---|
| A workspace against Main: publish, recycle bin, order, place | 26 |
| Running servers: stopped halfway, two at once, several servers, jobs, upgrades | 19 |
| Types and their files | 18 |
| Undo | 17 |
| A change carried to another site | 16 |
| Import, export, replace and content files | 14 |
| Who may see or do what | 12 |
| Other (`944`, `1025`) | 2 |

### What the count shows

- **73 of the 124 ask one question.** The first, fourth, fifth and sixth rows are all about where
  an item is and what state it is in (its parent, its order, in the bin or not, deleted, live)
  after two things have happened to it: a workspace and Main, a change and its undo, a file and
  the site, one site and another.
- **The code answers that question in many places.** What a workspace did to an item's place is
  kept as rows of four kinds (move, sort, bin, delete), and twelve files read those kinds, each
  with conditions of its own. `documents.ts` (10,807 lines) asks 182 times whether it is in a
  workspace. Where an imported item goes is decided in `packages/transfer/src/check.ts` for an
  import straight to Main and again in `packages/server/src/change-transfer.ts` for one that is
  staged. Moving, ordering, binning and deleting are written three times, for pages, media and
  the Library (`operations.ts`, `media-operations.ts`, `element-operations.ts`).
- **Reading found more than testing did.** 68 stories came from reading code, 37 from the new
  tests of combinations, 16 from people who host Crombolo, and 3 from every other test. Reading
  finds that many only where one slip is repeated in each copy of a rule: `978` to `985` are
  eight stories of the staged import differing from the one straight to Main.
- **The same few files took the fixes.** 567 commits since 0.116.0. The most changed:
  `documents.ts` (34 commits), `change-undo.ts` (27), `change-transfer.ts` (25),
  `transfer/revert.ts` (22), `workspace-merge-run.ts` (20).
- **Fixes made faults.** `1085` came of `984`, and `996` stopped a publish plan at a file whose
  text was lost. Both were in 0.117.0 and caught before it was out.
- **The tests state the rules more briefly than the product does.** `operation-rules.ts`,
  `operation-pairs.ts` and `operations.ts` say what should happen to an item after any operation,
  for all three trees, in about 2,000 lines, and 123 sequences are kept by name against them.
  Several times this release the rule was wrong and the product right, so what is meant is
  itself hard to say.

More tests find these faults. They don't stop the next one being made: a new operation, or a
fix to one, still has to be put right in each place by hand.

## The proposal

### 1. One model of where an item is

A page of `docs/` that says, as a table, what each operation does to an item's place (parent,
order, in the bin and what it was in, deleted, live), and what comes of two that meet: one of
them stands, both stand, or the person is asked. Then one module that implements the table:

- the place after an operation, for any of the three trees;
- `merge(before, mine, theirs)`, which gives a place or a question, as fields are merged now.

A workspace's publish plan and its writing, the workspace's own view of the tree, where an undo
puts an item back, where an import puts one, and what is sent to another site all ask it. The
rows a workspace keeps stay as they are, so a workspace open across the upgrade needs nothing.

`workspace-places.ts`, `child-order.ts` and `binned-from.ts` are a start on this, made one fault
at a time. The tests' model stays separate, so that the two are held against each other.

### 2. Tree operations written once for pages, media and the Library

Move, order, bin, restore, delete and copy, with their events and log entries, are one piece of
code that is told the kind. What is each kind's own stays apart: values, files, publishing, the
Library's folders. `1067` changed all three for one fault; `944`, `947`, `1014`, `1015` and
`1017` are each something that reached pages and not media or the Library.

### 3. An import is planned once

An import straight to Main and one staged into a workspace make one plan: for each item, its
fields, place, order, whether it is live and who may see it. They differ only in where the plan
is written. A change carried to another site is the same plan, made from a change and not from a
file. `tests/support/import-ways.ts` holds the two ways to one answer today, from outside.

### 4. One gate for reading an item

Every route that answers with an item's content names the question it asks of the person in the
route table, and a test fails for a route that names none. `988` to `995`, `1003`, `1010`, `1019`
and `1067` are each a route that asked something other than whether the person may open the
item. This goes with story `1034` (every route tried as every kind of person) and beside
[`permissions-tidy-up.md`](permissions-tidy-up.md).

### 5. One journal for what writes the database and files together

A publish notes its files before it writes, so that a server stopped halfway is put right at the
next start (`publish-journal.ts`). Undo, revert, import, restore and saving a type each came to
the same need in a story of its own (`952`, `960`, `966`, `1000`, `1008`, `1064`). This is the
least thought through: the first step is to read those six once `952` and `1064` are in, and say
whether one journal can serve them.

### Not proposed: types

18 stories, and no one cause seen in them. Types live in files and in the database, on one
server or several, and the faults are spread across that. Count again at the end of 0.118.0.

## Alternatives considered

- **Test more, change nothing.** Stories `1029` to `1035` already do this. It finds faults
  sooner and leaves the number of places a rule lives as it is.
- **A workspace as a whole copy of the site,** published by comparing two trees. It would make
  the first two rows of the table one comparison. It is a rewrite of workspaces, with every open
  workspace to be converted, and too large to weigh here.
- **Take operations away.** A workspace that can't order, or can't touch what is in Main's bin,
  has fewer pairs to get wrong. It takes from people what they have now.

## Pros and cons

| | |
|---|---|
| For | A rule is changed in one place, and a new operation is one row of a table |
| For | The areas with 73 of 124 stories get smaller: fewer lines, fewer conditions |
| For | The sequences of `938` and `1049` are there to say whether a rewrite broke anything |
| Against | It rewrites the code that was just made stable, and can add faults of its own |
| Against | It is large: parts 1 to 3 are each several stories, beside what 0.118.0 already holds |
| Against | Nobody using the site sees anything new for it |
| Against | Part 3 may slow a large import, which `945` only just made fast enough |

## Recommendation

Accept parts 1, 2 and 4 for 0.118.0. Write the table of part 1 first: it is small, and writing
it shows whether the rules can be said plainly at all. Then part 2, so that part 1's module is
written once and not three times. Part 4 with `1034`. Measure part 3 before deciding it. Leave
part 5 as a reading.

Start none of it before 0.117.0 has its three clear runs of the sequences, and hold each step to
this: the sequences stay clear, and the files named above get shorter.

## Open decisions

1. **Asked or worked out.** Where a workspace and Main have both changed an item's place and no
   answer is plainly right, the publish asks, as it asks about a field changed in both. Today it
   works an answer out in most cases. Asking is simpler and changes what people see.
2. **Part 3: one path or one plan.** An import straight to Main could be staged and published
   in one step, which leaves one path. Or both keep their own writing and share the plan.
3. **Beside Slack or before it.** 0.118.0 holds `878` to `883` and `885`, and seven more.
4. **Whether anything is taken away.** If the table of part 1 shows pairs that can't be said
   plainly, refusing the second operation is an option, and a decision for each.
5. **How it is known to have worked.** Proposed: no new story in these four areas from a
   week of nightly sequences (`1033`), and fewer files that read a workspace's rows.

## Outline of the work

| Step | Part | Size |
|---|---|---|
| The table of places, from `operation-rules.ts` and the kept sequences, in `docs/` | 1 | S |
| Move, order, bin, restore, delete and copy once for the three kinds | 2 | L |
| The module of places; a workspace's view, its publish plan and its writing ask it | 1 | L |
| Undo asks it for where an item goes back | 1 | M |
| Import and a carried change ask it for where an item goes | 1 | L |
| A large import measured both ways, and the decision | 3 | S |
| An import planned once | 3 | L |
| Each route names its gate, with `1034` | 4 | M |
| The six stories of files and the database read together | 5 | S |
| The stories of 0.118.0 counted as these were | — | S |
