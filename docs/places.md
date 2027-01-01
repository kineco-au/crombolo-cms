# Where an item is

Where a page, a media item, a Library item or a Library folder is once something has been done to it, and once two things have. A fix or a new operation is held to this (story 1087). It says what comes of each, not how
it is done: that is in [`workspaces.md`](workspaces.md) and [`changes.md`](changes.md).

Nine rules stand behind the rows:

1. **Main changes as a workspace, or a change with no workspace, is published.** Until then nothing in Main differs. “Published” below is either.
2. **What only one of the two did is taken.**
3. **The workspace’s own work on a place wins where Main left that place alone.** Where Main has changed it too, one of the two has to be given up, and the publish says so and waits. From story 1088 it asks, with both places by name.
4. **Nothing is lost without a word.** What can’t go where it was to go stops the publish, or stays where it is and is named.
5. **An item in the recycle bin stays as it was deleted.** Two things are done to it: it is restored, or it is deleted for good. All else is refused (story 1150).
6. **What goes with something comes back with it,** in the order it had.
7. **Each item has a number of its own among those beside it.** What comes back takes its own number and the others give way. What is new comes last.
8. **A revert is a change that puts back what the first one found.** What was done since stands. Where the two can’t both be, the revert is refused and names what is in the way.
9. **Nobody can open what they could not before** because something moved, came back or was reverted.

**How to read it.** “Media” is files and folders of the media library. “Library item” is not a folder unless it says so. “Live” is what visitors are served: media has no such state, and is served wherever it is out of the bin. A page that is live beneath one that is down is not served, and
is again once that is live.

**Held by** names the test, or the kept sequence in `tests/support/operation-sequences-kept.ts`, that fails if the row is broken. † is a row held only by a step straight in Main, which no one can take any more: story 1124 rewrites it. *Not yet held* is a row that nothing tries.
`tests/places-doc.test.ts` reads these tables.

**No drafts in Main.** The tables are of a Main where each item is as it is live, or down. A site that was upgraded may still hold a draft beside what is live, until story 1123: a revert puts back what was live, and names the draft (`undo-beside-a-draft.test.ts`).

## What each operation does

To one item, in a workspace or as a change of its own, once it is published. Each is also tried before and after every other, in the three trees, by the pairs of story 938 (`operation-pairs.test.ts`).

| Done | In what | Its place in the order | Name | Recycle bin | Deleted for good | Live | Where one of the three differs | Held by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `make` | What it is made in, which has to be there and out of the bin | Last, after what came there in Main meanwhile. One that somebody gave a place to keeps it | As given. A page beside one of its name takes a free one, “Offers (1)” | Out | No | Yes | The Library is listed by name, so nothing in it has a place in the order. Nothing is made in a Library item. A Library folder is made in Main at once, as no workspace holds one | `workspace-made-last.test.ts` “made there, it is last there and in Main”, `page-names.test.ts` “in a workspace, beside Main’s and its own as the workspace has them”, `workspace-goes-where-it-can.test.ts` “nothing is made in, moved into or put in order in what is in Main’s bin” |
| `change` | As it was | As it was | As given, free as above | Refused if it is in it | No | As it was: one that is live is live as changed, one that is down stays down | None | `operation-one-step.test.ts`, `workspace-published-whole.test.ts` “made, changed, taken down, down and changed, down and brought back” |
| `publish` | As it was | As it was | The workspace’s | Refused if it is in it | No | Yes. Refused beneath a page that is down in Main, unless Main has the page itself live | Pages and Library items. Media is not published | `workspace-published-whole.test.ts` “made, changed, taken down, down and changed, down and brought back”, `library-item-brought-back.test.ts` “down in Main, it goes live with the workspace” |
| `unpublish` | As it was | As it was | As it was | Refused if it is in it | No | No. What is below it stays as it was, and is not served | Pages and Library items | `workspace-published-whole.test.ts` “made, changed, taken down, down and changed, down and brought back” |
| `move` | Where it is moved to, with all that is below it. Not into itself, what is below it, or the bin | Last there. Moved back to where Main has it, it is no change | As it was, or a free one for a page | Refused if it is in it | No | As it was | A Library item goes in a folder or at the top. A Library folder moves in Main at once | `workspace-goes-where-it-can.test.ts` “two are not moved each into the other”, “put back to how Main has it, it is no change”, `page-names.test.ts` “moved beside one, it takes a free name, live where it was live as it stood” |
| `copy` | The copy, and a copy of all below it, where it is copied to. The first is as it was | Last there | As it was, or a free one | The copy is out of it, whether or not the first is in it. One below that is in the bin by itself is not copied | No | Yes | Pages and Library items. Media and folders are not copied | `workspace-made-last.test.ts` “a copy made there is last where it goes”, `recycle-bin-whole.test.ts` “a page in the bin is copied with what is below it, one in the bin by itself left out” |
| `sort` | As it was | As given, for all that is below the one parent | As it was | Refused if one of them is in it | No | As it was | Pages and media | `order-kept-whole.test.ts` “is recorded whole by a publish, and put back whole by its undo”, `order-with-moved-in.test.ts` “an order with what the workspace moves there” |
| `bin` | At the top of the bin, with all that is below it. What it was in, and its number there, are kept | What is below it keeps its order | As it was | In it, with the day it went | No | No, and none of what went with it | One made in the same workspace goes at once, as no one else ever had it. A Library folder with items in it is a change of its own, below | `undo-recycling-whole-branch.test.ts`, `bin-is-frozen.test.ts` “comes back as it went: its id, versions, order, place and comments” |
| `restore` | What it was in. Refused where that is gone or in the bin, until another place is named | Its own number, and what was put there since comes after it. Last where no change kept its number | As it was, or a free one for a page | Out, with all that went with it. What went with something else is refused by itself | No | No, in every language | A Library folder comes out with all that is in it | `restore-is-a-change.test.ts` “one of three comes back where it was, down, and the undo deletes it again”, “one put in its place since gives way to it”, `bin-is-frozen.test.ts` “is not restored or deleted by itself, and what it went with is” |
| `restoreTo` | The place that is named | Last there | As above | Out, as above | No | No | As above | `restore-is-a-change.test.ts` “to a place that is named, last in it” |
| `delete` | Nothing, with all that is below it | None. The others keep theirs | None | In it or not, it is gone from it | Yes. Its change keeps it whole | No | Out of the bin it is a workspace’s change; in the bin it is done in Main at once. A Library folder is deleted so only with nothing in it | `undo-deletion-whole-branch.test.ts` “every page below comes back, as it was”, `library-bin-emptied-cli.test.ts` “without a kind named, and its undo brings back what went” |
| `undo` | Where it was before the change | Its number before the change, and the others give way | The one it had before | In it where it was in it before, or where the change made it. Else out | Made again under its key where the change deleted it | As it was before, and never in the bin | A Library folder comes and goes with all that is in it. [The rows of a revert](#a-revert-and-what-was-done-before-it) have each case | `change-undo.test.ts` “nothing in Main changes until the undo is published, and then all of it is as it was” |
| `import` | What the package has it in, or the place that is named. Refused into the bin | In the package’s order, after what was here | As in the package, or a free one for a page | Refused for one that is in it here, but for a replace, which takes it out | Only by a replace | As where the file was made: live there, it goes live, and down there, it arrives down and is named | Library folders are made by the publish, each after the one it is in. An item of media or the Library beside one of its name is asked about | `import-order.test.ts` “what it makes stands in the bundle’s order, after what was here”, `import-into-the-bin.test.ts`, `import-empty-folders.test.ts` “its workspace names them, and its publish makes them, in their order” |
| a revert asked for, then published | As it is in Main until it is published, then as for `undo` | The same | The same | The same | The same | The same | A change that only put things back in the bin, or has something no workspace holds, is reverted at once | `operation-undo.test.ts` “it is never published”, “another undo is asked for, and that is published first” |
| a revert done at once | As for `undo` | The same | The same | The same | The same | The same | A Library folder deleted for good is made again so, by an administrator | `library-folder-deleted.test.ts` “is done at once by an administrator once it was deleted for good”, `undo-of-an-undo.test.ts`, *deleted from the bin: in the bin again, and out of it* |
| the recycle bin clearing itself | Nothing, with what went to the bin with it | None | None | Gone from it after the days the site keeps it, 30 unless it says otherwise | Yes. The change that binned it still brings it back, and what was in no change is kept in one of the run’s own | No | An item stays while an open change restores it, or an open workspace has edited it or something below it | `bin-expires.test.ts` “on the 30th day with what went there with it, once, and its change brings it back”, “an open change restores stays while it is open”, “stays while an open workspace has edited” |
| a workspace published until a time | As it was | As it was | As it was | As it was, and passed over if it is in it by then | No, and passed over if it is by then | Down again at that time, in the languages the workspace put up | Pages only | `operation-until.test.ts`, `workspace-until.test.ts` “passes over a page that was deleted, for good or not, or is down, and says so” |
| a Library folder deleted with what is in it | At the top of the bin, and what is in it still in it | None | As it was | In it, whole. Refused while something outside the folder uses an item in it | No | No | The Library only. Something put in it since keeps the folder where it is, named, and the rest goes by itself | `library-folder-deleted.test.ts` “goes in one step with all in it, as one change, where nothing in it is in use”, “it is kept, and named, where something was put in it since” |
| a change copied to another workspace | Where the first workspace has it, the top included. What it was moved into comes too where only the first has that. Refused where the second has deleted or binned that | Last there. An order alone is not copied | The first workspace’s | A binning is copied as one | A deletion is copied as one | As the first workspace has it | The same for the three | `workspace-copy.test.ts` “to the top level, it is there too”, “beneath a page only the first workspace holds, that page comes too”, “beneath a page the second has deleted, it is refused by name, and neither changes” |
| a change taken from another site | Where the change put it there, if that is here too | Straight after the one that it comes after there | As there, or a free one for a page | As there, with what went with it here | As there, if nothing here has changed it since | As there | A Library folder comes, goes and comes back with the change; one with something else in it here stays, and is named | `operation-pairs-carried.test.ts`, `staged-back-in-its-place.test.ts` “it is where it is on the site the changes are from”, `change-deletions-carried.test.ts` “it stays with that, what was in it goes, and the answer names it” |

**An item in the recycle bin** has one row for all but `restore`, `restoreTo`, `delete`, `copy`, and the bin clearing itself: refused, *"About" is in the recycle bin. Restore it first.* (`bin-is-frozen.test.ts` “refused each way it could be changed, and as it was”). Where it is within the bin is never said but “with what it was deleted with”.

**What still writes a place in Main at once:** the folders of the Library and of blueprints; deleting for good from the bin, and emptying it; the bin clearing itself; an import or a push that replaces the site; an extension installed or removed, and what one does by itself; the site’s own code; a revert done at once; `crombolo site revert`. Each leaves an
item as the row of the same operation says. The list is in [`workspaces.md`](workspaces.md#what-may-write-to-main).

**Who may open an item** whose place has changed, or is lost, is in [`permissions.md`](permissions.md), and not here.

## A revert, and what was done before it

The revert of a published change, as it is published itself. “Comes back” is out of the bin, or made again under its key. 1302 in the last column is a row the product doesn’t keep yet: story 1302 is built from these.

### Nothing was done since

| Row | The change | What comes of it | Held by | Waits for |
| --- | --- | --- | --- | --- |
| U1 | Made, copied or imported an item | One stands: it goes to the recycle bin, with what the change made below it still in it | `undo-bins-a-branch-whole.test.ts` “made three deep are in the bin as they stood, and come out together”, kept “carried: an import undone (1082)” † | — |
| U2 | Made it, and who reverts may take it down and not delete it | One stands: a page or Library item stays, down. Media is refused | `change-undo.test.ts` “who may not delete leaves the pages it made as drafts, and it can be undone in its turn”, “a Library item it made stays as a draft too, and media asks what it did” | — |
| U3 | Made it, of a type the change made too | One stands: it is deleted for good, as its type goes. The revert of the revert makes both again | `type-made-again.test.ts` “its pages go for good, as their type does, and the undo says so”, “undoing that undo brings the type and its pages back, live as they were” | — |
| U4 | Made it in something, and binned that | One stands: what it was in comes back, and what was made goes to the top of the recycle bin. The answer names it | `undo-back-in-the-bin.test.ts` “what the change made in something it then binned is in the bin, and named” | — |
| U5 | Made a Library folder, by an import | One stands: it goes to the recycle bin, empty or not | `import-empty-folders.test.ts` “undoing it puts them in the recycle bin, and undoing that brings them back” | — |
| U6 | Made a folder of blueprints | One stands: it is deleted, as it has no recycle bin. With something else in it, it stays and is named | `blueprint-folders.test.ts` “undone, the folders it made go too, but for one with something else in it (story 1302)” | — |
| U7 | Moved it | One stands: it is back in what it was in, at its own number | `undo-order-after-sort.test.ts` “at its own number”, kept “carried: a move undone (1079)” | — |
| U8 | Put it in order | One stands: the order before | `order-kept-whole.test.ts` “is recorded whole by a publish, and put back whole by its undo” | — |
| U9 | Took it down, or put it live | One stands: it is live again, in the languages it was, or down again | `undo-leaves-down.test.ts` “what the change published comes down, and what it took down is live again” | — |
| U10 | Binned it | One stands: it comes back to what it was in, at its own number, live as it was, and so does all that went with it | `undo-recycling-whole-branch.test.ts` “undone: every page is served as it was, a newer draft beside”, `undo-order-after-sort.test.ts` “at its own number” | — |
| U11 | Deleted it for good, out of the bin | One stands: it is made again under its key, where it was, live as it was, with all that was below it | `undo-deletion-whole-branch.test.ts` “every page below comes back, as it was”, “the item at the top goes back between those beside it, live” | — |
| U12 | Deleted it for good, from the bin | One stands: it is back in the recycle bin, with all below it | `undo-gives-back.test.ts` “media deleted from the bin is back in the bin, with what was below it”, `undo-leaves-nothing-out.test.ts` “what a publish deleted from the bin is in the bin again once it is undone” | — |
| U13 | Restored it | One stands: it is in the recycle bin again, whole, with its days from then | `restore-is-a-change.test.ts` “one of three comes back where it was, down, and the undo deletes it again” | — |
| U14 | Restored it under a free name, as its own was taken | One stands: in the bin it has the name it had, and the answer says so | Not yet held here: `undo-of-a-restore-name` comes with 1312 | 1312 |
| U15 | Moved it, then binned or deleted it, or what it was in | One stands: it is where Main had it before the first of them | `workspace-branch-as-one.test.ts` “one moved and then deleted, or binned, is back where Main had it”, “one binned, and then what it was in deleted, is back in it” | — |
| U16 | Deleted it, put it in order or took it out from among others, and binned what they were in | One stands: all come back in the order they had | `undo-back-in-the-bin.test.ts` “others put in order, and what they are in binned: they have the order they had”, “one deleted from among others, and what they are in binned: each has its place” | — |
| U17 | Took it out of the bin, which only a workspace of 0.117.0 could, into something it then binned | One stands: it is in the recycle bin, at the top, with all below it. The answer names it | `workspace-branch-as-one.test.ts` “one Main had in the bin, moved into a page that is then binned, is in the bin again” | — |
| U18 | Only moved it within the recycle bin: binned in a workspace what Main had binned with what it was in | One stands: it is in what it was in again, in the bin. Done at once, as nothing out of the bin changes | kept “binned in both, apart, then undone”, “binned by itself in what is then deleted from the bin, then undone” † | — |
| U19 | Was itself a revert | One stands: everything is as the first change left it: out of the bin what that took out, in it what that put there, gone what that deleted | `undo-of-an-undo.test.ts` “a page moved to the bin, with its hostnames”, “a page deleted, with its hostnames”, `recycle-bin-whole.test.ts` “undoing the undo of a binned folder puts it in the bin whole, any number of times” | — |
| U20 | Was the revert of a deletion from the recycle bin | One stands: it is gone again | `undo-of-an-undo.test.ts`, *deleted from the bin: in the bin again, and out of it* | — |

### Something was done since

| Row | The change | Done since | What comes of it | Held by | Waits for |
| --- | --- | --- | --- | --- | --- |
| U21 | Anything | Another change to the same item, which still stands | One stands: the later one. The revert is refused and names it: last first | `change-undo.test.ts` “what was changed again since is in the way, named with what changed it” | — |
| U22 | Anything | Another change to the same item, reverted since | One stands: the revert, as the two since are as nothing | `undo-one-after-another.test.ts` “one that moved, closed and took down a page, then the one before it” | — |
| U23 | Anything | Another change to the same item, reverted in such a way that its revert is what is in the way | One stands: what there is now. Refused, and the refusal says what of the item is different, and never asks for a change to be reverted that is reverted already | `undo-to-bin.test.ts` “one undone already is found, each item once”, `cannot-be-reverted.test.ts` “more than one of them has a sentence for each” | — |
| U24 | Made it, or took it out of the bin | Something else was put in it | One stands: the revert is refused and names what was put there | `change-undo.test.ts` “edited or added to since, it is in the way, and nothing newer goes”, `put-back-in-main.test.ts` “something made in it since stops the undo” | — |
| U25 | Made a Library folder | Something else was put in it | Both stand: the folder stays with that, what the change made in it goes to the bin, and the answer names both | `import-empty-folders.test.ts` “one with something put in it since stays, and is named” | — |
| U26 | Took a Library folder, or a branch, out of the bin | Something in it was moved out | One stands: the revert is refused and names it | `undo-puts-back.test.ts` “what was moved out of a Library folder since stops the undo that would bin it”, `put-back-in-main.test.ts` “something moved out of it since stops the undo, and stays where it is” | — |
| U27 | Took it out of the bin | It is in the bin again, with what it is in | One stands: it stays so. The revert is refused and names it | `undo-after-a-later-step.test.ts` “a file restored, and binned with its folder since: undoing the restore names it” | — |
| U28 | Binned it | It was deleted for good | One stands: it is made again, out of the bin and live as it was, as if it were in the bin still | `undo-recycling-whole-branch.test.ts` “the bin emptied, undone: the same” | — |
| U29 | Binned it | It was restored | One stands: the revert is refused and names the restore | `library-folder-recycle-bin.test.ts` “one restored by hand since is in the way, and an editor may undo it once it is not” | — |
| U30 | Binned what it is in | It is in the bin by itself, or out of it somewhere else | Both stand: it stays there and is named. All else that went comes back | `undo-after-a-later-step.test.ts` “what was moved out of the bin since is left where it is and named”, “what was binned by itself since is left there and named” | — |
| U31 | Binned a Library folder | An item of it was moved out or binned by itself, or changed there by an earlier release | One stands: the revert is refused and names it, as the item has a row of its own in the change | `undo-puts-back.test.ts` “what was moved out of a Library folder since stops the undo that would bin it”, `recycle-bin-whole.test.ts` “the undo is refused, and names it” | — |
| U32 | Moved, binned or deleted it | What it goes back into is in the bin, or gone | One stands: the revert is refused and names both: take that out first, or revert that deletion first | `undo-puts-back.test.ts` “where what a page was in is gone, its undo is refused and says so” | — |
| U33 | Moved it | What it goes back into is inside it now | One stands: the revert is refused and says so | `kept-at-the-top.test.ts` “says that an item can't go back into what is in it now” | — |
| U34 | Moved, binned or deleted it | The others were put in order | Both stand: it takes its own number, and the rest keep the order they were given | `undo-order-after-sort.test.ts` “at its own number” | — |
| U35 | Put them in order | Another came among them, or the order was changed | Both stand: those the change put in order have their old order in the places they hold now. What came since stays where it is | `undo-a-sort-after-another-came.test.ts` “one put first since stays first, and each undo can be undone”, “one put between since stays between” | — |
| U36 | Deleted it | It was made again elsewhere under its key | Both stand: it stays there, named, and what was below it comes back beneath it | `undo-deletion-whole-branch.test.ts` “one made again elsewhere under its key is left there, with what was below it beneath it” | — |
| U37 | Changed it while it was live | It came down: binned and restored, its time, or the site’s code | Both stand: its text goes back, and it stays down | `undo-leaves-down.test.ts` “a page changed, then binned with what it is in and restored” | — |
| U38 | Took it down, or put it live | It is in the bin | Both stand: its text goes back in the bin, and the answer says that it isn’t live. Refused where that is all there is to revert | `undo-in-the-bin.test.ts` “says it beside what is left to revert, where the change did something else too”, “says that a page taken down isn’t live again, and is refused where that is all it did” | — |
| U39 | Anything | Something else, between the revert being asked for and being published | Both stand where the two are apart, and else it is asked about, as for any workspace: the rows of two that meet | `operation-undo.test.ts` | — |
| U40 | Deleted a media item for good | Its file’s days passed, or the file was deleted permanently | One stands: it stays gone, and is named | `undo-deletion-whole-branch.test.ts` “a picture whose file is gone does not come back without it” | — |

## Two that meet on one item

Each row ends in one of three:

- **One stands:** the other is given up. The row says which, and whether that is said.
- **Both stand:** each is done, and nothing is asked.
- **Asked:** nothing is published until somebody answers, or puts right what stands in the way. Where there is no answer to choose yet, only something to do, the row says what. Story 1088 makes the rows that name it a question, with both places by name.

*To be decided* is a row the maintainer has yet to answer, with what can be chosen. There is none now.

### In one workspace, one after the other

| Row | First | Then, in the same workspace | What comes of it | Held by |
| --- | --- | --- | --- | --- |
| W1 | Moved | Moved again | One stands: the last. Back to where Main has it, it is no change | `workspace-goes-where-it-can.test.ts` “put back to how Main has it, it is no change”, kept “moved out of what is deleted, and moved again” |
| W2 | Moved A into B | Moved B into A | One stands: the first. The second is refused | `workspace-goes-where-it-can.test.ts` “two are not moved each into the other” |
| W3 | Moved into something | Binned what it is in | Both stand: it goes to the recycle bin with it, still in it | kept “a branch moved into what is binned with it, and its move undone” |
| W4 | Moved into something | Deleted what it is in | Both stand: it is deleted for good with it | kept “moved in, deleted with it, then undone” |
| W5 | Moved out of something | Binned or deleted what it was in | Both stand: it stays where it went, as live as it was | `workspace-nothing-lost.test.ts` “moved out of a page the workspace then bins, and moved again, it is as live as it was”, “moved out of a page the workspace then deletes, and moved again, it is live where it went” |
| W6 | Binned | Deleted what it was in | Both stand: it stays in the recycle bin by itself, and is not deleted with the rest | `workspace-nothing-lost.test.ts` “binned by itself, it stays in the bin when what it was in is deleted, and can be taken out” |
| W7 | Binned | Binned something in it, or what it was in | Both stand: two items in the bin, each by itself, and each comes back by itself | `workspace-branch-as-one.test.ts` “one binned, and then one below it, are both live again”, kept “binned in a workspace with what it is in, and that undone (1164)” |
| W8 | Binned | Changed, moved, put in order or put live | One stands: the binning. Refused: it is undone first | `bin-is-frozen.test.ts` “a workspace takes back what it binned itself by undoing that” |
| W9 | Deleted | Anything but undoing that | One stands: the deletion. It is no longer there to be found | `workspace-branch-as-one.test.ts` “and it can’t be changed, moved, binned or made in there” |
| W10 | Changed or moved | Binned or deleted | One stands: the last. The change keeps it as Main had it | `workspace-branch-as-one.test.ts` “one moved and then deleted, or binned, is back where Main had it”, “a page changed and then deleted has Main’s text again” |
| W11 | Made | Binned or deleted it, or what the workspace made it in | One stands: it goes at once, with all below it that the workspace made. What is Main’s below it is back where Main has it, and it is refused where the workspace has deleted that place | `workspaces.test.ts` “a page made there goes with its branch when deleted, and is counted first (story 606)”, `workspace-nothing-lost.test.ts` “what was moved into something made there is not deleted with it” |
| W12 | Made in something of Main’s | Binned or deleted that | Both stand: it goes to the recycle bin with it, or for good with it | kept “out of the bin, made in, and deleted there (1086)”, “made in what was taken out of the bin, then binned again” † |
| W13 | Put in order | Moved one away, binned or deleted it, or made one there | Both stand: the rest keep the order given, and what was made is last, or where the order put it | `undo-a-sort-after-another-came.test.ts` “one put between since stays between”, `workspace-made-last.test.ts` “one to be moved away takes no part in an order given where it was”, “an order chosen there is kept, and what comes after it is last” |
| W14 | Moved or restored there | Put those there in order | Both stand: it has a place in that order, where the order names it, and after the item it follows where it doesn’t | `order-with-moved-in.test.ts` “an order with what the workspace moves there”, `order-counts-what-is-restored.test.ts` “an order that names what is restored is taken” |

**Undone in the workspace,** with *Undo change*, before anything is published:

| Row | First | Undone | What comes of it | Held by |
| --- | --- | --- | --- | --- |
| T1 | Moved | That | One stands: Main’s. It is where Main has it now, at its place among the others there | `workspace-take-back-in-its-place.test.ts` “the first is first again among the others, put in order since” |
| T2 | Binned or deleted | That | One stands: Main’s. It is where Main has it, with all that was below it and what the workspace had made there. What the workspace had changed of it is gone too | `workspace-take-back-in-its-place.test.ts` “the last is last again”, `workspace-branch-as-one.test.ts` “undone there, it is back” |
| T3 | Put in order | One of them | Both stand: that one is at its place in Main, and the rest keep the workspace’s order around it | `workspace-undo-a-sort.test.ts` “undone: the rest stay in the workspace’s order” |
| T4 | Put in order, and one of them binned or deleted | Another of them | Both stand: that one is at its place in Main among those still there | Not yet held here: story 1313, for 0.119.0 |
| T5 | Made | That | One stands: it goes, with what was made below it. Refused where something of Main’s was moved into it out of what the workspace deletes | `workspace-undo.test.ts` “a page made in the workspace goes from it; Main never had it” |
| T6 | Moved or binned, and then what it was in deleted | The first | One stands: what was done. Refused, as it would go with what is deleted | `workspace-nothing-lost.test.ts` “undone, it would go with what is deleted, so that is refused, saying so” |
| T7 | Moved into something | The binning of what it is in | Both stand: what was binned is back, with what was moved into it | kept “moved into what is binned with it, which is undone”, “taken down, and what it was moved into binned and undone” † |

### A workspace, and another published since it was opened

“Here” is the workspace, and “there” is what another published meanwhile, or what a change with no workspace did. “Here” may be a change with no workspace too: what is asked is settled on it, as in a workspace (`change-conflicts.test.ts`). Several published at once, or as a release, come out as they would one after the other (`published-together.test.ts`).

| Row | Here | There, since | What comes of it | Held by |
| --- | --- | --- | --- | --- |
| M1 | Changed | Changed | Both stand where the fields differ. One field given two values is asked about, as a name is | `workspace-merge-two.test.ts` “each changing a different field, Main has both”, “the same field changed differently: the second is refused, answered, and merges” |
| M2 | Moved | Changed, or the other way about | Both stand | `beside-a-branch-that-goes.test.ts` “moved by one and changed by the other, both are there, whichever is first” |
| M3 | Moved | Moved to the same place | Both stand: it keeps the place among the others that it has there, unless it was given one here | `workspace-same-move.test.ts` “it keeps the place Main gave it, and nothing is said to have moved”, “given a place there, it takes that one” |
| M4 | Moved | Moved somewhere else | Asked: which place. Until 1088 it is refused, and is moved again here or that is undone | `workspace-merge-two.test.ts` “a page the first moved: the second’s move cannot go, and dropped, the rest merges”, `published-together.test.ts` “move, then move” |
| M5 | Moved | Binned | Asked: whether it stays in the bin. Until 1088 it is refused, and the move is undone here or the item restored | `workspace-same-move.test.ts` “moved there too, it is refused as before”, `published-together.test.ts` “bin, then move” |
| M6 | Moved or changed | Deleted for good | Asked, with both answers. Theirs: it stays deleted, and the work here on it is not published. Mine: it is made again, with the work here. In 0.118.0 only the first can be given: it is accepted by name, and the second is story 1088’s | `workspace-merge-two.test.ts` “a page the first deleted: the second names it, and accepted, its edits are not merged”, `published-together.test.ts` “delete, then move” |
| M7 | Changed | Binned, by itself or with what it is in | Asked: accepted by name, the change is kept with the item in the bin | `publish-says-what-goes.test.ts` “asked about by name, and kept there once accepted” |
| M8 | Binned or deleted | Moved | Asked: one question, which says where it went. Yes, and it goes from where it is now. No, and it stays there, and the binning or deletion here is given up | `deleted-after-a-move.test.ts`, *one question names where it went*, *one deleted for good is asked about the same* and *no leaves it where it was moved to* |
| M9 | Binned or deleted | Changed | Asked: whether it goes. Until 1088 it is refused, and is binned or deleted again here | `workspace-merge-two.test.ts` “a page the first edited: the second’s delete cannot go”, `published-together.test.ts` “edit, then bin” |
| M10 | Binned | Binned, by itself or with what it is in | Both stand: it is in the bin, by itself if it was binned by itself in either | `publish-says-what-goes.test.ts` “nothing is asked where the workspace deletes it too, or made no change”, kept “binned in both, published and undone” † |
| M11 | Deleted | Binned | One stands: the deletion. It goes from the bin for good | `published-together.test.ts`, *bin, then delete*, `publish-says-what-goes.test.ts` “nothing is asked where the workspace deletes it too, or made no change” |
| M12 | Binned or deleted | Deleted for good | Both stand: it is gone, and nothing is asked unless it was changed here too | `published-together.test.ts`, *delete, then bin* and *delete, then delete* |
| M13 | Put in order | Put in order | One stands: the order given here. It is said before the publish and after it | `release-asks-about-each-other.test.ts` “an order replaced is said before it is published, together and one after the other” |
| M14 | Put in order | One of them moved away or binned | Both stand: it stays where it was put there, and the rest are in the order given | `sort-of-what-was-moved.test.ts` “it stays where Main put it, and the rest are in the order given”, `workspace-same-move.test.ts` “it stays in the bin, and the rest are in the order given” |
| M15 | Put in order | One made, moved or restored among them | Both stand: what came keeps its place, and comes straight after what the order puts there | `undo-a-sort-after-another-came.test.ts` “no two have one place” |
| M16 | Changed | Taken down | Both stand: the change goes in, and it stays down | `workspace-merge-two.test.ts` “the first takes a page down; the second’s change to it stays down (story 793)” |
| M17 | Put live, or taken down and put live again | Taken down | Asked: accepted by name, it is live again | `workspace-merge.test.ts` “publishing what Main left unpublished is accepted by name first”, `workspace-brought-back-in-both.test.ts` “taken down there and then in Main, it goes live with the workspace” |
| M18 | Taken down | Changed | Both stand: it is down, with the change | `published-together.test.ts`, *edit, then take down* |
| M19 | Made, copied or imported into something | That was binned or deleted for good | Asked: it has lost its place, at the top here. It is moved somewhere, kept at the top or deleted. Restored there, all is as before | `workspace-nothing-lost.test.ts` “it is in the lists, said to have lost its place”, “restored in Main, it is back in it”, `kept-at-the-top.test.ts` “kept at the top level once Main has” |
| M20 | Moved into something | That was binned or deleted for good | Asked: it is shown where Main has it, and is moved somewhere else or its move undone. Restored there, it goes where it was moved | `moved-into-what-main-deleted.test.ts` “can be moved somewhere else, as the publish asks, and is then published”, “goes where it was moved once Main has that back” |
| M21 | Moved A into B | B moved into A | Asked: refused, naming both, until one is moved elsewhere | `workspace-publish-answers.test.ts` “moved beneath one Main has put beneath it since” |
| M22 | Made, moved or renamed beside others | One of that name made there | Both stand: a page that comes second takes a free name, and comes after | `page-names.test.ts` “at a merge, beside a page Main gained since, made, renamed and moved”, `workspace-made-last.test.ts` “two workspaces that each add one publish in either order” |
| M23 | Imported | The same package imported | Both stand: it is one item. Where the two put it in different places, or changed it differently, it is asked about | `imported-in-both.test.ts` “what the workspace makes in it is in it once published”, “in different places, the publish asks which” |
| M24 | Binned or deleted something | Something was put in it | Asked again, where it was agreed to already: it goes along, and is counted | `publish-says-what-goes.test.ts` “counted at every level, and asked again once there is more” |
| M25 | Binned or deleted something | Something in it was moved out | Both stand: what was moved stays where it went | `beside-a-branch-that-goes.test.ts` “stays where it went” |
| M26 | A restore that waits | Restored, by a server of an earlier release | One stands: the first. The change is refused, and is discarded | `restore-is-a-change.test.ts` “one restored in Main meanwhile, as an earlier release beside this one does: it is refused” |
| M27 | A revert that waits, and bins it | Something in it was moved out, or binned by itself | Both stand: that stays where it went | `beside-a-branch-that-goes.test.ts` “an undo that bins it leaves what was moved out of it where it went”, “an undo that bins it leaves what was binned out of it in the bin by itself” |
| M28 | A revert that waits, and bins it | It was changed, or something was put in it | Asked: as M9 and M24 | `beside-a-branch-that-goes.test.ts` “an undo that bins it is refused where it was changed”, “an undo that bins it asks again where something was put in it” |
| M29 | A revert that waits, and brings it back | What it goes back into was binned or deleted | Asked: refused, naming it, until that is restored | `beside-a-branch-that-goes.test.ts` “an undo that puts it back is refused where what it was in was binned” |
| M30 | The deletion of a Library folder that waits for approval | Something was put in it | Both stand: the folder stays with that, and is named. What it held goes | `library-folder-deleted.test.ts` “it is kept, and named, where something was put in it since” |
| M31 | The deletion of a Library folder that waits for approval | The folder was moved or renamed | Both stand: it goes from where it is now, under the name it has now, and the answer says so. It isn’t asked about, as a page, media or a Library item is (M8). It stays, and is named, where something was put in it since | `library-folder-deleted.test.ts` “moved or renamed since, it goes from where it is, and the answer says so (story 1302)”, “it is kept, and named, where something was put in it since” |
| M32 | Changed, moved or restored | The days of the recycle bin passed | One stands: the work here. What was changed, moved or restored here stays in the bin while this is open, with what it is in there | `bin-expires.test.ts` “stays while an open workspace has edited”, “an open change restores stays while it is open” |
| M33 | Set for a time | Anything above that is asked about, in another set for a time or about to be published | Asked as it is set, or before the other is written: *mine* or *theirs* for a field, a place, a deletion, and live or not | `scheduled-clash.test.ts` “clash by the field both take differently, a delete, a place, and live or not”, “deleted, moved elsewhere or taken down is; the same done by both is not” |
| M34 | The deletion of a Library folder that waits for approval | An item was moved out of it | Asked about the item, as M8 is. The folder goes either way | `library-folder-deleted.test.ts` “an item moved out of it since is asked about, and goes from there (story 1302)” |

### A change from another site, and this one

“There” is the site the change was made on. A conflict is settled in the change’s own workspace here, or sent back.

| Row | There | Here | What comes of it | Held by |
| --- | --- | --- | --- | --- |
| S1 | Made | — | Both stand: it comes straight after the nearest item that it comes after there, and the others keep their order | `content-locked.test.ts` “pages that arrive in another order end in the order they were made in, and a reorder follows” |
| S2 | Made, renamed or moved | Another page has its name there | Asked: one of the two is given another name | `change-transfer.test.ts` “a new page arrives; one made separately at the same address is a conflict” |
| S3 | Moved | Moved somewhere else since | Asked: a conflict, and it stays where it is here | `content-locked.test.ts` “a page moved there and moved somewhere else here since is a conflict, and stays” |
| S4 | Moved into something | That is below it here | One stands: where it is here. It is said | `change-transfer.test.ts` “story 1039: a page the change moved into what is below it here is said, and stays” |
| S5 | Put in order | Put in another order since | Asked: a conflict. Where the content here is locked, the order there stands | `content-locked.test.ts` “a reorder the serving copy made since is a conflict”, “where content is locked a reorder is applied over another order; a merge keeps the place of a page it made” |
| S6 | Binned or deleted for good | As it was | One stands: it is in the recycle bin here, with what is below it here. Nothing is deleted for good by another site | `content-locked.test.ts` “one moved to the bin is binned with its history and branch, and the restore takes it out”, “one deleted for good is binned; one already in the bin needs nothing; its address is free” |
| S7 | Binned or deleted | Changed since, or in use | Asked: a conflict, and it stays until that is settled | `change-deleted-there.test.ts` “it is a conflict and stays”, `content-locked.test.ts` “an old version naming the page does not hold it; a value in use does” |
| S8 | Changed | In the recycle bin | One stands: the change, which takes it out of the bin. One that was changed in the bin there stays in it here | `content-locked.test.ts` “a later change to a page binned here takes it out, edited and published”, `change-transfer.test.ts` “in the bin on the other site alone, an edit takes it out (story 430)” |
| S9 | Restored | In the bin, or deleted for good | One stands: it comes out, or is made again, with what is below it, where it is there | `put-back-in-main.test.ts` “is restored on the site that takes the change”, “is made again, with what is below it, where it was deleted” |
| S10 | A Library folder binned | Something else is in it | Both stand: the folder stays with that, and is named. What it held there goes | `change-deletions-carried.test.ts` “it stays with that, what was in it goes, and the answer names it” |
| S11 | A Library folder restored | Deleted for good | One stands: with nothing in it, it is not made, and is named. With something in it, it is made for that | `change-deletions-carried.test.ts` “one with nothing in it, deleted there for good since, is named”, “one deleted there for good since is made again with what is in it (story 1279)” |
| S12 | Reverted | Taken already | One stands: the revert is taken as any change | `change-undone-elsewhere.test.ts` “one undone there by a published undo is brought with it, in the order they were made” |

### A file, and the site

An import, compared with what the last import of the item left.

| Row | In the file | Here | What comes of it | Held by |
| --- | --- | --- | --- | --- |
| F1 | Somewhere else | As the last import left it | One stands: the file’s place | `content-import-three-way.test.ts` “a node the bundle moved and reordered follows it” |
| F2 | Anywhere | Moved by somebody since | One stands: where it is here. It is named, and the file’s place is taken if that is asked for, or by a replace | `imports-land-in-place.test.ts` “where no import placed a page, one that stands elsewhere is named”, “a replace puts each page where the file has it, whatever was imported before” |
| F3 | In another order | In the order the last import left | One stands: the file’s order, in the places that those it has hold here | `import-order.test.ts` “a new order in the bundle is taken, in the places those it carries hold” |
| F4 | In any order | Put in order by somebody since | One stands: the order here, but for a replace | `import-order.test.ts` “an order only the site changed stays, but for a replace, whose undo puts it back” |
| F5 | There | In the recycle bin | One stands: it stays in the bin and is named. A replace takes it out | `imports-land-in-place.test.ts` “staged, a page in the bin stays there, and is named with the change that waits”, `site-replace.test.ts` “a replace takes back the pages its file carries that are in the recycle bin here” |
| F6 | In something the file lacks | That is here, or nowhere | Both stand: it goes in that where it is here, and at the top, named, where it is nowhere | `imports-land-in-place.test.ts` “a new page goes below its parent here, which the file lacks”, “one whose parent is nowhere goes to the top level, and is said to” |
| F7 | In, or to go in, something | That is in the recycle bin | Asked: refused until that is restored, or another place is named | `import-into-the-bin.test.ts` “nor is it staged into a workspace”, `content-import-three-way.test.ts` “a move beneath a page left in the recycle bin stops the import, and nothing is written” |
| F8 | Not there | There | Both stand: it stays, as the file says nothing of it. A replace bins it | `import-leaves-the-rest.test.ts`, `site-replace.test.ts` “--replace makes the site the file’s, recycling what it lacks, and reverts” |

## Known limits

- **A deletion for good in Main takes the workspaces' edits of that item with it.** Every version of the item goes, those of the workspaces too, and each workspace keeps only its name. Reverting the deletion brings back what Main had. Story 1088 keeps the edits, for the second answer of M6.

## If a workspace had one *Delete*

Story 1323, for 0.119.0. A workspace has no recycle bin of its own: one *Delete*, which puts the item in Main’s bin at the publish. Nothing would be deleted for good by a publish, and undoing it in the workspace would bring the item back with the workspace’s own edits. Of the 115 rows of two that meet:

- **5 go:** U11, W4, W6, W9 and M11. Each is there only because deleting for good comes out otherwise than binning. U11 still holds for the changes published before, for as long as they can be reverted.
- **2 come out otherwise:** T2, where the edits come back too (story 1324, undo and redo by step), and U12, as only Main would delete from the bin.
- **18 say the same with one word fewer,** “binned or deleted”: U15, U16, U32, U34, W5, W10, W11, W12, W13, T4, T6, M8, M9, M12, M24, M25, S6 and S7.

Of the 20 rows of the first table none goes. `delete` keeps its half in the recycle bin, and `bin` is what *Delete* does.

## For the maintainer

**To be decided:** nothing. M6, M8 and M31 were decided on 2027-01-01.

**The three differ for no reason of their own.** A binned branch is reverted after one item of it was moved out, or binned by itself, since. For pages and media the revert goes on, leaves that item and names it (U30). For a Library folder it is refused (U31). It comes of how each is kept: what goes to the bin with a page has no row of its own in the change, and an item of a Library folder has one, so its later change counts as one in the way. Either can be made as the other:

- **The Library as pages and media:** the revert passes over the later change of an item that only went with its folder, where that change moved it, and leaves and names it as it does a page. One that was changed there still stops it, as it stops a page’s.
- **Pages and media as the Library:** the revert asks of each item that went along whether it was moved or binned since, and is refused if one was. The person then has to revert that first, though it is in nobody’s way.
