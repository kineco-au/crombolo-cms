# A workspace holds only the types it changes

**Status:** proposed · **Date:** 2026-12-30

Asked by the maintainer on 2026-12-30: would it be simpler if a workspace, rather than a copy
of Main's types, had a file that describes its changes to them? This is the answer written
down: the file is not where the trouble is, the second set of database rows is, and the same
idea applied there would take a good deal away. Nothing here has been tried.

## The problem

A workspace holds types in two layers ([workspaces](../workspaces.md), "Types and data types").

1. **Files.** Opening a workspace copies no text: it lists Main's schema files by their hash,
   and keeps whole only the files it changes. A publish merges each changed file three ways:
   what it started from, Main's now, and its own.
2. **Rows.** At its first save of a type or a data type, a workspace builds rows of its own
   for **every** type and data type of the site (`syncSchema` with `workspace`). Each copy is a
   node with keys of its own, and stands for Main's by `origin_key`; its properties and groups
   likewise. Pages there read through the copies.

The files give little trouble. The rows give a lot:

- **Two of everything.** Whatever names a type, a field or a data type has to say which of the
  two it means, and to map between them. `origin_key` is read in eleven files and the
  repositories' workspace form in thirty-nine.
- **Copies that point at Main's.** A copy names its data types, compositions and allowed
  children by row. Where the workspace gets its own copy of one of those later, the first still
  names Main's. A review of `1101` found just this on 2026-12-30.
- **Values under two fields.** A field given another editor in a workspace keeps its values
  under the copy; once Main's has that editor too, they have to move (`975`, `1130`, `1131`).
  Items imported into both meet as twins (`1039`).
- **Work that grows with the site.** A save of one type built the copies of all of them again:
  up to 32,588 statements at 200 types, before `1101`.
- **Following Main.** Every file the workspace has not changed is brought to Main's again and
  its rows built again, under the schema lock, each time Main moves (`529`, `901`, `1066`).

How many of 0.117.0's faults came from the rows has not been counted. Those named above did.

## The proposal

**A workspace has rows only for the types, fields and data types it has changed.** Everything
else it reads from Main's rows, as they are now.

- **What it holds.** For a type it changed, what differs: a field added, removed, renamed or
  given other settings, a group, the order, a composition, the allowed children. For a data
  type it changed, its settings. A type or data type it made is whole, as now.
- **How a page reads its type.** Main's type, with the workspace's differences laid over it. A
  field the workspace did not touch **is** Main's field, with Main's id, so its values are
  Main's with nothing mapped. A type it did not touch is Main's and nothing else.
- **The files stay as they are.** A developer edits the type's whole file; the back office
  writes it whole; the publish merges it three ways. The differences are worked out from the
  file and Main's, as the merge works them out today, and are not written by anyone.
- **Following Main is nothing.** A type the workspace did not change is read from Main, so
  there is nothing to bring up to date. One it changed is merged as now.
- **What a workspace costs** grows with what it changed, not with the size of the site.

### Why not a file of changes

A file that lists changes holds what the starting file and the changed file hold together, and
the merge already works that list out. It would be a format of its own: a developer could no
longer edit the type's file, the back office would write "add this field after that one", and
two changes to one field would collide as they do now. So the files stay whole.

### What it does not take away

- **A field given another editor** in a workspace that has pages using it. What is typed there
  has to be kept apart from Main's until the publish, however the types are held (`975`).
- **A type's definitions checked as a whole.** A change to one type can make another invalid,
  so the set is still read and checked together.
- **The three-way merge** at publish, and its conflicts.

## Alternatives considered

- **Leave it, and keep mending.** `1101` took the cost down and the faults found are fixed. The
  shape that made them stays, and the next change to types meets it again.
- **Copy only what is changed, as whole types.** Simpler to reach from today: a workspace copies
  a type when it first changes it, and what that type names by row. It takes away the cost and
  most of following Main, and keeps two of every field of a changed type, so `1130`'s kind of
  fault stays possible.
- **A file of changes,** as asked: above.
- **No types in a workspace:** types change in Main only. Simplest of all, and it takes away
  trying a change to a type beside the content that needs it, which is what workspaces are for.

## Pros and cons

| For | Against |
|---|---|
| One field has one id wherever it wasn't changed, so nothing is mapped and nothing can point at the wrong one | It changes how every page in a workspace finds its type: a large change at the centre |
| A workspace costs what it changed | A type read in a workspace is put together at each read, or cached and the cache kept right |
| Following Main, and the lock it needs, mostly go | Open workspaces hold copies when the upgrade runs, and have to be carried over |
| Fewer places for the next fault of this kind | It mends no fault known today: each one found is fixed in 0.117.0 |

## Recommendation

Worth doing, after 0.118.0 and beside `1102` to `1107`, which consolidate in the same spirit,
and only after a trial. The trial is small: read one changed type in a workspace as Main's with
its differences laid over it, behind a switch, and run the tests of types against it. It says
how much code goes and what a read costs, neither of which is known.

If the trial is discouraging, "copy only what is changed" is the fallback: most of the gain for
less change.

## Open decisions

1. Whether to do it at all, once the trial has its figures.
2. Differences laid over Main's at each read, or whole copies of only the changed types.
3. What an upgrade does with the copies open workspaces hold: carry them over, or have each
   workspace built again from its files, which it could be today.
4. Whether a field given another editor keeps values of its own in the workspace, as now, or
   converts only at the publish, which is simpler and shows the old editor's values until then.

## Outline of the work

1. **The trial,** as above, with what it found written here.
2. **A type read in a workspace is Main's with its differences,** for content types, then data
   types, behind the switch, with every test of types run both ways.
3. **Writes:** a save in a workspace keeps only what differs. The checks of the whole set stay.
4. **Values:** a field not changed is Main's, so the mapping for it goes; the one case left is
   the field given another editor.
5. **Following Main** is taken out for what was not changed.
6. **The upgrade** of open workspaces, and the damage check for a site that has been worked in.
7. **The switch goes,** with the copies, `origin_key` where nothing reads it, and the benchmark
   of `1101` run again.
