# Changes

- **A change** is what alters Main. It is there from when it is begun, under one id, and says how it stands: open, scheduled, not published,
  published or reverted.
- **A workspace** is where people work on a change: its name, colour, members, comments, preview and link to another site. Each has one change.
- **A change with no workspace** is what was done in one step, or staged from another site. It is listed with the changes, never among the workspaces ([below](#a-change-with-no-workspace-story-1148)).

[Workspaces](workspaces.md) are described on their own. What is published in Main is recorded here, whether it came from a workspace or not.

**One that takes long** is waited for as a job (story `1257`): the page may be left, and the command asks on until it has ended. See
[operations](operations.md) and, for a client of one's own, "Jobs for changes" in [the remote protocol](remote-protocol.md).

## From begun to reverted (story 1147)

| State | |
| --- | --- |
| `open` | being worked on, waiting for approval, or approved |
| `scheduled` | it has a time, its own or its release's, whether or not something is in its way |
| `not-published` | its time went by and it was not published |
| `published` | it is in Main |
| `undone` | it was published, and was reverted since |

A workspace's change has the workspace's own key as its id, from when the workspace is opened to after it is reverted (`changeKeyOf` and `changeStateOf`,
`packages/data/src/workspace-change.ts`). Nothing is stored for it: it is read from the workspace until it is published, and from the recorded change after. The exceptions:

- **Staged as it came from another site,** it has the key it had there. Made a workspace with *Edit in workspace*, it is a change of its own (story `458`).
- **In a linked workspace,** each end has its own.
- **Published with others,** in a release or together, it becomes part of one change that holds them all, with an id of its own. Until then each has its own. Asked for by a
  workspace's key, the change that holds it is answered.
- **Staged again after it was reverted,** it has the same `key`, and the id goes on naming the one reverted. The one waiting is asked for by its workspace's key,
  and has an id of its own once it is published.
- **Published together in no release,** which change holds a workspace is known from what was told of its publish. Once that has been cleared away, the workspace says no change.

An import that is expected (story `690`) has no state until it comes.

**Who sees one not published yet:** whoever may open its workspace, or, where it has none, whoever may [act on it](permissions.md#a-change-with-no-workspace-story-1148). To anyone else it isn't there: the list leaves it out, and its id is answered 404. Of what it holds, a page, media item or
Library item the reader may not open, there or in Main, is left out, but for whoever decides its request. A published change is for everyone with Content, and names its workspace only
to its members, administrators, and everyone where the workspace is shown to all editors.

**From the command line:** `crombolo changes --state open`, `scheduled` or `not-published` lists those not published yet, `crombolo changes <id>` shows one in any state, and `crombolo workspace status` gives
the workspace's change. With no `--state`, `crombolo changes` lists what is recorded, as before. `--state` is refused before anything is sent to a site on an earlier release (`change-states`).

## A change with no workspace (story 1148)

What is done in one step makes one: it is whole from the start, so there is nothing to work on. A change staged from another site is one too, until somebody edits it. It is
stored as a workspace is, marked `change_only` in `workspace`, or read as one where it was staged as it came and isn't linked, so what an earlier release staged needs no rewriting.

- **Made by one function,** `inOneStep` (`packages/server/src/change-only.ts`). It opens a workspace, does the work in it and marks it last, so one that is marked holds all of its step. Refused, failed or with
  nothing changed, it leaves nothing. Stopped partway, it stays as a workspace of whoever began it.
- **Known by its id.** Several may have one name, and none takes a name from a workspace.
- **Read only.** It can be renamed, has no colour, members or comments, and nothing more goes into it: anyone who tries is told to use *Edit in workspace* (`CHANGE_READ_ONLY`).
- **Its conflicts with Main are settled on it** (story `1333`), on its page and by `crombolo workspace conflicts` and `workspace resolve`, which take its name or id. It stays a change with no workspace. Whoever may act on it may choose, field by field, what they may change
  (`settling` and `settleRefused`, `workspaces.ts`). Scheduled, sent or in a release it is refused, so that nothing approved changes after its approval. Its page shows the conflict then too, with what to do first (`resolvedAfter`).
- **Published, scheduled, sent for approval, withdrawn and discarded** as a workspace is, by the same routes. Workflows cover it, a release may hold it, and it is handed over when its
  owner leaves. One from another site is applied or rejected as before.
- ***Edit in workspace*** makes it a workspace, with a number after its name where that is taken, and whoever pressed it in it. Scheduled, sent or in a release, it is refused, saying what to
  do first. From then on it is a workspace like any other, emptied or not.
- **Left out** of the workspace lists, the switcher, `crombolo workspace list` and `--workspace`. `GET workspaces` answers it, marked `changeOnly`. Approvals, *Releases*, conflicts and what is checked before a
  type or language is deleted see it. `tests/open-workspaces-read.test.ts` lists each place that reads them, and which it does.

| Command | |
| --- | --- |
| `crombolo changes publish <change>` | publishes it, or schedules it with `--at`; `--accept` and `--without-approval` as for a workspace |
| `crombolo changes unschedule <change>` | takes its time off |
| `crombolo changes send <change>` · `withdraw <change>` | sends it for approval, and takes that back |
| `crombolo changes request <change>` · `send-back <change> --note <text>` | asks the groups that may to publish it, and sends one asked for back (story `1138`); `withdraw` takes a request back too |
| `crombolo changes discard <change>` | discards it |
| `crombolo changes edit <change>` | makes it a workspace |

`<change>` is its id, or its name where only one has it; two are refused with the id of each. For a workspace's change the command to use is given. `crombolo workspace publish <name>` still takes a staged change by name.
A site on an earlier release is refused before anything is sent (`change-actions`).

### Restoring is a change (story 1151)

*Restore* in the recycle bin, `PUT recycle-bin/…/restore`, the protocol's `recycle-bin/{key}/restore` and `crombolo recycle-bin restore` each make such a change, named *Restore* and the item's name, and publish it at once. It holds the one thing that was restored, with
all that was deleted with it. What else the same change deleted stays in the bin, where reverting that change would bring all of it back. The answer has the change as `change`: `id`, which `crombolo revert` takes, `key` and `name`.

- **To where it was,** it has its place among the others again, as the change that deleted it kept it, and what was put there since comes after it. Where no change says, as of media deleted by hand, and in a place that is named, it is last.
- **On another site,** the change is staged with what is restored straight after the item that comes before it on the site it is from, whatever else the same workspace brings: an order, another item restored or one made, staged before it or after (story `1298`).
  What the workspace gives a number makes way for it only by another number of the workspace's, and only where it is in the way; what is Main's makes way at the publish. `numbersAround` (`packages/server/src/place-restored.ts`) decides it from the order that is wanted and the numbers there are.
- **On another site that had deleted it for good,** it is made again with all that came out of the bin with it: the pages below a page, and what is in a media or Library folder (story `1279`). Media and Library items below are in the change with the version each has; pages below are named beside the page’s place (`along`), and packed as the version each had when the change was finished (`change-brought-along.ts`).
  A Library folder with nothing in it is named there and not made. A site that took such a change while this left out what was below is put right by deleting the item and restoring it again on the first site, and taking both changes.
- **Which place,** on the Management API: with no `target`, or a null one, it is where it was, and the top level where that is gone. `"target": null, "top": true` is the top level itself, for pages and media (story 1154). For a Library item a null `target` is the top level.
- **Unpublished in every language,** with its ids, versions and comments, and the text it had. *Publish* is the step after, as what it uses may have changed.
  One an earlier release binned with a newer draft comes back with the draft's text; what was live is among its versions.
- **Open to nobody it was closed to:** see [who may see what comes back](#who-may-see-what-comes-back). In another place it keeps a rule of its own, and is under that place's rules.
- **Refused, with nothing left of it:** what [`workspaces.md`](workspaces.md#what-is-in-the-recycle-bin-story-1150) says stays in the bin, one whose type is gone or whose sign-in page is in the bin, and one whose place is gone or in the bin, until another place is named.
- **Until it is published nothing in Main differs,** and the item stays in the bin. A second restore of it is refused, naming the first to someone who may open it. One taken out of the bin meanwhile, by a server of an earlier release beside this one for instance, is a conflict:
  discard the change.
- **Reverted,** the item is deleted again, to the bin, with its days from then.
- **A large media branch** is restored by a job, which makes the change and publishes it. The answer is the job's, and names no change.
- **It needs only the right to restore,** and no approval, while it holds that and nothing else: [permissions](permissions.md#a-change-with-no-workspace-story-1148).

`restoreOf` (`@crombolo/data`) says what comes back and where to, `createRestoring` (`packages/server/src/restore-one.ts`) makes the change, and the publish takes it out of the bin (`workspace-merge-run.ts`). A Library folder is taken out before what is in it is placed.
A change is known for a restore by what it holds, so nothing more is stored. A server keeps one to be published later with `restoring(…, { wait: true })`, which nothing in the back office asks yet.

### Deleting a Library folder is a change (story 1273)

*Delete* on a Library folder with items in it, `PUT element/folder/{id}/move-to-recycle-bin` and `crombolo content delete library:/<folder>` make such a change, named *Delete* and the folder's name, and publish it at once. The folder and all that is in it are in the recycle bin as they stood in the
Library, and restoring the folder brings all of it back. An empty folder is deleted in Main as it was, with no such change. In a workspace a folder with items in it is still refused.

- **Refused where an item in it is in use,** at any depth, in one sentence that names the first three and one thing that uses each. In use is what *Used by* shows, but for what is in the recycle bin (story `1354`): the values Main has now, or, for a change made a workspace, that workspace's over Main's. What is used only by others in the same folder is not in use,
  and neither is what only another workspace uses, nor what only something that the change itself deletes does.
  So a page restored later, when the folder is gone, lacks what it used, as it does where a single item was deleted. What the reader may not open is counted and not named.
- **Asked twice:** before the change is made, and in its publish's transaction (`folder-in-use`, which can't be accepted). An item that starts to be used in between, by something restored from the recycle bin too, refuses the publish in the same words.
- **It asks for the right to delete** the folder and each item in it. The change of somebody who lacks one is refused and nothing is left of it.
- **It waits where a workflow covers the Library.** The answer has `waits: true` beside `change`, nothing in Main differs, and the change is sent, published without approval or discarded as any other. A second deletion of the folder is refused meanwhile, naming the first to somebody who may open it.
- **The folder stays, and is named,** where something else was put in it before the publish. What the change deletes goes to the bin by itself.
- **An item of it that Main changed or moved since** is a conflict, as it is for any item a change deletes. An open workspace that has changed one has the conflict its own publish has with a deleted item.
- **Its revert** is below, under [a Library folder deleted](#a-library-folder-deleted-story-930).

`folderInUse` (`@crombolo/content`) makes the sentence from what is in use, `createDeletingFolder` (`packages/server/src/delete-folder.ts`) makes the change, and `takeFolders` (`workspace-merge-run.ts`) bins the folders once their items are there and puts each item back in its own. The change holds a `trash` row in
`workspace_pending` for each item and each folder. It doesn't use `stagedChanges`, which would ask for the right to apply another site's changes.

### Down again at a time

A workspace published with a time to unpublish leaves such a change, scheduled to take down the pages it put up
(story 1117, `docs/workspaces.md`, "Until a time").

## In the back office (story 1149)

***Changes*** is a place in the strip under Content, beside *Workspaces*, for whoever holds Content (`section/content/changes`, `changes-section.js`). It is the record of the site: each change once,
whatever it touched. *Releases* is the calendar, and a History tab is of one page, media item or Library item.

**The list** (`changes-list.js`, its words and rows in `changes-list-model.js`) has *Waiting*, *Scheduled* and *Published*, each left out when it is empty.

- **Each row** has its name, what it does, whose it is or the site it came from, its time, and a tag for how it stands. A row of a workspace opens the workspace; any other, the change's page.
- ***Waiting*** has all that are open, in a workspace or in none. A workspace that changes nothing yet is left out. ***Scheduled*** has those not published at their time first, then those to come. Both are shown whole.
- ***Published*** has the latest 20, those reverted among them, and *Show more* the next 20. It reads from the first again each time, so one published meanwhile leaves none out.
- **One the reader may not open** says whose it is, what it does and its time, and leads nowhere. What it does counts only what the reader may open, and one with nothing they may open is left out.

**What a change does** is worked out by one function, `doesWords` (`packages/server/src/change-does.ts`): "2 pages edited, 1 unpublished", "1 file edited". Each item counts once, by the most that is done to it: deleted, new, brought back,
unpublished, edited, moved. The list, a change's page, *Releases*, *Scheduled*, `crombolo changes` and `crombolo release list` all say it.
A page taken down in one language is unpublished, and one to be put up again is brought back, as one out of the recycle bin is. Once that is published it is edited: the change doesn't record that the page was down. A change that takes pages down at a time (story 1117) counts only those still up: the rest are passed over.

**A change's page** (`change-page.js`, `change-page-model.js`) is at `section/content/changes?change=<id>`.

- **Not published yet:** what it changes, then *Scheduling* ([workspaces](workspaces.md)), then *Edit in workspace* and *Discard* for whoever may act on it. *Discard* asks first, naming all it holds. A scheduled one has no *Edit in workspace* until it is unscheduled,
  and one sent for approval has *View request* and neither of them until it is withdrawn. *Edit in workspace* puts the tab in the workspace it became and shows that.
- **For someone who may not publish it:** *Notifications* and *Request to publish* below *Scheduling* ([workspaces](workspaces.md#request-to-publish-story-1138)). Requested, it says so in the list and on its page.
- **Conflicts with Main** are in *Scheduling*, with both sides of each to choose from, and it is published once they are settled.
- **From another site:** its conflicts first, each answered there by whoever may apply it, then *Apply*, off until they are settled, *Reject*, and *Reject and send back* while there is a conflict.
- **Published:** when, by whom, what it changed, and *Revert* for whoever may. An item in the recycle bin links there, one that has left it is its name alone, and one deleted permanently says so. Reverted, it says when and by whom.
  *Scheduling* stays on one published at a time, one with a time to unpublish, which it says, and one that passed pages over, which it names (`publishedTimes`).
- **A new item** has no link until the change is published, as it isn't in Main to be opened.

**What leads there:** *Publish…* and *Unpublish…* on a page in Main, and *Open* under *In workspaces* on an item (story 1118), which add `&from=<key>`, so that the way back is to that item; a row in *Releases* and in the inbox, what is said after an import, what a publish did, and *See the change* on an entry in History that a publish made. The addresses a published change
(`section/content/workspaces?view=published&change=<id>`) and a staged one (`?workspace=<key>`) had before 0.118.0 lead there too.

*Upgrades and imports* in Settings, what an upgrade or an import found, was named *Changes* until 0.118.0. Its old address leads to it.

## What is recorded

Every change to a site is recorded (story `381`): a published workspace or change, what Main
takes by itself, an applied bundle, a revert, and what changed on disk
outside the back office (story `493`). One history holds them
all, as the runs an applied bundle has always written (`content_transfer_run`), so a
change's pages are recorded the way a bundle's are, and reverted the same way.

## What a change holds

- **Its name, its identity and who made it:** a publish is named after its workspace, made
  by the workspace's owner and applied by whoever published it; a direct edit is its
  author's. Its identity (`change_key`) is the one it will carry to another site (`383`).
- **Each file it touched,** a type's or data type's file included, as a `change_item`
  with its text before and after, kept once by hash in `file_blob` with the workspaces'
  files. A file's versions are the changes that touched it, oldest first; nobody numbers
  anything.
- **Its actions, apart (story 645).** A file under `components/actions/` is a [server action](actions.md)
  module: each of its exports is an endpoint anyone can post to. A change's detail in the
  changes API, a workspace's diff, `PUT changes?check=true` and staging from another site
  answer `actions`, each module the change adds, changes or removes with its actions' ids
  (`changedActions`, `action-modules.ts`); the publish and apply view lists them first under
  Actions, "Anyone can send to these from the site.", and `changes stage` and `workspace diff`
  print them as `action` lines. Since story 723 a workspace's own actions are among them: its
  publish writes them, the change it is exported as carries them, and staging it on another site
  (`PUT changes?stage=true`, `workspace push`) answers them as the check does.
- **Whether each page is live, and was (story 793).** A change's detail in the changes API gives each of
  `pageChanges` its `kind`, `name`, `live` (as it is now), `wasLive` (before the change), `trashed` and `image`,
  which the summary of a publish groups its pages by: Live, Taken down, Still down and Also.
- **Each page it touched,** as the run's `content_transfer_change` rows: the event the
  page was at before, the one it was serving, and the one the change wrote. What each
  language served is kept beside it in `change_published_before` (story 594), read before
  the write, as a publish moves it; a row with no event is a language not live.

## The site's files, listed by hash (story 493)

The model is git's. The files on disk are the working tree: the site runs from them, and
the back office opens and saves them in Main. The database keeps every version of each
by its hash (`file_blob`) and never shows them as files. Between the two is a list.

- **`site_file`** is each file Main holds now, by path and hash: what a workspace
  copies (definitions, `.tsx` and `.ts` under components, `.css` under stylesheets,
  `.js` under scripts, each up to 1 MB), the dictionary as a workspace holds it
  (`content/dictionary.jsonl`) and the settings a change carries (story 544, below), these
  up to 16 MB. Media, the site's own code and public files are not listed,
  and neither is any other file in those folders. So a start records nothing of a public file that is missing or
  was changed by hand. A change that has one holds a line that names its bytes, which are kept in the media store and listed in
  `public_blob` ([workspaces](workspaces.md#public-files-story-1221)).
- **Every recorded change keeps it.** A file item recorded for a change (a publish's, a
  direct edit's, a revert's) sets the list to what the change wrote, in the same
  transaction.
- **A tree is the whole list,** kept once under a hash of its lines (`file_tree`,
  `file_tree_entry`). Each change names the tree it left (`tree_hash` on its run); a
  change that touched no file names the tree before it, so page edits share one. A run
  that names no tree is from before the list was kept.
- **Reconciling** hashes what is on disk and compares it with the list. Each difference
  is recorded with its text before and after, and the list is left as the disk is. The
  disk always wins.
- **A change made outside the back office** is what reconciling records when nobody's
  change wrote the difference: a deploy's new files, an edit in a checkout, a command
  run with the site stopped. It is a change of its own kind (`outside`), named "Changed
  outside the back office", made by the server that found it, and it is listed, shown,
  moved and reverted as a direct edit is.

When it reconciles:

| When | Recorded as |
| --- | --- |
| Start-up, after the schema sync and under its lock | the pending import's change, the expected one's, or a change made outside; not what the folder is only behind on (below) |
| `crombolo types sync`, and any command that applies the schema | as a start-up |
| Before a publish, an export of changes, a site staged as a change, a workspace opening, and a bundle's import or revert | a change made outside, so a save made while the site ran is never folded into someone else's change |
| After a bundle's import, and after its revert | that run's own files |

**An import's files arrive with the restart** (story `685`). A bundle's import or install,
and a revert of one, leaves its run pending (`Crombolo.SiteFiles.PendingRun`) until the next
start-up: the code it brings, a type's `.type.ts` among it, is live only once the server
restarts on it, and a deploy that writes it lands then too. The start-up's reconcile, or the
deploy step's `crombolo types sync`, puts the files it finds in that run's change rather than
an `outside` one, and nothing is pending after it. A start-up that leaves the sync to a deploy
step ends the wait as well; one on older files than the database leaves it for a server on the
new ones. A revert with no run of its own ends its import's wait. A file changed outside the
back office with no import pending is recorded `outside` as before; one changed while an
import waits for its restart is recorded in that import's change.

**An import declared before the restart** (story `690`). A deploy that places a bundle's files
and restarts onto them before importing it declares the import first: `crombolo changes expect
<bundle>`, or `PUT …/changes/expected` on the remote protocol. It records a run for the import
to come, status `expected`, named by the bundle's id (its `bundle_id`, the key the changes list
and the served view know it by). Each start-up until the import, and the deploy step's sync,
files what it finds into that run, which stays expected. The import of that bundle goes into a
workspace (story `1119`), and publishing it takes the files into the publish's change, which is
left pending for the next restart as any import's is. So reporting the import's change served
covers the files the restart found, and that change is the one the import's answer names. The
changes list shows the run with its status, and `crombolo changes` as `expected <bundle id>`; it
cannot be reverted until it is imported.

- **One run is expected at a time.** Declaring another bundle ends the one expected before, and
  declaring the same bundle again answers the run it has.
- **Imported, with nothing left to stage,** as where the files were all of it, it is a finished
  change of the import's, which the import's answer names (`runId`).
- **While its workspace waits,** for approval or a person, it stays expected. It isn't shown as a
  change made outside and holds up no other. Discarding the workspace finishes it.
- **It ends with another bundle** declared or imported (story `1119` changed this end of `690`). What
  start-ups filed into it becomes a finished change of the import that never came: `kind` `bundle`,
  its key the bundle's id, named as the import's workspace would have been, made by whoever declared
  it. Declaring one also ends the wait of an import published before it: what the next restart finds
  is filed under the one declared. An import that fails leaves the run declared, so another try fills it.
  So does an earlier import that was cut short and is finished only now (story `1322`).
- **Somebody can say it isn't coming:** `crombolo changes expect --cancel` (`DELETE …/changes/expected`)
  makes what start-ups filed a change made outside the back office, held back as one, since nobody
  vouches for it.
- A run holding nothing is removed, however it ends.
- **On the site's own machine** the command writes to the database without starting the site,
  so files already placed are not recorded before the run exists.

The first time, the whole list is taken from the files as they are and nothing is
recorded. On a site of several servers, start-up follows the schema sync's gate
(`docs/schema-as-code.md`, "Four rules"): a server on older files than the database
records nothing and leaves the list alone, and so does one that leaves the sync to a
deploy step (`CROMBOLO_SYNC_SCHEMA_AT_BOOT=false`), where `crombolo types sync` keeps
the list.

**A folder that is only behind says nothing** (story `1245`). A server with a disk of its own, or
one started again from its image, may lack a template published since, with the same types. As a
server starts, and before a publish, an export of changes or a workspace opening, each file that
differs from the list is one of three (`nextForOutside`, `outside-decisions.ts`):

| Found | Made of it |
| --- | --- |
| A text Main never had | Recorded as changed outside |
| An earlier text of Main's, or a file Main deleted | Recorded only where this folder is known to have had what Main has now, so somebody put it back; behind otherwise |
| Missing | Recorded only where this folder is known to have had the file; it stays on the list otherwise |

What a folder has had is in a note in it, `.crombolo/files.json`: its listed files by hash, written each
time it is compared and as a publish puts files in it. A folder with no note, or one that can't be
written to, is not known to have had anything. What is left is logged once for each server's run. The
settings and the dictionary are rows, not files of the folder, and the definitions have the sync's own
rule, so both are recorded as before.

A bundle's import and its revert take the folder whole, as does a start-up while an import is pending
or expected.

A workspace opens from the list: each file's base is the hash the site lists, and no
file is read or kept again.


## Storing and collecting texts (story 924)

A text in `file_blob` is named by a workspace's file, a change's item, the site's list or a tree, and
one that nothing names is collected. Both go through `packages/data/src/repositories/kept-texts.ts`:

- **`namingTexts`** stores texts and runs what names them in one transaction, and is the only way to
  store one. On SQLite the transaction holds the file, so nobody collects within it. On Postgres each
  text is held by a shared lock on its row (`FOR KEY SHARE`), so a collect passes it by, and other
  saves of the same text hold it too without waiting. A text that is not there is inserted; where
  another save just did, that one's is used.
- **`collectTexts`** runs once the transaction that asked for it has committed (`afterCommit`), so a
  publish holds no text while it runs, and collecting that fails undoes nothing. On Postgres it takes
  the rows nothing names that nobody holds (`FOR UPDATE SKIP LOCKED`), asks again whether anything
  names them, and deletes the rest. A save waits only for that one short transaction. There it asks with
  `NOT EXISTS`: with `NOT IN` it took five minutes after 100,000 media items were deleted on a site of a
  million, and a publish was refused meanwhile. SQLite keeps `NOT IN`, which it answers from a list it sorts.
- **Beside a server of a release before 0.116.0,** nothing is collected here: that server may have
  stored a text it has not named yet. On Postgres a save here also writes anew a text already there
  that no change or tree names, since the other's delete would take the row it saw. What is left: that
  server's own saves are not safe from its own collecting. A command of an earlier release is
  not seen as a server, so run commands from the new one.

**A text that is lost all the same** is an error naming its file (`LostTextError`, answered 409), never an
empty file or a removed one. A list still names the file, with `lost`. In a workspace, saving the file
again or undoing its changes puts it right, and its publish is refused until then. Main's own files
are on the disk, so its list takes the text back from there. `crombolo health` names each.

**It is nobody else's trouble.** What only lists or counts files asks `textIfKept`, `hasSide` or `sideSaid`, never a side itself: spreading or stringifying a
change with a lost side throws. A lost side keeps what was done to the file (made, changed or deleted), so the same workflows cover it. The workspace
that lost it can't be sent, approved, scheduled or published, each refused by the file's name (`assertKept`, `lostIn`); its review opens and it can be
sent back. At its time a scheduled publish fails with that reason. Another workspace changing the same file, and Main, go on as if it weren't there.

## Settings in a change (story 544)

The settings that are content travel as files the site writes from its rows, as the
dictionary does (`packages/server/src/database-files.ts`, `settings-files.ts`): a JSON line
per item with its `key`, in key order.

| File | Its items |
| --- | --- |
| `settings/seo.jsonl` | search and sharing's `siteName`, `titleSuffix`, `defaultImage` and `notFoundPage`, as set in the back office |
| `settings/extensions/<id>.jsonl` | each setting an extension keeps in the database, but those it declares `secret` |
| `settings/media-access.jsonl` | `rule:<key>`, a folder's or item's rule; `item:<key>`, an item's own read and write policy, but for media a member uploaded |
| `settings/synonyms.jsonl` | each group of words that mean the same in site search ([search.md](search.md#synonyms)) |
| `content/redirects.jsonl` | each redirect added by hand, under its key |
| `data/<owner>/<table>.jsonl` | each row of a table made here, under its primary key (story 549, [data-model.md](data-model.md#rows-in-a-change-story-549)) |

- **What stays with each site:** e-mail (a stored key works only for the provider, address
  and access key id it was entered for), the sitemap, indexing and robots.txt, every
  secret, what the config or environment sets, and the policies of what members uploaded.
- **Changed in a workspace** as the dictionary is: the workspace holds its own copy of a
  file once it changes one, reading Main's until then, and its site renders with its own
  search and sharing and redirects. In Main, each save by someone is their direct edit.
  The settings screens and the `redirects` capability read and write where the request
  works (`settings-edits.ts`).
- **Published by item:** an item changed on one side comes through; one changed on both is a
  conflict, settled by choosing a side.
- **Applied item by item:** an item the file names is written, one it drops is removed, and
  one neither names is left. So media a site made itself, by a member or an extension,
  keeps its policies, and a site keeps the redirects it recorded. A rule naming a member
  names them by key; where the site holds no such member, it matches nobody.
- **An extension's settings** name the extension's version (story 462). Applying them starts
  it again with them on every node (story 825); one the site's code imports waits for a
  restart, which is marked as pending.
- **At the upgrade** a site lists its settings files as they are and records nothing
  (`Crombolo.SiteFiles.SettingsTaken`). The first change a person makes after it, an edit or
  a publish, carries each settings file whole, as items of kind `file-levelled` with nothing
  before; a revert leaves those.
- **On a locked site,** a setting that the change and the site hold differently is no
  conflict but a finding, `settings-overwritten`, one for each file: accepted (by its kind,
  for all), the change's items win and the site's other items stay; or the staged change is
  sent back, carrying the site's own settings files from what the change left, so where
  content is made settles them (story 458).
- **A host sets an extension's secrets** on a locked site through `bundle-manage`'s
  `PUT installed/{name}/settings` (`crombolo extension settings --profile`), which takes
  secret settings only there.

## An applied bundle's change (story 492)

A site file applied to a site is a change (`bundle`, or `replace` for a whole site
applied over one), and since story 493 it holds what any change holds: its pages, and
each listed file it wrote with its text before and after. It is shown, exported, staged
on another site and published there as a publish's change is.

- **A bundle applied before the files were listed** names no tree, and recorded its pages
  alone. Exporting it is refused (`409 bundle-before-files`): moved as it is, its pages
  would arrive without their templates and types. Move the site file it came from, or
  stage the whole site as a change (`crombolo changes stage`).
- **Its revert, and the same bundle again, are changes of their own** (story `1082`). An import is known by its bundle's id, so the same import on two sites is one change. The revert of it, and another import of the bundle, each have a key of their own, so
  another site that has the import takes them too. What was made after another import needs only that the bundle was imported there. A revert recorded by an earlier release has a key of its own as well; another import recorded by one can't be told from the first, and is still held as it.
- **A revert that isn't finished** has no files yet, so exporting it is refused (`409 undo-not-finished`) until the site has put them back.
- **Nor has an import that isn't finished** (`409 import-not-finished`, story `1322`). One that was cut short and then reverted, or cleared by a later import, can be exported, and names only the files that it put in.
- **What it leaves out.** A site file also writes what a change does not carry: public
  files (only where it was written straight into Main, as a new site's first content is), the site's code, and a file of a kind or size the site does not list. Each is
  kept on the change (a `left-out/<path>` item), shown in its detail and carried in the
  exported change as `leftOut`. Staged on another site, every one is a note saying to
  move it with the site's files; nothing is refused for it.
- **A change larger than a site takes** (`CROMBOLO_REMOTE_MAX_UPLOAD_GB`) is refused at
  export (`413 change-too-large`), not sent to fail where it arrives.
- **Pages placed where their type is not allowed.** A bundle's import places a page where
  the bundle has it, whatever the types allow; a publish refuses a page a person puts
  there. So a workspace holding a staged change lists such pages as one finding,
  `misplaced-pages`, naming the first five and how many more: its publish is refused until
  that is accepted, once for them all, and then they arrive where the change has them. The bundle's
  import lists each one too, as a finding that stops nothing (`misplaced`), asked of the
  types as the import leaves them: the site's with the bundle's over them, or the
  bundle's alone for a replace.

## Direct edits

People change these in a workspace, and its publish is the change ([workspaces](workspaces.md#which-place-takes-what-story-906)). Main is still written to directly by the
site's own code, an extension acting by itself, a server of 0.117 beside this one and a push that replaces the site, and by a person for languages, the
dictionary and folders. What follows says how such a write is recorded, and what was recorded before 0.118.0.

A type, a data type, a component, a stylesheet or a script saved straight in Main is
recorded as a change by its author, with the file's text before and after (a type as
the schema writes its file). So are a language (`schema/languages.ts`), a form (its file
under `components/forms/`), and the dictionary, as the file a workspace holds
it in (`content/dictionary.jsonl`, one item per line); a blueprint is listed as a page
is (story 392). A Library item or folder a person deletes, to the recycle bin or for good, is recorded as a page they delete is
(story 930): each item with what was live, each folder with its name and place (kind `element-folder`), as a folder has no versions.
So is media deleted for good, by itself or with the whole recycle bin (story 943, [the files of deleted media](#the-files-of-deleted-media-story-943)).

**Copied, put back or restored** (story 1015). A copy, with all that is below it, an earlier version put back, and what is taken out of the recycle bin are
recorded for pages, media and the Library alike. What has to be published to be seen, a copy or a page or Library item put back as a draft, stays in the person's open change; the
rest finishes it, and `Crombolo.ChangePublished` is raised once. Media and Library folders taken out of the bin come out whole at a site that takes the change, each with its file and in its place,
and are made again there where that site had deleted them. What is taken out of the bin is in a change of its own ([restoring is a change](#restoring-is-a-change-story-1151)). Reverting it puts them back in the bin; it is refused where something was put in one since, as that would go too, or moved out of it and is still out of the bin.
Other acts by hand on media and on what is live in the Library are in no change: making, changing, moving, putting in order and publishing, and moving media to the recycle bin. `NOT_RECORDED` in
`tests/support/operations.ts` lists them, and the pairs and sequences of story 938 fail for any other write in Main that is in none.

A person's edits gather in one change until ten minutes
pass with none (`EDIT_WINDOW_MS`), or somebody else's change takes a page of theirs (story 956); then it closes and the next opens. Their page edits
in that time are listed on it too (story 388): each page as it stood before their first
save there and as they left it. A workflow saved in Main is not: it takes effect at once and
no change ever carries one (story 674, [workflows](workflows.md#where-workflows-are-set-story-674)).

The `crombolo dictionary` commands record theirs the same way, here and on a hosted site (story 864): `set`, `rename`,
`move` and `remove` in the person's open change, `import` as a change of its own. An import closes every open change that holds
the dictionary, whoever's it is, so an edit after it is not kept with one from before and reverting the import takes nothing
else back. The back office's *Import* is recorded as the command's is (story 895). With nobody signed in, they are the command line's own. Each answers the change's id as `change` in `-o json`, for `crombolo revert`. As with any
file, a later change to the dictionary has to be reverted first.

An item is a whole file before and after, so a change never spans somebody else's (story 895): a file recorded in any change, an
edit, a publish, an import or a revert, closes the other open edits that hold it (`#closeOthersOn`, `ChangeRepository`). Their
authors' next edit opens another. The file is read, written and recorded under the schema's lock (`oneAtATime`), which a publish and
a revert take, so two saves at one moment are each kept with their own.

## Over HTTP

At `<backoffice>/crombolo/api/changes`, for people with Content:

| | |
| --- | --- |
| `GET /` `?skip&take` | the changes, newest first: kind (`publish`, `edit`, `bundle`, `replace`, `revert`, `outside`), name, who, when, how many files and pages, `state`, and `workspace` `{ key, name }` for one that is a workspace the reader may open. A revert has `undoes`, and a change that a published revert took back `undoneBy`, each `{ id, name }`. `?state=open`, `scheduled` or `not-published` lists those not published yet instead, in the same shape, with kind `workspace` and `goLive` `{ at }` where there is a time ([above](#from-begun-to-reverted-story-1147)). Each says what it `does`, how it `stands`, its `owner`, the site it came `from` and the time `asked` for with a request. With a `state`, `&others=true` adds those the reader may not open, with no id or name ([above](#in-the-back-office-story-1149)) |
| `GET /{id}` | one, in any state, by its id or its workspace's key: `state`, `workspace` as in the list, each file with its text before and after, each page and what it did (`did`), its `path`, `forGood` where it was deleted permanently, `below` how many went with one it deleted for good, and a direct edit's page saves counted; reverted, `undone` `{ id, by, at, drafts }`, `drafts` the keys of the pages it made that stayed as drafts. `?undo=true` adds `mayUndo`, for the person asking |
| `GET /versions?path=` | a file's versions: each change that touched it |
| `GET /{id}/compare?path=` | that change's version of the file against the file now |
| `GET /{id}/revert` | what reverting it would do, for the person asking, changing nothing: `items` (each with what it `becomes`: `back`, `bin`, `removed` (deleted for good), `unpublished` or, for a language, `empty`, and `below`, how many come back below it), `goes`, `emptied`, `left` ([below](#what-was-below-it-story-931)), `covered`, `inWorkspace`, `atOnce`, `inTheWay`, `says`, `notBack` ([below](#who-may-revert-story-833)). `atOnce` says why it is reverted in Main at once |
| `POST /{id}/revert` `{ accept? }` | makes the change that reverts it: `{ revertId: null, change: { key, name }, notBack, emptied, drafts, left }`. Reverted at once: `{ revertId, notBack, emptied, drafts, left, warnings? }` |
| `POST /check` `{ since?, all? }` | checks what the site shares as a whole (below) |

### Main checked since a change (story 406)

A workspace's check covers that workspace. Once work is published, two workspaces that
each passed can break a page between them, so Main has a check of its own:
`POST /check { since }` renders every page affected by the changes after `since`, a
change's id, as Main serves it.

- **What is rendered:** each page those changes changed, and up to three pages of each
  type and each view whose file they changed, found as a workspace's affected pages
  are. With no `since`, or `all: true`, every published page. Only published pages are
  rendered, and no cache is read or written.
- **As it is now:** a publish tells every node of its views, and a check asked at once
  would render the ones before. The node answering first takes what it has been told
  and reads the views again.
- **"After" is by when a change was last added to,** not when it began: a person's
  direct edits share a change for ten minutes, so one begun before `since` can gain
  items after it. A change still open when it was taken as `since` is not itself
  checked again.
- **The answer** is a workspace check's shape, with what it covered:
  `{ ok, since, upTo, changes, pages, failures, notChecked }`. A failure is a page that
  did not render (`kind: "page"`) or a view that does not compile (`kind: "file"`),
  looked for when a change touched `components/`. `upTo` is the newest change covered.
  Types are not checked, and no compiler starts (story `1058`): `crombolo types check`
  is for that.
- **No more than 500 pages** are rendered in one check; the rest are counted in
  `notChecked`, with any file under `site/` that takes effect only when the site next
  starts.
- **What a check makes of a page** (story `418`), the same in this check, a workspace's
  and the errors `render` notes: a page of a type with no template (as a headless site's
  are) is not checked and does not fail; a page of a type with templates and none chosen
  fails, "It has no template chosen."; a page only members may see is rendered as a member
  of the groups it allows would see it. In a workspace's check that is the rule as the
  workspace has it: one it set, changed or removed, not Main's (story `464`). Each
  failure says what went wrong in words.
- **`notChecked` is a list of `{ kind, item, why, says }`** (story `418`; a list of
  sentences before 0.78.0): `kind` is `page`, `file` or `site`; `why` is `no-template`,
  `not-published`, `over-the-limit` or, while the site is short of memory,
  `previews-paused` (story `699`) for a page, `at-publish` or `at-start` for the rest;
  `says` is a sentence to show.
- **A `since` the site does not hold** answers 404. A change applied from another site
  is known by the key it travelled with as well as its id here.

The remote protocol answers the same at `POST …/changes/check`, and the command line
asks it: `crombolo changes check --since <change>`, or `--all`, exiting 20 when a check
fails.

The workspace routes answer it for Main too (story `447`,
[`workspaces.md`](workspaces.md#main-story-447)): `POST <plugin>/api/workspaces/main/check
{ since?, all? }`, and `GET …/main/pages`, the same pages alone. Each page that fails
there, or in `GET …/main/render`, is one of Main's errors, read at `GET …/main/errors`,
so a tool checks Main as it checks a workspace: `crombolo workspace check shared`.

### Moving a change without the remote

A change moves between copies of a site through the Management API as well, with the
remote switched off (story `394`). These routes take a sign-in token in
`Authorization` only: a person's own, a command-line token, an API user's, or one
exchanged through a provider. A request carrying only the back office's cookie is
refused, so another page in someone's browser can't send one. They don't need the
Content section, only the remote's rights:

| | |
| --- | --- |
| `GET <backoffice>/crombolo/api/changes/{id}/bundle` | a recorded change, as the tarball the remote gives, with `Crombolo-Sha256`. Needs *Pull*. 403 to someone who may not open all it holds, naming what (story `908`) |
| `GET <backoffice>/crombolo/api/workspaces/{key}/change` | an open workspace, as the change its publish will be. Needs *Pull*, and to be in it or an administrator; otherwise 404 (story `660`). 403 to a member who may not open all it holds, naming what (story `902`) |
| `PUT <backoffice>/crombolo/api/changes` | a change, with `?check`, `?stage`, `&into`, `&editable` and `?accept` as on the remote. Needs *Apply changes*, and *Install code* when it carries templates or the site's own code |

- **Its public files** go before it, by the same three routes as on the remote, `changes/files/…`
  ([remote-protocol.md](remote-protocol.md#a-changes-public-files-story-1221)), and `?files=true` on the first two rows gives a file with the bytes in it.
- **The same limits:** `Crombolo-Sha256` is required and checked, and the body is
  streamed to disk up to `CROMBOLO_REMOTE_MAX_UPLOAD_GB`. The rights are checked before
  any of it is read.
- **The same answers,** in the Management API's shape: a refusal is
  `{ message, detail?, refusals? }`; a staged change is `{ workspace, skipped,
  conflicts }`, and an apply its outcome, as the remote answers them.
- **`CROMBOLO_REMOTE_ACCESS` governs the remote alone.** At `off` or `read`, these
  routes still take changes. What holds them is the rights, the setting below and the
  content lock.
- **Applying only by an exchange.** With `CROMBOLO_APPLY_CHANGES_BY=exchange`, *Apply
  changes* is honoured only for a sign-in exchanged through a provider's
  `remoteExchange.applyAudience` (story `364`), here and on the remote alike. A
  person's own sign-in, however their groups are set, can then not stage or apply a
  change, nor publish, open to work in or send back one staged, and the host's tool that
  exchanges for them decides when it happens (story `661`).
- **The record** names the person, as the remote's import does, and a staged workspace
  is theirs.

## Many pages at once

A change can hold hundreds of pages, and a database on another machine takes a millisecond or
more to answer each query. So the four jobs that go through them, export, staging, the publish
preview and the publish, ask about the pages in sets of up to 400 (story 607):

- **Read ahead.** `ReadAhead` (`packages/data/src/read-ahead.ts`) is told which pages a job is
  about to go through. The first time one of them is asked for something, the same is read for the
  rest. `DocumentRepository.reading({ pages })` reads through it, with the statements and the
  mapping a single read uses, so a page reads the same either way.
- **What a read ahead holds is as it stood when first read.** It is for reading only: a write never
  reads through it, and staging drops a page it has dealt with. What no page changes, types,
  languages and property types, is held apart (`settled`) and kept inside the writes too.
- **Writes are held and sent together** (story 615). Inside `onPages` and `writingTogether` each page
  is saved by the code that saves one, but its rows wait in `HeldWrites`
  (`packages/data/src/held-writes.ts`), their ids reserved, and go as a statement or two for all of
  them. Any other statement sends what is held first, so nothing reads a row that is out of date.
- **Staging** saves and publishes up to 100 pages in one transaction (`stageTogether`). If one
  fails, the set is undone: the pages before it are staged again together, and it is staged alone
  (`onPage`), so it is a conflict naming it and the others stand. Moves, deletes and restores are
  done one at a time, after the set before them. A set holds the tree's lock while it is written,
  which is why it is no larger.
- **The publish** is one transaction. What every page leaves for it is gathered (`PagesInHand`) and
  written once for all of them: the audit log, the event outbox, the search queue, whether each
  page is edited, its files, and the word to the other nodes. This happens after the pages are
  written and before anything moves or is deleted, so each event says what it did before. Each
  event keeps the time it was made at.
- **Workspaces in conflict** are looked for once, after the pages are written, asking each other
  open workspace about those pages alone. It was once after every save, over everything the
  workspace held.

`tests/large-change.test.ts` holds that a further page costs none of these jobs a statement, within a
set. `tests/large-change-sets.test.ts` holds that pages saved in sets are what each saved alone is:
anything new that a save writes must be held too, or it is sent for each page. `countingQueries` (`tests/support/query-count.ts`) counts them.

## A server that may not write now

A server behind its database, as while a site is being upgraded, writes no page, and neither does any
server while [editing is paused](operations.md#pausing-editing). A change staged on one is refused
(story 860) with a 503: `server-behind`, for trying again shortly, or with `restart: true` where the server has to be restarted first (story 1109), or `editing-paused`, with the
pause's reason. It is no conflict, and nothing is staged. Other writes to content still answer 409.

- **Asked first**, before a workspace is opened (`assertMayStage`, `staging-unavailable.ts`): staging
  a change or a site, staging again, the checks of both, applying, an exchange between linked
  workspaces and an answer to one of its conflicts, and an import that goes into a workspace.
- **Part way**, it leaves nothing. A workspace opened for it is discarded, with the files held for it.
- **Into a workspace that was there before**, the staging is one transaction, under the locks a
  publish takes, as is one that replaces the workspace its source staged before. Refused, for this or
  for definitions that do not hold together, all it wrote is undone and each file it held is put back.
  A page that fails there is undone to a savepoint and is a conflict; the rest are staged.
- **Any other error is a conflict** naming the page, as it was. One that is not a refusal of the
  CMS's own is logged as an error with the change, the page, the step, and the kind of error and
  where it was thrown. Its message is left out, as it may quote what the page holds.
- **A whole-site push** is refused the same, before its file is taken; one already waiting or under way
  ends as refused, with the code. **An extension's content** is not applied, and the install says why.
- **At the command line** each ends as `unavailable` (exit code 9), with the code in `details` in `-o json`.

## Reverting

A revert is a change of its own, and can itself be reverted. Its pages go back through
the revert a run has (`revertRun`), which refuses where a page was edited since; its
files go back to their text before the change, synced and written as a publish's are. It
is refused where a later change, still applied, touched the same file or page, naming
them; a later change since reverted no longer stands in the way, and neither does a change's own revert that was reverted. The refusal names the page, and nothing is reverted: to go back on that page alone, restore an earlier version from its *History*, or with `crombolo content rollback`. It is refused too where a file is not as the change left
it and no later change says why (story 895): one a deploy or a hand edited, or one an earlier release recorded in two changes that
were open together, which names the other. A definition only laid out differently is the same.
An import a command makes is a change too, reverted here (story `1120`); one written straight into Main, by a release before 0.118.0 or as a new site's first content, is reverted with `crombolo site revert`.

### To have reverted work back

Revert the revert. It is a change to publish like any other, and it holds what the first change did. *Edit in workspace* on its page (`crombolo changes edit`) makes it a workspace to carry on in, which
belongs to whoever pressed it, and is shared by hand. Until 0.118.0 a revert could reopen the work in a workspace as it was made (`toWorkspace`, `crombolo revert --to-workspace`). A client that still sends
`toWorkspace` is refused, 409, with what to do instead, and nothing is reverted.

A revert that is not published yet is discarded, not reverted: `POST /{id}/revert` with its id answers 409 and says so.

A revert is whole or not at all (story 608): its pages, its files and its record are one
transaction, under the locks a publish takes, and files already written are put back if it fails.
A page the change made does not keep a type the revert takes away: it is deleted with it. Any
other page of that type does, and the revert answers 409 naming it, with nothing changed.
Reverting a publish that deleted a type and the items it binned brings back both, the items where they were (story 1026).

A revert leaves each page served as it was before the change (story 594): each language
live then serves the version it served, and one not live then is taken down. A draft the
page had when the change came is put back on top, unpublished, and none of it goes live.
Every step is a new version, so what the change wrote stays in the page's history. A
change from before migration 123 says only whether the page was live: its revert
publishes or unpublishes every language, with the content the change found.

What has come down since stays down (story `1161`, `leavingDown` in `@crombolo/data`). Where the change found a language live and left it live, and it is down now, the revert puts its fields back and
publishes nothing: a page binned with what it was in and restored since, or one its time or the site's code took down. It is the same for each language by itself, for pages and Library items, in Main, in a
workspace and by `crombolo site revert`. What the change took down itself, or put in the bin, goes live again. Which it was is read from what the next change found (`change_published_before`, or what a
binning kept of what went with it). With no change since, a person's edit, a publish or an approval that says nothing of where the item was took nothing down. An import or a revert doesn't say, so reverting one is as it was.

A language the change took down goes live again, alone or with the others (story `1162`). `places/<page key>` says which in `after.down`, for a publish of a workspace and for what was taken down straight in Main; an empty list is none. A page a publish left as it was, text and what is live, is still left alone. The preview says it: `live` of an item is the
languages it is live in again, by name, and an empty list for one that has none. `crombolo revert` and the dialog show it as *goes back, live again in Danish*.

It also puts back where a page was, the order of the pages beside it, and a page the change moved
to the recycle bin that has since been deleted for good, made again under its own key (story 833).
A page it moved or deleted goes back to its own place among those beside it; one changed
before 0.113.0 goes last, as its place was not kept.
Its place is its number among them. Where they were sorted since, it goes back at that number, and what has taken the number comes after it (`givingWay` in `@crombolo/data`, story `1059`): the third is
the third again, whatever is beside it now. It is the same for pages and media, and by `crombolo site revert`; in a change to publish the others are given a place only where they have to give way. The Library is listed by name.
A revert keeps the number an item had where it takes it from, so reverting the revert puts it back before what was put there since (story `1070`). One made before 0.117.0 kept none, and the item goes last.
Items the change put in order take back the order they had in the places they hold now (`inTheirPlaces`, story `1133`), so what was put first or among them since stays there: C, A, B with D put first is D, A, B, C again.
It is refused, 409, where one of its pages was moved, deleted or restored since, or what one goes back under is inside it now.
What a revert does to an item's place, whatever was done since, is in [places](places.md#a-revert-and-what-was-done-before-it). A move the revert needs and can't make stops it, naming the page (story `1039`).

Nothing is put at the top level because what it was in is gone (story `1023`). The revert is refused, naming the item, and so does the preview (`says`): what it goes back into is in
the recycle bin, and has to come out first, or has been deleted, and that deletion has to be reverted first. What it goes back into is named to someone who may open it.

**In the recycle bin** nothing is changed, moved or taken out by itself (story `1150`, [workspaces](workspaces.md#what-is-in-the-recycle-bin-story-1150)). A revert still puts back what a change of 0.117.0 or before did there, or an import (story `1023`):

- what was changed there has that reverted there, unless it was changed again since;
- what a publish moved within the bin, or changed there, goes back to where it was in it, as it was. Where nothing else changes, the revert is done at once (story `1302`);
- what a publish took out of something in the bin goes back to the bin by itself (story `935`), and `left` names it;
- a page that its restore named anew, as another had its name by then, goes back to the bin under the name it had, and `left` says so (story `1312`). Changed again since, it is in the way as any later change is, and keeps its name;
- what was restored and has gone to the bin again since, with what it is in, can't go there by itself: reverting the restore is refused and names it, for pages, media and Library items (story `1060`).

A Library item keeps its own row in the change that binned its folder, so one moved out or binned by itself since is a later change to the same item. That revert is refused, where a page's
goes on and names what it leaves. Media binned by hand is in no change, so there is nothing to revert; binned by a publish, it is as a page.

An item changed in the bin on 0.117.0 or before, and then deleted from it, comes back as it was live, with the text it was given there as a newer draft, into what it was in (story `1060`). For a page binned by itself the revert is
refused, as its change there is a later one.

A publish that left an item's text and what is served as they were has neither to revert, so one that Main has taken down since stays down, and one changed since is in the way of nothing.

A Library folder the change made goes to the bin, with something in it or not (story `1293`). It stays where something else has been put in it since: what the change put in it goes to the bin by itself, and `left` names both.

A Library item, or a folder, moved out of its folder since is not put in the bin by reverting what took that folder out of it: the revert is refused and names it.

A language the change deleted comes back with nothing in it (story `888`): its values, words and hostnames are gone for
good. The preview and the answer list it in `emptied`, and the preview's `items` say it becomes `empty`: a command line older
than 0.116.0 prints that word as it is, and has none for a language in `notBack` (story `900`).

### One after the other (story 956)

The changes made to one page, media item or Library item are reverted one after the other, last first, each once the revert of the one after it is published, and the same from `crombolo site revert` with no `--force`.
`laterRuns` and `isAsLeft` (`@crombolo/data`) decide what is in the way, for the back office and the command line:

- a later change and the revert of it changed nothing between them, so neither counts;
- one reverted by a change to publish still stands, beside that change. The item is free again once what is published and what is saved, where it is and who may see it are all as the
  earlier change left them, in the recycle bin where that change put it there (story `1302`). That isn't so where something else has been put in it and gone to the bin with it since: the revert would bring that back too, so the later change is in the way. If only its text went back, the later change is still in the way. A Library folder is free again under the name and in the place it was left.
  Where the later change is reverted and something is still different, `differsSince` says what, and the refusal has a sentence for each: who may see it, its name, its place, whether it is published, its text;
- a save by hand always counts, whatever it says.

A person's open edit closes when somebody else's change takes a page it holds: a publish, an import, a revert or another person's save. What they save next is a change of its own, and so is their save of a page
or a file (story `1018`) that somebody else has changed since their edit began. Before, the two could each be in the way of the other, and nobody could revert either. An import still asks about a save made by hand in an edit begun
before it, and takes `discard` or `skip`; one made in an edit begun since is in its way, as it was.

A page made and moved to the bin in one open edit stays in the bin when that edit is reverted, as it wasn't on the site before it (story `1018`). One deleted for good, with nothing below it that the edit didn't make too, stays gone (story `959`):
the preview and the answer say *Not back, as this change made it too: "…"*, and the rest of the edit is reverted. An edit recorded before 0.117.0 brings it back as a draft.

**What was in the recycle bin before a change is there after its revert, and so is what the change made** (story `1302`, `undo-to-bin.ts`). Where a change took something out of the bin, or made it, in something it then binned, the revert brings back what it is in and leaves that item in the bin by itself, with all below it. `left` names it. What had been moved into such an item from the site goes back where it was. A revert of a revert that had put something back in the bin deletes it there again.

What a publish deleted that was in the recycle bin before it, by itself or with something the workspace had moved it into, goes back to the bin as the revert is published (stories `1018` and `1119`).

A page deleted for good and put back has lost its versions, so the changes made to it before that can't be reverted.

### Reverting a revert (story 957)

A run, its reverts, their reverts and so on are one family (`familyOf` in `@crombolo/data`). What the first of them did is either here or it isn't, turn about, so `settleStanding` says which stand each
time one is reverted, from the back office and the command line alike: every run that ends in the state the site is now in is `applied`, and every other `reverted`. However many times a change is reverted and put back:

- it is marked as standing exactly when its content is here, so another site's copy of it is skipped, or taken again, as it should be;
- `crombolo site revert --last`, `start --bundle` and the next import act as if neither the revert nor the revert of that had been done. A revert keeps what the import had left for the next one to compare with
  (`imported/<key>`), so that is put back as well. An import that writes over what another left, which had itself written over an earlier one's, keeps the whole
  record it found (the class `over`), so any number of imports are reverted, newest first (story `1018`). A revert puts the record back as it is published. Of an import made before 0.117.0 one step back is kept;
- what a revert took out of the recycle bin goes back there with all that is below it, and a page keeps its name, address and place;
- the change names who reverted it last.

Members and users an import had made are deleted by its revert and don't come back, so a members or users file reverted stays reverted.

A record an earlier release left wrong is put right the next time one of its family is reverted.

### What was below it (story 931)

Deleting something for good takes all that is below it. The change keeps each of those as it stood, as it keeps the one at the top: an item
at `pages/<key>` with the class `below`, holding its draft, what was live beside a newer draft, its place and what each language served
(`keptBelow` in `@crombolo/data`). It has no `content_transfer_change` row, so a server of an earlier release beside this one passes it by, and
a bundle to another site names the top one alone, as before. The top one's own item says `below: true`. How many there are is counted in the change's pages.

| Deleted | Kept |
| --- | --- |
| by a workspace's publish | as it was before the publish. What the workspace edited or moved below comes back as Main had it |
| straight in Main, from outside the bin | as it was |
| from the recycle bin, by itself or by emptying it | in the change that moved it there, or moved there what it is below (`keepBelowInBin`), as it was before the move |
| media from the recycle bin, moved there by hand | as it was in the bin, in a change of its own; emptying the whole bin is one change |

The revert makes each again under its own key, parents first, and publishes what was live. `whatComesBack` in `change-undo-below.ts` decides,
and `left` in the preview and the answer says, in sentences ready to show, what does not come back:

- **made again since under its key:** it is left as it is, wherever it is, and what was below it comes back beneath it there. One that only a workspace has made again isn't there in Main, so the deletion is reverted, and that workspace's is published as a change to it (story `1016`);
- **in the recycle bin by itself,** though it came from there: it is left in it;
- **a media item whose file is gone:** its time was up, or it was deleted permanently (story 943). Nothing is made without its own file. Where nothing else would come back, the revert is refused with that sentence;
- **what is below one of these** that isn't back;
- **everything below, in a change of an earlier release,** which kept the top one alone. How many there were is not known.

The rights are asked of each, where it goes back to. One the person may not open is not named.

#### The files of deleted media (story 943)

Media deleted for good in Main, from the back office, the Management API or `crombolo`, is a change of whoever deleted it: one item, a folder with all below it, or the whole bin, also where
a job empties it in parts. What a member deletes, or an extension or the site's own code, is in none, and its files go at once. A deletion on the command line with nobody signed in is the command line's own
(`COMMAND_LINE_KEY`), and it is the only thing `crombolo` records for media in a site's folder.

The revert brings each back with its names, its place, who may see it and its file, and as it is published its versions: when, whose, which are kept, and each one's file (`versions` in its `pages/<key>` item).
The revert's own workspace doesn't show them, as a workspace holds no versions of Main's. What was in the bin goes back to the bin.

- **Its files are kept for 30 days**, or for `CROMBOLO_DELETED_MEDIA_DAYS`; `0` deletes them at once. It is the same for media deleted by a publish. The transaction that deletes the items notes their files; once it has
  committed each file nothing else names is moved to `.deleted/<uuid>/` in the media store (`deleted-media.ts`), with a `Crombolo.MediaFileKept:<hash>` row in `key_value` saying where it is and until when.
- **Nobody is served one** by the site, at its old address or another. A store that serves its files itself, such as a public bucket, serves one to whoever knows its new place, which has a random part nobody can guess.
- **A revert copies them back** before it starts, and takes them away again where it is refused. A kept copy stays for its time, so a workspace the revert was held in can be dropped and the change reverted again.
- **Every hour** one server at a time deletes those whose time is up, finishes what a stopped one had begun, and takes away what an unfinished revert put back.
- **Publishes before 0.117.0 left the files where they were.** The first of those jobs finds them in the changes that deleted media, and keeps for the same time, from then on, those that no item, page, version or open workspace names.
- **`crombolo recycle-bin empty --media --permanently`** deletes the files at once, and those still kept of media deleted before unless `--older-than` is given. *Changes* still lists the deletion; its revert is refused, *Not back, as its file was deleted for good*,
  as it is once the time is up. Erasing all that a change holds of an item is story `1036`.

#### What goes from the recycle bin by itself (story 1152)

Pages, media, Library items and Library folders go from the recycle bin once they have been there for 30 days, with what went there with them. `CROMBOLO_RECYCLE_BIN_DAYS` (`recycleBinDays`) sets the number; `0` turns it off. Another site that has a change of this one's counts its own days.

- **From when:** the day it was deleted, or the day the site first ran with this on, where that is later. Nothing goes sooner than that after an upgrade, or after it is turned off and on. The first server to start writes the day as `Crombolo.RecycleBin.ExpiresFrom` in `key_value`, and one that starts with it off removes it.
- **The change that deleted it** can still be reverted, as after the bin is emptied. What is in no change, as media moved there by hand, is kept in a change of the run's own, *Removed from the recycle bin after 30 days*, made by nobody. Its revert puts it back in the bin. The files of media are kept `CROMBOLO_DELETED_MEDIA_DAYS` from the day it goes.
- **What stays past its days:** what an open or scheduled change restores (story `1151`), what an open workspace has edited or moved, or holds such an item below it (story `1329`), what the site needs, such as a sign-in page, and what an extension protects. It is asked again every hour, and the log says each reason once.
- **An open workspace that edited it** keeps it there, with the edits, until the workspace is published or discarded or the change is undone in it. Somebody who deletes it from the bin, or empties that, still takes the edits with it, and the workspace is asked at its publish.
- **Who hears of it:** the audit log has each deletion with *Removed from the recycle bin after 30 days*, by nobody. Webhooks are told of each item deleted, not of the bin emptied.
- **Several servers:** one has the turn at a time (`Crombolo.RecycleBin.Expiring`), for ten minutes unless it says it is still there. Each item goes in a transaction of its own that asks again whether it is due, so a server that stops leaves whole items, and the next goes on. A large media folder goes in parts, as when the bin is emptied, and the next run finishes one left part-way.

#### Below what went to the recycle bin (story 934)

The bin takes a whole branch down and leaves its versions. So a change that moves an item there names each item below it, before the move:
an item at `pages/<key>` with the class `binned`, holding its latest version, what each language served, its place and its `limits` (`binnedBelow` in
`@crombolo/data`). One the same publish had also edited or moved is kept whole too, as Main had it. None has a `content_transfer_change` row, and a
bundle to another site leaves them out, as above.

The revert takes the branch out and serves each again by the versions it was served by, with a newer draft beside it (`serveAgain`). Where a version is no longer
the latest or the live one, it is brought back as a rollback brings it. One that was moved out of the bin since, as an import does, or binned by
itself, is left where it is, and `left` names it with what is below it (story `1060`): what a later step did stays. Such a revert keeps a row
for each page that comes back, `unrecycle` or `create`, so that it can be reverted in its turn. In a workspace, a page made beneath one that the workspace
takes out of the bin goes there with it.

One changed in the bin since, on 0.117.0 or before, is in the way, named, as its revert would lose that (story `1017`). So is a Library item changed there, whether it was
binned by itself or with its folder. `crombolo site revert` asks about it as it does about any other (`edited-since`).

**A Library folder goes to the bin whole and comes back whole** (story `1017`), whether the back office, a revert, `crombolo site revert` or a publish's revert moves it. A folder
a publish made for what was imported is in its change, so the revert takes it too, unless something else has been put in it since: then it stays, and what
the change made goes by itself. A workspace doesn't show folders it will move, so the revert's publish takes them out or bins them, with what is in them, and `left` names any that stay. An item deleted out of the folder while it
was in the bin comes back into it, live as it was, with any text it was given there.

**Binned by itself while the folder was there already** (story `1065`), a Library item or folder comes back into the folder with the revert that takes that out, as its row in the change says. Reverting that revert
puts it at the top of the bin again, not in the folder: the revert keeps in `places/` that it was there by itself (`aloneInBin` in `@crombolo/transfer`).

Restored by hand, a branch is all drafts (story `919`).

**Something reverted while a page is in the bin can't make it live** (story `1084`). Where the change took it down, in a language or whole, or published it anew, the revert puts its text back, and `left` says *Not live again, as it is in the
recycle bin: "…". Publish it once it is out.* The preview says so too. One the change left live as it was isn't named.

A change recorded before 0.116.0 names none of those below. They come out as drafts, and `left` says so.

#### Changed more than once by one publish (story 1011)

A workspace can edit, move, bin and delete parts of one branch, and its publish does those one after the other, the moves first (story `1021`). Its change keeps each item
as Main had it before the first of them, whatever was done to it on the way. `TakenFromMain` (`workspace-merge-taken.ts` in `@crombolo/content`)
reads all the publish may take away before it writes anything, and once it is done records what became of each:

| It ended | Its change has |
| --- | --- |
| deleted by itself, or in the bin by itself | a `recycle` row and its own item, at the place it had in Main |
| deleted with something above it | an item with the class `below` |
| in the bin below another that went there | an item with the class `binned` |
| in the bin as before, elsewhere in it | an `update` row and its place |

So the revert puts each back where Main had it, under what it was below, with what it served and its members-only rule. One that went to the bin
below something the workspace made comes out alone, and what was made stays in the bin. Where the page it was in is gone for good and isn't coming
back, it goes to the top level. The order of what is below an item in the bin is kept as any other order is. Reverted in a workspace, one made again
takes its place too (`backInPlace` in `change-undo.ts`): where that is between others, the workspace holds an order for all of them.

#### Who may see what comes back

What a revert brings back is open to nobody it was closed to before. Each item a change removes, the top one and those below, is kept with its
`limits` (`keptLimits` in `@crombolo/data`): a page's own access rule and the nearest one above it, a media item's or folder's the same with its own
read and write policies, and a page's hostnames. They are read before a publish changes or drops any rule. A renamed
member group is renamed in them (story [`850`](data-model.md)). `limitsBack` decides how each comes back, and `putLimits` sets it in the transaction
that makes the item:

| What it had | It comes back |
| --- | --- |
| a rule of its own | with that rule, naming its groups and members as it did. One deleted since is still named, so it lets nobody in |
| a rule whose sign-in or no-access page is neither there nor coming back | a draft, with no rule, and so is what the rule covered below it. Said |
| a rule on a page above | live where the rule over it now lets in nobody that one didn't. Else a draft, and said |
| a file whose rule stood on a folder above, and that rule is gone or lets more in | with that rule set on itself, as media has no draft |
| nothing said of it: a change recorded before 0.116.0 | a page is a draft; a file is closed to visitors (its read policy is `none`). Said |

The same holds for the other ways back:

- **The revert of a move to the recycle bin** keeps the rule a page has. Taken off or widened while the page was in the bin, it is put back as it was; where the
  rule above it now lets more in, the page is a draft. A move recorded before 0.116.0 says nothing of rules (`limitsSince` in `@crombolo/data`).
  The page comes out live, with the rule it has, unless something says that who may see it has changed since the move: a rule set or taken off, in the audit log or a
  later change, on the page or on any page above where it goes back to; or a page above moved since, where the rule over it now lets more in. It is then a draft, and said.
  A file is closed to visitors instead. Where the audit log no longer goes back to the move (`CROMBOLO_AUDIT_RETENTION_DAYS`), nothing can tell, so it is a draft.
- **`crombolo site revert`** of a replace asks the same of what the replace moved to the bin, and answers `asDrafts`, those left as drafts.
- **A restore from the bin** leaves a page a draft (story `919`), and puts back a rule it lost, or that was widened, while it was there, on it and on each page below it (story `1151`). One that now lets more in all the same is said, to be looked at before it is published. A file has the rule of the folder it was in set on itself
  where that has been widened, and is closed to visitors where nothing can tell. In another place only a rule of its own is put back: it is under the rules of where it is put, as one moved there is. A workspace that takes something out of the bin does the same.
- **A deletion from another site** is kept by the change it makes here, with this site's rules. A bundle names no rule of what it deletes.

**What goes back in its place** is open to nobody it was closed to either (story `955`). A revert that puts a page's or a file's earlier text back is refused
before anything is written, in Main and in a workspace, from the back office, by `crombolo revert` and by `crombolo site revert`, and says which and why:

| What is in the way | It says | The way on |
| --- | --- | --- |
| the rule it had names sign-in and no-access pages that were deleted for good | *The sign-in or no-access page of "…" has been deleted. Revert that first.* (`access-page-gone`) | revert their deletion |
| the rule that covered it was taken off since, or lets more in: its own, or one above | *"…" would be open to more people than it was, as who may see "…" has changed since. Put that back first.* (`opened-since`) | put the rule back, or revert what took it off |
| it was moved out from under that rule, by itself or with a page above it | *… as it is no longer below "…". Put it back there first.* (`opened-since`) | move it back, or revert the move |

`openedBy` in `@crombolo/data` decides it. It works out who could see each item as the change found it, from what that change and those since kept (`access/`, `media-access/`, `places/`
and the media access file), and compares that with who could once the revert is done. It is as strict as the table above: a rule letting in another group is refused too. A rule taken off by the site's own code makes no change, so it is
read from the audit log. Nothing is refused where the revert shows nobody anything new: the text was a draft, or is what is served already. A page the revert itself makes again counts as there, and a rule naming it is put back
after it.

A rule the change set that somebody has changed since is left as it is now, and named in the preview's and the answer's `left`; `crombolo site revert` answers it in `rulesLeft`. An import that sets who may see a media
item keeps what it found (`media-access/<key>`), so its revert puts that back. One made before 0.117.0 kept nothing, so its revert leaves the rule the import set.

In a workspace a rule is held with the page and goes live with it, so publishing it asks for the right to set who may see a page, as any rule does.
A revert that gives a page it makes again the rule it had, whole, does not ask it.

Hostnames come back too, as the revert is published, where no other page has them by then and their language is there. The rest are said, by the revert as it is made
and by its publish. The revert's workspace doesn't show them, as a workspace holds no hostnames, and a page taken out of it gets none.

Tried with 2,000 pages of 500 letters each: the publish takes about 0.1 s more on SQLite and 0.2 s on Postgres, and the change keeps 2.5 MB (1.2 KB a page). Its revert
in Main takes 3 s and 8 s, and in a workspace 3 s and 9 s.

### A language the change added (story 900)

Reverting it deletes the language from Main as the publish of a workspace that removes one does ([`888`](workspaces.md#languages-the-dictionary-blueprints-and-forms)):
the same plan (`undone` in `workspace-schema.ts`), last in the same transaction, with the user groups and `domains.ts` written
without it. The preview's `items` say it becomes `removed`.

- **Which it added** the change says itself: `languages-added/<code>` among its items, kept when a publish, a revert or a
  save in Settings makes a language Main had not. No list of files shows it. A language that was in Main already, though
  not in `schema/languages.ts`, stays in both. So does each one of a change made before 0.116.0, which kept nothing of it.
- **What goes with it** is in `goes`: `{ id, name, says, accept }` for each that holds anything. `accept` in the `POST` takes
  the `id`, `language-values-dropped` for all, or the `accept` given, which holds only while what is in the language is
  the same. Without it: 409, with what to accept. `crombolo revert` takes `--accept <item>`.
- **Refused** as Main refuses it: the default, one another falls back to, and one that a workspace sent for approval or scheduled
  has changes in, in `says`. Only an administrator reverts one that holds anything straight into Main.
- **In a workspace** it is taken out of that workspace's languages, and all of this is asked as that is published.

### A Library folder deleted (story 930)

A revert brings the folder back where it was, with all that went with it, and what was live in it live. One deleted for good is made again
under its own key, before the items in it. It asks for the rights to delete and move the folder where it goes back. A folder restored since, or whose place
is gone, is in the way.

While the folder is still in the recycle bin the revert is a change to publish, as any other is (story 1273): the folder comes out first, and then what was in it. Once it has been deleted for good it has to be made again, which no change does, so an administrator reverts that in Main at once.

### Library folders

**Made by a change** (story `1293`). An import makes each folder its file has and the site lacks, whether or not anything is in it, blueprints' folders too, each in the one it is in and in the file's order. They are listed as `foldersMade` in the bundle, and with the change that is staged. The workspace names those that nothing goes in, and a change taken by another site makes them there. One in the recycle bin here stays there, and is named. A revert of the change takes the folders it made: those of the Library go to the recycle bin, and blueprints' folders, which have none, are deleted (story `1302`). One that something else is in stays, and is named. Reverting that revert makes the blueprints' folders again, which no workspace can hold, so an administrator does it in Main at once.

| A folder with nothing in it | On the site that takes the change |
| --- | --- |
| Made by the change | Made (`1293`) |
| Put in the recycle bin, or deleted | Put in the recycle bin (`1078`) |
| Restored, and still in the bin there | Comes out (`1078`) |
| Restored, and deleted for good there | Not made, and named. `1078` decides it |

**Taken by another site** (story `1078`). A change names the Library folders it put in the recycle bin, deleted or took out of it: `foldersBinned` and `foldersRestored` in its bundle, each with its key, name and place, outermost first.
`packages/server/src/change-folders.ts` reads and stages them, and `packages/content/src/folders-binned.ts` bins them.

- **Binned:** they wait with the staged change (`foldersBinned` in `stagedChanges`). The publish bins what the change bins, then the folders, then puts each item back in the one it was in, so the bin is as it is where the change was made. Each folder is in
  the publish's own change, so a revert there brings it back. It asks for the right to delete the folder there.
- **With something else in it there,** a folder stays, and is named: in `notes` as the change is staged, and in `warnings` by the publish.
- **Taken out:** the folder comes out of the bin with the workspace, with what is in it there. One whose parent isn't there goes at the top, and one whose parent is in the bin is a conflict. One that isn't there at all is made again only for the items the change says are in it (`folders`),
  and is otherwise named in `notes`.
- **Several staged together:** a folder that one bins and a later one takes out stays where it is, with what went with it.
- A change from a release before 0.118.0 is read as it is now from what it recorded. A site of an earlier release ignores both fields: it bins the items and leaves the folder.

### Who may revert (story 833)

Whoever may publish everything in the change may revert it, on the rights they hold now. There is
no setting. `change-undo.ts` describes the revert as the plan a publish reads, what the change did
and what putting it back does, and asks publishing's own checks of it: `mergeRefusals` for each page
(start nodes, languages, folder and per-user limits), `fileRefusals` for each file and definition.
A page in the recycle bin counts as where it goes back to. Lacking one, the answer is 403
`{ message, refusals }`, in the words a publish refuses with, before anything else about it is said.
The rights and what is in the way are asked again under the locks, before anything is written.

- An agent or a command-line token needs its own grants as well as its person's, as for a publish.
- A change that replaced the site's content, or that holds something other than pages, media,
  Library items, blueprints and files, is reverted by an administrator only.
- On a site whose code is locked, only an administrator reverts a change to code.
- `POST runs/{id}/revert`, which reverts an import, refuses a change made here to anyone but an
  administrator: it is reverted here instead.

### What a revert leaves (story 840)

- **A page the change made** goes to the recycle bin for someone who may delete it. For someone who may take it down
  and not delete it, it is unpublished and stays as a draft (`becomes` says `unpublished`). So does a Library item; media
  asks one right for both. Someone with neither is refused. It is asked of each page where it is: one above a page that
  stays has to stay too, and needs Unpublish as well. A page of a type the change made can't stay, as its type goes.
- **A page, Library item or media item the change made of a type it made too** is deleted for good, with what the change
  made below it, as a page in the bin can't be restored without its type (story `1013`). `becomes` says `removed`. The
  revert keeps each whole, so reverting that brings the type and its items back as they were. It is the same in a workspace.
- **One edited since, or with pages added below it since,** is in the way, as it is for someone who may delete it.
- Where a page that comes back has its name, the draft takes
  another, "Offers (1)".
- **`notBack`** names what does not go back, before (`GET`) and after (`POST`) alike: in a workspace, a draft a page had on top of its live
  version. `POST` answers the pages that stayed as `drafts`. The back office's dialog and `crombolo revert` say both.

### A revert is a change to publish (stories 833 and 1119)

Reverting a change makes a [change with no workspace](#a-change-with-no-workspace-story-1148), *Revert of <name>*, by whoever asks, an administrator too. Nothing in Main changes until it
is published, from its own page or with `crombolo changes publish`. A workflow that covers something in it is asked then. It holds each page at its earlier values, what
the change made as moved to the recycle bin or unpublished, what it moved there as brought back, the earlier place
and order, and each file and definition as it was. If any of it is refused, nothing is made. *Edit in workspace* makes it a workspace, to adjust it first.

- **Named in `notBack`:** a draft a page had on top of its live version. What was live goes back, and the draft is an earlier version of the page below it: its publish neither makes the draft live nor asks about it.
- **Its publish gives back what no workspace holds,** to what it makes again: hostnames no other page has since, a media item's earlier versions, and whose rule says who may see the page. A page with the rule it had, whole,
  doesn't ask for the right to set one. What the change deleted from the recycle bin goes back there. Whatever can't be is named before the revert is made (`left`) and again as it is published (`warnings`).
- **`POST` answers** the change as `change` `{ key, name }`, and again as `undoWorkspace`, which a client before 0.118.0 reads. `inWorkspace` from such a client changes nothing.
- **Something no workspace holds** (a workflow, a member type, a Library folder deleted for good, a whole site brought over): the whole change is reverted in Main at once, its pages too, and only by an administrator. The preview says why
  in `atOnce`, and the dialog and `crombolo revert` list all of it first. Anyone else is refused, 409, naming what it is. So is a change that did nothing but delete from the recycle bin.
- **Last first.** A change stands in the way of reverting one before it, until its own revert is published and left the same thing as it had found it. Where all that are in the way have been reverted, the refusal names each with its revert, and asks for nothing to be reverted first (`undone-since.ts`).
- **Each names the other.** The revert says *Reverts* and the first change's name, from when it is made; once it is published, the first says *Reverted by* and the revert's name, for
  as long as the revert stands: reverting the revert takes that away. Until then the first offers no *Revert* (`mayUndo`), and asking for one is refused, 409, naming the revert (story `1302`). They are links on a change's page, words in the list, and `undoes` and `undoneBy` `{ id, name }` in `GET /`, `GET /{id}` and
  `crombolo changes`. Both stay as published: the tag *Reverted* (`status` `reverted`) is for a change reverted at once, and by `crombolo site revert`.
- **How that is kept:** the workspace a revert is held in has a row in `change_source_staged` naming the change it reverts. Published, it becomes a row `undo:<change's id>` in `change_source` with the
  workspace's key, which only this reads. A revert published before 0.118.0 has none, nor has one taken by another site, so neither says anything there.

## Between sites

A change moves from one copy of a site to another (story `383`), over the remote
protocol's `changes` routes ([`remote-protocol.md`](remote-protocol.md)) or the
Management API's (above, "Moving a change without the remote").

- **A change bundle** is a private package like any site export: `package.json`, a
  `bundle.json` typed `change` with the one integrity hash over everything and the
  package's identity, `change.json`, and the media files it added or replaced under
  `media/`, a File's upload among them under its own `files/` key (story 450)
  (`@crombolo/transfer`'s `writeChangeBundle`, `readChangeBundle`). It carries
  the change's identity, the changes it depends on, the changes it includes (`includes`,
  story `458`, absent before 0.86.0), the extensions whose items it touches at the versions
  it was made with (`extensions`, story `462`, below), each file with its text before and
  after, and each page, media item or Library item with its values, names and
  publishing before and after, matched on another site by key, and a page's members-only
  rule where the change set, changed or removed it (story `460`, below). A page the change
  deleted is kept among its items as it stood, since a delete takes its history.
  Languages, forms, workflows and the dictionary travel as files, blueprints as pages
  (story 392); on the target the dictionary publishes by item, against its rows.
- **A change's media waits for its publish** (story 659). Staged, the files it carries
  are held under the workspace's own key (`.staged/<workspace>/` in the media store,
  which no address reaches) and served only on that workspace's own site; checking a
  change holds none. The publish puts them live, and asks of each one that replaces a
  file already there what changing that media item asks (`media:update` at its place,
  the media start folder). A refused or discarded workspace's are cleared at the next staging or
  publish. Only a file one of the change's items names is taken: any other
  under `media/` is left out, and staging says which.
- **What a publish has yet to put live is noted** (story `960`, `packages/server/src/staged-media.ts`). The publish's transaction writes the
  files the workspace holds to `Crombolo.MediaToPutLive:<workspace>` in `key_value`, and each is ticked off as it is copied. A server stopped
  part way leaves the note: the next to start puts the rest live before it serves a page, and one already running does within a minute. Each file is copied under
  the media tree's lock, so two servers never both do it, and of two publishes that bring the same file the later one's stays.
- **A clear-out of held files** leaves those of an open workspace and of a published one. A workspace it can't find may be of a staging on
  another server that hasn't committed, so it looks again under the lock the staging holds before it deletes.
- **A held file that can't be found** is an error in the log, and `crombolo health` and Settings › Health Check name it, with its workspace, until its item has a file again.
- **The folders above a blueprint or Library item** travel with it (`folders`, story `616`).
  On a site without them it is staged at the top level, and the publish makes the folders, with
  their keys, and puts it there. Discarding the workspace leaves none. Folders already there
  keep their names and places. A change made before 0.102.0 names none, so such an item is a
  conflict on a site without its folder.
- **Its dependencies are named per item:** each item says which change last touched it
  where the change was made, and the change lists those and the changes that made what
  its values refer to. A target missing one refuses only an item that is not as the
  change found it, naming the missing change.
- **Staged** (`?stage=true`), it is a workspace on the target, read-only, its owner
  whoever staged it, named as the change is (story `729`): a pushed workspace's change by the
  workspace's name, any other change by its own name, its key where it has none, with no
  prefix (a site bundle staged from a site takes the workspace `into` names, as before). A name an open workspace there already has, whatever its case, is
  refused before anything is staged (409, `refused: true`, `nameTaken` the workspace's name),
  checked or staged; staged `&into=` a workspace, it takes that one's name and is not refused.
  It is applied whole by its publish or rejected whole by its discard (story
  `457`): nothing is edited in it or updated from Main, and only its conflicts are settled, on its page by
  whoever may apply it (story `1149`), until someone holding *Apply changes* opens it to work in (`POST <plugin>/api/workspaces/{key}/editable`, or
  `editable=true` when staging), after which it is an ordinary workspace and nothing more is
  staged into it but by its link. Each file is put in with the change's *before* as its base and its
  *after* as its text, so the merge goes three ways against the target's now; a file an
  earlier change staged there left as this one found it keeps the base it has and takes this
  one's *after*, so two changes to one file publish as the later left it; each page
  with only the fields the change altered. A field the target changed since, a page made
  separately at the same address (below), a delete of a page edited or still used there, or a
  move of a page moved there since, is a conflict. Its address serves it (`379`), and its
  publish applies it, recording the change under its own key with every change it holds
  in `applied_change` (migration 088), so a change is applied once. One reverted where it
  was applied is still held, as the revert is a change of its own that leaves it `applied` (story
  `1119`), and `changes/held` says so of it in `undone`. Staged or applied again it is skipped, and
  `notes` says so, with `item` `undone`:
  *"Spring sale" is here already, and "Revert of Spring sale" reverted it. To have it back, revert "Revert of Spring sale".* `workspace pull --from` and `workspace open --from` say the same.
  Only one whose revert was done at once, as `crombolo site revert` and what no workspace can hold
  are, is held no longer: staged again it applies again, under a run of its own that
  `applied_change` then names. One made here stays held however it was reverted, so it never comes
  back by another route. Several can be
  staged into one (`&into=`) and applied together. Each is staged over what the ones
  before it left (story `421`): a change staged there counts as held for a later one's
  `depends`, a page is looked for in the workspace before Main, so one an earlier change
  made is changed or deleted there rather than made twice, and staging a change already
  staged there skips it. A page that cannot be staged is a conflict naming it.
- **A site takes no change a copy with the same history must refuse over a name** (story
  `739`). A page made, renamed or moved beside one of its name takes a free one when it is
  written, at a publish too ([architecture](architecture.md#content-writes)), and the change
  carries the name that was saved, so every site that takes the same changes has the same names.
  - **Staging changes no name.** A page a change brings beside one here of the same name, that
    the change did not bring, is a conflict ("was made here too"; "is at the address of another
    page here" for one renamed or moved). It is looked for once the whole change is staged, in
    the workspace as it then is (`namesMet`), so a page the same change renames, moves or deletes
    is in nobody's way.
  - **The page is staged all the same,** and the workspace publishes once either of the two has
    another name (the finding `same-address`, `blocking`): by a change with the rename staged into
    it (`&into=`), by a rename in Main here, or by one made in the workspace, opened to work in.
    Before 0.108.0 the page was left out, and the publish went without it.
  - **A page Main here gained after the staging** is no conflict: the publish gives the page it
    brings a free name, as any publish does.
  - **Two pages of one name from before 0.108.0** stay as they are. `crombolo upgrade check` lists
    them, with where they are and their keys. Their owner renames one, and the change that made
    the second passes on staged with the change that renamed it. `workspace pull --from` brings
    changes one at a time, so it stops at the one that made the second.
  - **Two of one name in one change or one site file** arrive as they are, and stay so.
- **What is here already as it leaves it is held** (story `459`): a file whose text is the
  change's *after*, a page whose fields and parent are as it leaves them, a delete of
  something already in the bin or gone, is staged as nothing, never a conflict, even when
  the change depends on changes this site lacks. So an extension's install, upgrade or
  remove, made on a locked site and then arriving from where content is made, is taken as
  held; edits the change carries beyond that apply as any edit does, and a field changed on
  both sites still conflicts.
- **Refused when it needs what the site lacks** (story `403`): a new page whose content
  type is neither here (by key or alias), in the workspace it goes into, nor carried by
  the change, or whose blocks name an element type found in none of those, is refused
  before anything is staged (409), each named ("needs the document type "event", which
  this site does not have"). Staging, applying and `check` alike. A page whose type is
  here under its alias but another key is staged with this site's.
- **Refused when its definitions do not hold together here** (story `550`): a change
  bringing a definition is built into its workspace as it is staged, and where the site's
  sync refuses the set, the change is refused (409, `refused: true`) and nothing of it
  stays. Each problem is a conflict, `{ change, item, says, file, path, message }`: `item`
  and `file` the definition's file, `says` its path and message. A file importing one the
  workspace and Main lack says so: "imports ../content-types/article.type.ts, which this
  site does not have". Staging, applying, `check` and `changes/from-site` alike.
- **A field the target changed since** (story `439`) is staged with the change's value all
  the same, and the staged change keeps what the change found as that field's base
  (`StagedChange.bases`), so the workspace's publish asks, as it does for a workspace's own
  page: `GET <plugin>/api/workspaces/{key}/publish` lists it with both values, the publish is
  refused naming it, and `POST /{key}/conflicts { page, answers }` settles it, `mine` the
  change's value and `theirs` this site's. A change this site lacks is named beside it.
- **Who may see a page goes with it** (story `460`). A page's state carries `access`
  where the change touched its rule: `{ loginNode, errorNode, memberGroups,
  memberUserNames }`, the pages by key and the groups and members by name, as a site
  export's does but readable, as a change's values are; `null` where it removed one.
  Absent, the change did not touch it, and the target's rule stays as it is, which is
  how a bundle written before 0.86.0 reads. A workspace's publish records the rule before
  and after among its change's items (`access/<page key>`), and so does a rule set
  straight in Main, with the page, closing the person's change as a publish does: it is
  live once set, so it is announced at once, `Kind: access`. Staged, the rule goes on
  the staged copy of the page as a field, `@access`: one the target changed since is a
  conflict like any other (story `439`), locked in a staged workspace, sent back and
  excused by `includes` (stories `457`, `458`). A rule naming a sign-in or error page that
  the target, the workspace it goes into and the changes being staged all lack is refused
  before anything is staged (409), naming the page by key. A group the target lacks is no
  refusal: the rule names it, nobody is in it there until someone is, and the stage and
  `check` answers say so in `notes`, as the publish view does.
- **A page a change makes or takes out of the bin says who may see it,** though nobody set the rule in that change, as a copy is
  given the rule of its original (story `1077`). It is the rule as the change left it: one changed since is read from the change that changed it.
  Every other page it leaves standing says it too, as `rule`, for a site that deleted the page and has to make it again; where the page is there, its own rule stays. **A page isn’t made from a change that doesn’t say,** as one sent by a release before 0.117.0 may not: it is a conflict that names the page. Upgrade the site it comes from, then take the change again.
- **A page a change also takes away** (story `1077`). Its rule goes as `rules: [{ page, before, after }]`, for a page binned by the change or with what it is in, and for one a workspace
  taken while open deletes. The other site puts it on the page in its bin, so the page is for the same people once it is taken out. Where it can't be, the change is refused as above. A page deleted for good by a
  change already published has no rule left to send: in the other site's bin it is for whoever could see it there.
  A rule is taken only where the page is in the other site's bin or goes there, by this change or one before it (story `1375`): where it isn't deleted there, as one changed there since, who may see it stays as it is. So it does where that was changed there since, which is a conflict. The preview and the stage name each such page, in `rules` and in `notes`.
- **An import's change carries it too** (story `604`). An import keeps who may see each page it
  wrote, changed or not, as `access/<page key>`; and where a page it moved stood.
  A whole site staged (`changes/from-site`) carries each page's rule, and edits since
  a date (`changes/since`) the rule of each page made or closed since. Reverting a change puts back
  the rules it found.
- **An import made before 0.101.0 kept no rules.** Its change is exported with `openPages`: the
  pages only members see there, whose rule neither it nor a later change recorded. They are named
  in `notes` by the change itself, the stage and `check` answers and the publish, and by the
  commands. Nothing is closed for you.
- **A page taken out of the recycle bin** by a change comes out of it on the other site too, with what the change did to it besides:
  its edits, its rule, and whether it went live (story `986`). What the other site changed before it binned the page is a conflict
  like any other. A site of a release before 0.117.0 restores the page and leaves its edits, so upgrade the site that receives first.
- **An edit to something in the recycle bin,** made on 0.117.0 or before, leaves it in the bin on the other site (story `1045`). The change says so of each item, as `binned`: whether it was in the bin, by itself or
  in something else, once the change was done, whatever became of it since. What only the other site has in its bin is taken out by an edit carried to it (story `430`). A change with no such mark, from a release before
  0.117.0, is treated as before, and an older site ignores the mark, so upgrade both. A change that edits an item and then bins it carries the deletion: the other site's bin keeps the item as it was there.
  What a revert made again in the bin (story `1018`) is marked `binned` too, and stays in the other site's bin. One that site has deleted for good is made there, not live.
- **Moved and taken down by one change,** an item is moved and down on the other site too, for all its languages or for one (story `1043`). A change published by an earlier release kept the item's place twice; it is read right
  when it is taken from a site on 0.117.0.
- **What is live is told as the change left it** (story `1076`), not as it is when the change is taken: from what each language served when the next change to the page found it. So a change says that it publishes only the languages it
  published, one taken down stays down through what is done to the page next, and a change taken after a later one still says what it did itself. Something nobody recorded since, on a page the change published, is left out of it.
- **An open workspace goes as its publish will leave it** (story `1083`): a page or Library item it made is sent as live, in each language its publish makes live, and is live on the other site once published there. The folders that its publish will make, for what a package
  imported into it put in them, go with it, each item in its own, and so do the folders a change staged in it puts in the bin or takes out (story `1078`). So do the folders with nothing in them that an import staged in it makes (story `1293`). A workspace makes no other Library folder, and renames, moves and bins none: those are Main's.
- **What a publish makes live goes whole** (story `1075`), though an earlier change saved it. `before` and `after` are the page as it was live before and after, each language as it was served, and what languages share as last published. A draft that isn't live
  is left where it was written, as before (story `793`).
- **Several changes staged into one workspace** end the same as staged and published one at a time (stories `1203` and `1207`). A page or Library item that one of them made is weighed as it goes live with the workspace, in each language: a later change that takes it down
  has it arrive down, and a later draft of it is left where it was written, and named in `notes`. A linked workspace's change was weighed against the other end's already, so nothing of it is left behind.
- **What the other site may have instead** goes as `foundAs`: the draft that stood beside `before`, or what was live where `before` is the draft, as in a deletion; for one that is down, how it was last published; each draft that a change found or left here since the last publish, the newest 10; and for an item in the bin, how it was when it was put there. A field there that is as any of them has it was left so by an earlier change, so it
  is no conflict. One that somebody wrote there still is.
- **A revert that puts an earlier version live again** sends what is live, and the draft it leaves beside it as `draftAfter` (story `1076`). The other site publishes the one and then saves the other over it, as part of the same publish, so its change reverts both. The draft
  is dropped where what went live there isn't what was staged, as when somebody edits the staged workspace. An older site ignores it, and has what is live alone. Its files go with it. The stage, the preview and the publish view name the page.
  Whoever publishes it needs what saving that draft in Main would: *Update* at the page, and each language the draft changes.
- **A draft in a language that isn't published** arrives as a draft, with what else the change did (story `1044`). What is live on the other site and wasn't where the change was made is left as it is, and named in `notes`.
  A page whose draft an earlier release left out is deleted with nothing asked: the site knows that the change before the deletion was applied there, and that nothing written to the page since it was made there was written on that site.
  One edited there, before the last change taken or since, is a conflict (story `1129`), and so is one whose first versions were cleaned up, where that can't be told. Where several changes were
  applied at once it can't tell, and the deletion is a conflict, as it is for a draft somebody wrote there.
- **An item in several languages** is compared by its name in each (story `1048`). A change also gives it one `name`, for what is said of it, and each site has its own idea of which language that is in, so that name is compared only for an item with no languages.
  Where the change is taken, what is said names the item in that site's default language, if it has a name in it.
- **A change that does nothing of what it holds** says so in `notes`, *changes nothing here, so it is not counted as applied*, and can be taken again (story `1043`). One whose result the site has already is still counted.
- **Edited and then deleted in one workspace,** an item goes as a deletion alone, `before` being what Main had, from an open workspace as from a published change (story `1040`).
- **What no change carries is named as left out:** a page's earlier addresses, and, when a whole
  site is staged, the member who uploaded a media item.
- **Who may see a media item goes with it** (story `1222`). A site file staged as a change sets each rule and policy it
  gives for an item, in `settings/media-access.jsonl`, as an import written straight to Main does. What it doesn't say
  stays as it is here.
- **A type goes with its last pages** (story `604`). A change that removes a type and deletes its
  pages is staged and published, each accepted; a page of the type it does not delete refuses it, by
  name, and the publish looks again as it runs.
- **What is only in the recycle bin doesn't stop a change** (story `1041`). A type another site removed goes where its only items here are in the bin. They stay there, and the preview and the publish view name them.
  An item is deleted where only something in the bin uses it. An item or a use anywhere else, in a draft or an open workspace, still stops it, by name. The same rule holds for a type removed here ([`schema-as-code.md`](schema-as-code.md), "What is only in the recycle bin"), and so does what is said of restoring one. `crombolo recycle-bin list` and `restore` say what an item would come back without, before it is
  restored: its type, or what it uses that is in the bin too (`lacks` in the JSON).
- **A page carries no template** (stories `498`, `505`): it is drawn by its type's. A
  change is format 2; one of format 1, made by 0.92 or earlier, whose pages carried
  their template, is refused, naming 0.92 as the release to apply it with. One holding media in
  languages is format 3 (story 581), which a release before 0.113.0 refuses; media in languages is
  fitted to the site as an import's is ([`content-transfer.md`](content-transfer.md#media)), and a
  language changed on both sides is a conflict that leaves the others alone.
- **Definitions go too** (story `505`): `schema.ts`, `languages.ts`, a
  data or media type's `.type.ts`, and `.ts` set-up in `user-groups/` and `forms/`. A member
  type and a workflow don't: no change holds one (stories 680, 1204). Nor does a webhook: it is each environment's
  own (story 708), and a file in `schema/webhooks/` is never carried. A page
  type, block type or composition is its `.type.ts` under `components/`, which is code
  and needs *Install code*, as its template does.
- **Blocks a save would refuse** (story `456`): once staged, each page the change leaves
  holding blocks Umbraco would refuse is a conflict naming the page and the path into its
  value, in Umbraco's words ("\"Home\" holds what a save refuses, at
  $.values[?(@.alias == 'tags' …)].value: Maximum 1 entries, 1 too many."), so the
  change is not applied and its workspace stays open for the page to be fixed there
  ([`api-contract.md`](api-contract.md), "Blocks are validated as Umbraco's are").
- **Opened to work in, a staged workspace publishes as a change of its own** (story `458`),
  under the workspace's key, with the changes staged in it recorded as applied; a locked
  one publishes under the staged change's key when it holds one.
- **Applied** (`PUT changes`), it is staged and waits to be published (story `1119`). With
  `?publish=true` it is published at once. A conflict leaves the
  workspace holding the change, staged and locked as any staged workspace is (story `457`),
  and changes nothing in Main; a finding
  (`382`) is counted against the target and refused until accepted there (`?accept=`), saying how many of the
  target's pages lose something, and how many of those it changes too (stories `832`, `842`, [`schema-as-code.md`](schema-as-code.md), "What a change
  costs"). `GET <plugin>/api/workspaces/{key}/publish` has the numbers in `files.items`.
  Before anything is written it asks what publishing the same change staged asks (story `655`):
  each change's own permission and each file's area, of everyone applying it, CI and
  exchanged sign-ins too, and answers 409 naming each one refused, the workspace left
  staged. A CI job has what the groups its trust rule names give it (`remote-protocol.md`,
  "Signing in from CI"). Where a workflow here covers it and none let it through where it was
  made (story `695`), it is not published but sent for approval from its locked workspace, and the
  answer names it (`workspace`, `request`); one nothing covers is left
  there for its owner. On a locked site a change a workflow let through is applied as before.
- **A locked staged workspace is sent for approval** (story `695`) by whoever may stage it
  ("Apply changes", and "Install code on this site" where it carries code): those rights stand
  in for each change's own permission while it is locked, at the send and at the publish its last
  approval makes. A send-back returns it locked; opened to work in, story `665`'s rules apply.
  Imports come this way ([workflows](workflows.md#imports-go-through-the-workflows-story-695)).
- **An open workspace** exports as the change its publish will be, under the workspace's
  key, since a whole workspace's publish takes its key as its change's. It carries where a page
  Main holds was moved to (story `730`), but no reorder.
- **A workspace pushed or pulled is linked to its copy** (story `730`): its change goes into the
  one it is linked to, merged three ways from what the two last agreed, whether that one is
  locked or opened to work in ([workspaces](workspaces.md#linked-to-its-copy-on-another-site-story-730)).
  Its staged change is marked `linked`, so its publish records it neither under its key nor as held:
  each end's publish is a change of its own the other may take. Asked for with `linked=true`, an
  open workspace's change names in `asAgreed` what stands as the two agreed though it is not
  among its items.
- **What can't be read is named** (story `1279`): an item that a change, or an open workspace, says it changed and whose state then or now the site no longer has. It is in `leftOut`, its name in quotes, and in `notes` where it arrives.
- **Page edits since a point** export as one change, each page as it stood then and now. Pages, media and Library items moved, moved
  to the recycle bin, deleted, restored, unpublished, given a time or put in order since come too (story `986`). One made and binned since doesn't, nor does one that was in the bin already. What it can't carry is named in `leftOut`, and
  in `notes` where it arrives: a media item or Library item moved elsewhere by hand, as that makes no change (the log keeps what it was moved from only to judge who may take it, story `1067`), a folder of the Library moved or deleted, and media deleted for good before 0.117.0. It holds no files: templates, definitions and stylesheets
  move as changes. One taken from a release before 0.117.0 holds no moves and no deletions, and `notes` says so.
- **Which languages were live then** (story `1216`) comes from the first change to the item since, which keeps what it found live. An item only taken down since, in one language or all, is part of it.
  A Library item unpublished by hand in Main makes no change, and the audit log says that it was unpublished and not in which language. A language published by then and down now was live then, unless the log also has an unpublish between the two or doesn't go back that far. Then
  *the unpublishing of some languages of* the item is named in `leftOut`, and the other site keeps what it has live. With nothing left live it was taken down whole, and comes down whole there. A page is read the same way where no change says, as when a site's own code took it down.
- **A whole site** applied into a site with no pages is its first change (`bundle`); over
  one holding pages, it is recorded as `replace`.
- **A copy holds the changes its source holds** (story `731`). A site export lists, in
  `changes.json`, the key of every change its site holds (`ChangeRepository.heldKeys`: applied
  here and not reverted, or made here), anonymised or sealed alike, since the keys say nothing
  of the content. Its import, however the copy is made (`crombolo pull --from`, into an empty
  folder or over a site, `start --from`, `site import`, a push to a hosted site), records each
  one it lacks in `applied_change` under its own run (`heldWith`), so `workspace pull --from`
  the source brings only what was published there since, and says "Nothing to bring" when there
  is none. One it holds already stays on the run that holds it, so reverting the copy takes away
  only what it brought; a key longer than a change's own, an import known by its bundle's id, is
  not recorded. An import a workflow sends for approval carries them as its staged change's
  `includes`, held at its publish. A replace leaves what the site held before as it was.
- **A copy made before 0.108.0 holds none of them.** Its file has no `changes.json`, the import
  says "changes  not known", and `workspace pull --from` the source offers every change there,
  the newest 500: one whose result the copy has is staged as nothing (story `459`), and the
  first older one to something changed again since is a conflict, which stops the pull with the
  change left in a workspace. Take a fresh copy instead.
- **What the source has reverted isn't offered** (story `1170`). `workspace pull --from` and `workspace open --from` leave out each change whose `status` there is `reverted`, which every release answers. A copy doesn't hold one that its source took
  from elsewhere and reverted, so it was offered before. One reverted there that this site holds is named, *reverted on <site>, still here*, with the `crombolo revert` line for it, and is left as it is. It isn't named where it is reverted here too. One that came with a copy of the whole site has no such line: reverting
  it would revert the copy.
  - Published again there, the later change is brought. One whose revert was itself reverted stands again, and is brought.
  - One reverted there by a change that was published, as every revert but one done at once is (story `1119`), still stands ([Reverting a revert](#reverting-a-revert-story-957)), so both it and the change that reverted it are brought, in that order. The second one may ask for its deletions to be accepted.
  - A site lists its newest 500 changes. Where it has more, and the oldest of those that stand isn't here, the command says that this site may lack older ones.
- **What a copy holds is what the change's key says**, as its source held it when the copy was
  taken: a person's direct edits still gathering then (an `edit` change not yet closed) are held
  as one change, and a later edit in it does not come; a copy of the published snapshot holds a
  change whose drafts it does not carry.

### An extension's version (story 462)

An extension owns its root, the pages it ships and its content, media and data types
(`extension_item`, story `459`), under the same keys on every site that installs it, and each
site installs and upgrades it itself. A change to those items is true of the version it was
made with, so it applies only where that version runs.

- **What a change names:** `extensions`, each extension owning a page it carries or a type one
  of its schema files defines, once, as `{ id, name, version }`: the version whose content
  stood where it was made when the change was made (the standing install or upgrade of the
  package then, `content_transfer_run`), or the version installed, for an extension with no
  content of its own or an open workspace's export. A change touching none names none
  (`[]`). A bundle written before 0.86.0 has no `extensions` and is taken as touching none:
  it stages as before. A site bundle (story `399`) names none.
- **Where it is applied,** each named extension is compared with the version installed there:
  - **The same:** it applies as any change does.
  - **Older here:** staged, it waits. The stage and `check` answers list it in `waiting`
    ("Made with Shop 2.1.0; this site has 2.0.0. Upgrade Shop to apply it."), the staged
    workspace's publish view (`GET <plugin>/api/workspaces/{key}/publish`) says so in `waiting`
    and the back office's Apply is off, and its publish is refused (409) with the same words.
    The staged change keeps the versions it names (`StagedChange.extensions`), and the publish
    compares them with what is installed each time, so once the site upgrades, Apply goes
    through with nothing sent again. A one-step apply (`PUT changes`) is refused (409) with
    the same words, and nothing is staged.
  - **Newer here, or not installed:** refused before anything is staged (409, `refused`),
    naming the extension and both versions, or that it is not installed here: waiting would
    never let it through, so it is made again where it came from once that site runs the
    same version.
  - **An item only this site's extension owns** (the extension removed where the change was
    made, or never installed there): refused before anything is staged (409), naming the
    item and the extension.
- **An extension's own install and upgrade** are changes like any other and name their
  version: an upgrade's change waits on a site not yet upgraded, and once that site upgrades
  its items are already as the change leaves them, so its publish writes nothing of them and
  records the change as applied.
- **Where a change is made,** a workspace opened before an upgrade has a finding at its publish
  for each extension item it changed from what Main held before the upgrade: "\"Widget\":
  made with Shop 1.0.0; Shop 2.0.0 is installed now." It is settled as a conflict is:
  answering the page's conflicts (`POST /{key}/conflicts`) or updating the workspace from
  Main (`POST /{key}/update`, for a type's file) bases the item on Main as it is now, and
  accepting `extension-upgraded` publishes it as it is. Either way the change the publish makes
  names the version installed then. An item the workspace changed from Main as it is now
  is none: the version is the workspace's opening's, from the package's installs and
  upgrades (`content_transfer_run`), so nothing more is stored for it.

### A conflict sent back (story 458)

A staged workspace that conflicts meets what was done here since its changes were made: a
fix made straight on this site, say. Rejecting it and sending it again changes nothing, and
editing it here is what story `457` stops. *Reject and send back* sends this site's changes
to where the staged ones were made, to be settled with the work there and come back as part
of the next change.

- **Every change bundle may name `includes`:** changes whose effect it carries. Applied,
  each is recorded as applied under its own key (`applied_change`), one the site holds
  already left as it is. A change's bundle names as `includes` every change its run applied
  besides itself, so a publish of a workspace opened to work in carries the changes staged in
  it, and the changes those include.
- **The publish report names the change behind each conflict:** in a staged workspace,
  `GET <plugin>/api/workspaces/{key}/publish` gives each conflict, a page's field or a file,
  the change here that last changed it, `lastChange: { key, name }`.
- **Reject and send back** (`POST <plugin>/api/workspaces/{key}/send-back`, the remote
  protocol's `workspaces/{key}/send-back`, the back office's *Reject and send back*, which
  downloads it, and `crombolo changes send-back <workspace> --out <file>`) discards the
  staged workspace and answers one change bundle, `kind: "send-back"`, under a key of its
  own. For each item in conflict it takes the changes here that touched it, newest first,
  back to the one that found it as the staged changes did, and holds every item of those
  changes, oldest first, each as the first found it and the last left it, naming them as
  `includes`. Whole changes go, not only the items in conflict, so where they are taken
  holds all of each. A direct edit still gathering edits is closed, so later edits are a
  change of their own.
- **Only what the other site lacks goes:** a change this site took from another site, or
  sent back before (`sent_back_change`, migration 110), stops the search for that item.
  With nothing left to send, send-back is refused (409), naming the change there that holds
  each ("…, which came from there", or "…, sent back in …"), and the staged workspace is
  kept: what that site sends next should settle them, and the workspace can still be opened
  to work in here.
- **Staged where its changes were made,** a send-back always opens a workspace of its own,
  opened to work in: `into` is refused, and no workspace open there changes. It publishes three
  ways against that site's Main like any workspace, so an item it changed too is a
  conflict settled there, and its publish is a change of its own that includes the send-back
  and the changes it carries. A send-back staged again after that publish is skipped as held.
- **Staged back here,** an item in conflict only with a change the staged changes include is
  taken as the last staged change to touch it left it: this site's last change to it is one
  of them, so the staged changes have settled it. That holds for a page's fields (and its
  delete or move) and for a file, which then takes the staged text whole. A change made here
  since, which nothing staged includes, is still a conflict, and can be sent back in turn:
  each round carries only what the other site lacks, so rounds end once this site stops
  being edited meanwhile.
- **Carrying it between the sites is the caller's:** the back office's download, the command
  line, or a pipeline that stages what comes back with the changes it settles (`into`), as
  any promotion does.

### A site bundle staged as a change (story 399)

A pipeline whose checkout has no database stages what it holds into a workspace on a
site, to be looked at and published there like any other change, rather than replacing
the site. The site works out the change itself, measured from a base.

- **`PUT <backoffice>/crombolo/api/changes/from-site?source=&into=&base=&prune=&keep-edits=&check=`**,
  and the remote protocol's `changes/from-site`, take a site bundle (`application/gzip`,
  `Crombolo-Sha256`, the upload limit), with the rights `PUT changes` needs: *Apply
  changes*, and *Install code* when it changes templates or the site's own code.
- **Its files are held to what a change may carry** (story `657`), as `PUT changes`
  holds a change's: one that is not, such as a value migration under `schema/migrations/`
  or a folder in another casing, refuses the whole site (400), naming it.
- **Its member types are left out** (story `680`): a site's own member types change only in
  Main, so each one its export carries is left out, whether or not it differs here, and the
  rest is staged. They are named by name in `memberTypes` and in a note, "Member types can't
  be staged, so these were left out: Fan, Patron." Nothing is written under this site's
  member types.
- **A packed change is without them too** (story `1204`): a member type or a workflow changed in Main
  beside something else is left out of `GET changes/{id}/bundle`, its file named in `leftOut`. A site
  that receives one from a release before 0.118.0, which carries them, leaves them out itself, names
  each in `notes`, and takes the rest. A change of nothing else is taken as done, with `nothingToDo`:
  it is held from then on, and no workspace is opened for it. Any other file no change may carry still
  refuses the whole (400). `withoutSetInMain` (`change-left-out.ts`) does this on both sides.
- **Into a workspace of the person's own** (story `658`): `into` by key names one they
  are in, or it is staged into a new one. A workspace staged from the same source before
  is replaced only by its owner or an administrator; anyone else's staging is put beside
  it, and the answer's `notes` say so.
- **What travels:** its definitions, components, stylesheets and scripts, its dictionary
  (as the workspace keeps one, `content/dictionary.jsonl`, published by item), and its
  pages, media items (with their files), Library items and blueprints, with the folders
  the last two are in (story `616`), and its public files (story `1221`), but for a hidden one, which is left out by name.
  Its code and folders nothing in the change
  needs are left out and listed (`leftOut`).
- **The dictionary is measured item by item** (story `402`): an item whose key the site
  has not got is matched to the site's item of the same name; a translation for a
  language the site lacks is dropped and listed (`dictionary: Greeting (fr-FR)`); and an
  item the base has and the bundle lacks is kept unless `prune`, when its removal is
  accepted at the publish (`dictionary-item-removed`).
- **The base is a source's last publish.** `source` names where it comes from. When a
  change staged from it publishes, the site keeps the bundle's items as they were in it
  (`change_source`, migration 094), and the next staging from the source measures from
  them: a later edit in Main to an item the bundle left alone is kept, and one to an
  item it changed is a conflict. A staging discarded, or staged again before it published,
  leaves the base as it was.
- **The first staging from a source** names its base: `base=now`, the site as it is, or
  `base=<change key>`, the site as that change left it. Without one it is refused (409).
  Either may be given later too, in place of the source's.
- **Nothing is deleted unless asked:** with `prune`, an item the base had and the bundle
  lacks is deleted in the change, and the publish asks for each to be accepted.
- **`into`** names an open workspace, by key or name, or a name to open one with. Staging
  again from the same source replaces the workspace it staged before, edits made there
  included, unless it is [asked to keep them](#keeping-edits-as-a-source-is-staged-again-story-834).
- **`check=true`** says what staging would do, as `PUT changes?check=true` does, and
  stages nothing.
- **From the command line:** `crombolo changes stage <path> --into --source [--base]
  [--prune] [--keep-edits] [--dry-run]`. The path is a site bundle's `.tgz`, its folder, or a site's
  checkout, which is built into a whole-site bundle of its files first: its schema,
  components, stylesheets and scripts, and its `dictionary.ts` when it keeps one (as
  `crombolo dictionary export --out dictionary.ts` writes it), with no pages and no
  database.

#### Keeping edits as a source is staged again (story 834)

With `keep-edits=true` (`crombolo changes stage --keep-edits`), a source is merged into the open
workspace `into` names instead of replacing it. All of it is staged, or none.

- **Three things are compared,** item by item: what the source staged there last (kept with the
  workspace since 0.74.0, so one staged before the upgrade is measured the same way), what it brings
  now, and the workspace as it is. Compared are each file; each field of a page, media item, Library
  item or blueprint, by language; its name, its place, who may see it, whether it is live and when;
  whether it was made or deleted; and the order of the pages the source places.
- **What only the source changed is taken,** what only the workspace changed is kept, and the same
  change on both sides is no conflict. Two edits to one file are both kept where they merge, as
  they do at a publish. A list of blocks is one field, merged only by language.
- **What the source staged last and no longer changes goes back to Main's,** and a page it made is
  removed. It stays, with a note, where it was edited in the workspace, or something there needs it:
  a page made beneath it, a link to it, a comment on it.
- **One conflict refuses the whole staging:** a `409` with `refused: true` and `workspace: null`,
  `conflicts` naming each `page` and `field`, or `file`. The workspace, its comments and its requests
  are as they were. So does anything that could not be staged there, such as a page the workspace
  has not touched and Main changed too. Stage into another name to have both.
- **Main changed since beside something the workspace holds already** is no reason to refuse: it is
  staged, a note says so, and it is settled in the workspace's conflicts as any is.
- **One nobody has opened is replaced** (story 843). A staged workspace is locked until someone opens
  it to work in, so there are no edits to keep: it is discarded and the source staged into a new one
  of its name, locked again, as without the option. The answer has `replaced: true`, with `opened`
  true and the new workspace's key. What Main changed since is a conflict in it, not a refusal. The two are one
  transaction, so where the new one can't be staged the old one is still there.
- **It is looked at again as it is written,** its row held: one opened a moment before is merged into,
  or refused, and never replaced. One opened a moment after answers that it is gone (`404`).
- **A locked one that may hold somebody's work is refused,** saying what: it was sent for approval
  before, so an approver may have decided things about it; it has comments; it is in a release; or it
  holds other changes, another's or some made there before the source was staged into it. So is one the person
  shares and does not own, unless they are an administrator. Opened to work in, it is merged into.
- **Refused in the same way** is a workspace waiting for approval, approved or scheduled, saying
  which.
- **The rights are those of staging into it now:** a workspace the person is in. Where `into` names
  none, one is opened, as without the option.
- **No other staging is discarded:** one the source has in another workspace stays, and
  `notes` say so.
- **The answer adds** `opened`, false where it updated the workspace, `replaced`, and `kept`, each page and file
  that holds an edit the source did not bring, as `{ kind, key, name }`. `check=true` answers the
  same and writes nothing.
- **The source's base** is still its last publish.
- **The order of pages** in a staging from before 0.113.0 was not kept: the workspace's is left as it
  is, and a note says so where the source's is another.

### Levelling a site first

A site whose Main holds schema or content made before workspaces were on has no change
that carries it, so changes moved from it later can refer to what never travelled. Bring
the target level first with the whole site as one change: export it
(`crombolo site export --out site.tgz`) and stage it on the target with
`changes/from-site?source=baseline&into=Baseline&base=now`, then look at it and publish it.
Changes move as usual after that. A change that still needs what the target lacks is
refused, naming it (story `403`).

### Pending workspaces

An administrator sees every open workspace, staged changes included, with its owner, its
age and when anyone last worked in it, at `GET <backoffice>/crombolo/api/workspaces/pending`,
and discards those idle longer than a number of days in one step with
`POST /pending/discard { olderThanDays }`. No screen or command calls either yet.

- **Work is anything the workspace holds** (story `968`): pages, media and Library items saved, moved, put in order,
  binned, deleted, taken down or given a time or a rule; types, templates, code, the dictionary, languages and settings; and a
  change dropped again. Each dates the workspace to the minute once it is written (`workedIn` in
  `packages/data/src/repositories/workspace-activity.ts`), which is the `updatedAt` the workspace lists and `crombolo workspace list`
  show. Reading it, or what a change in Main does to it, is no work there.
- **From before 0.117.0** some work has no date. A workspace that holds any counts as worked in until the site was first started
  on 0.117.0 (`Crombolo.WorkspaceWorkDatedSince` in `key_value`). No migration.
- **The clear-out leaves one in use** however long it is idle: sent for approval, approved, in a release or scheduled, as its owner may
  not discard it either, or one whose types are used elsewhere. The answer is `{ discarded, left }`, `left` naming each with `why`.

## A site made in one place and served from another

With `CROMBOLO_CONTENT=locked` (story `388`), a site takes its pages, media, Library
items, types, data types and code only by a change applied to it: the back office and
the Management API refuse every write of them (409, "This site takes its content by
change"), and opening a workspace is refused. Applying a change (`PUT changes`, Apply
changes) and publishing a change staged there still write. Members and their groups, form
entries, what visitors upload, the redirects it records, its jobs and its logs are
written as before; a member a directory keeps is the directory's alone (story `445`,
docs/configuration.md, "Members managed from outside the site"). The site the content is
made on can manage those members from its own Members section (story `444`,
docs/configuration.md, "The live site"): they are written there directly,
never moved by a change. A page's Public Access rule travels with the page in its changes
(story `460`) and names the serving site's groups by name; the locked site refuses setting
one itself, as it refuses a page write; a group renamed from either site is
renamed in both sites' rules, with no change to carry (story `850`). Locked content locks the code too, as `CROMBOLO_CODE=locked` does.
Languages, the dictionary, blueprints, form definitions and workflow set-up, which
changes carry since story `392`, are refused too (story `543`): every write the site has
is classified, and docs/configuration.md, "What a locked site takes", lists what it
writes itself and how its extensions follow the site content is made on.

The site content is made on needn't be seen by anyone else: `CROMBOLO_SITE_ACCESS=users`
(story `446`, docs/configuration.md, "A site open only to its back-office users") closes
it to all but its back-office users. Changes move as before, through the Management API
and the remote, which check their own credentials.

In the back office each page, media item and Library item opens read-only, its Info tab
saying where it is edited, with a link to the same item there when
`CROMBOLO_CONTENT_EDITED_AT` names that site's back office address.

Every write a locked site refuses names that address too (story `412`): pages, media,
the Library, types, data types, code files, an environment's values and opening a
workspace each answer 409 saying "This site's content is edited at <address>. Changes
reach it from there.", with the address as `editedAt` beside the title and detail. In
the back office a notice beside the refused save says the same and links to the same
item there. Only an `http` or `https` address is made a link. With no address set,
each refusal keeps its old words. A site with only its code locked
(`CROMBOLO_CODE=locked`) keeps its own words, since the address names where content is
made.

On the site where content is made, a person's publish closes their change, so it holds
what they changed and is finished, and raises `Crombolo.ChangePublished` naming it
([`webhooks.md`](webhooks.md)): a host subscribed to it can take the change
(`changes/{id}/bundle`) and apply it to the serving copy at once. Their next edit starts
another change.

So does every act in Main that leaves a finished change (story `1025`): a dictionary file
imported, from the back office or the command line, is a change of its own and announced once,
after any change it finished on the way, which are those still open that hold the dictionary; and a Library
folder moved to the bin or deleted is announced as a delete, though it held nothing. The
change of an empty folder carries the folder alone (story `1078`).
What only joins a person's open change, as words, types and folders edited one at a time do, is
announced with the change once an act of theirs finishes it. One that no act finishes
is closed when ten minutes have passed at their next edit, or when another change takes a file or page it holds. It is
announced then, as its author's, where it holds files or dictionary words. One that holds only drafts of pages, media or
Library items raises none, nor does one closed by its own revert.
`tests/every-change-has-a-place.test.ts` holds each act Main takes to this.

An unpublish, a move, a reorder and a delete close the change and are announced the same
way, with `Change.Kind` saying which (story `411`):

- **What the change holds:** each page's place before and after (`places/<key>`: its
  parent, whether it was published, whether it was in the recycle bin), and for a reorder
  the parent's children before and after (`orders/<key>`, `orders/root` for the top
  level). Media and Library items put in order in a workspace are kept so too (story `947`), their top level named by
  the tree's object type, which a site on a release before 0.117.0 has no page for and leaves alone. A page that came out of the bin has what came with it below (`along`, story `935`): reverting it puts them back in the bin
  together, and is refused once something else is below it. A page deleted keeps its last state (`pages/<key>`), as a publish's delete does.
- **In the bundle:** an unpublish is `before.published: true`, `after.published: false`; a
  move is `beforeParentKey`; a restore is `restored: true`; a delete is `action:
  'delete'`; a reorder is `orders: [{ parentKey, keys, before }]`; a publish with nothing
  else is `before.published: false`, `after.published: true` (story `593`), and content
  not live when the change was taken is `draft: true`. Since 0.110.0 a page the change
  published says `publishes: { cultures }`, with the languages it published or null (story
  `782`): a page live before with a newer draft is published before and after.
- **Applied on the other site,** each does the same there: the page is unpublished where
  it is published, moved where it is still where the change found it, put back from the
  recycle bin (or made again, if deleted there for good), moved to the recycle bin once
  `page-deleted` is accepted; the parent's children it has are put in the change's order, the rest after.
  A parent reordered there since the change began is a conflict, as a moved page is, but for a Library folder, whose items nobody puts in order.
- **A delete of a page only the workspace has waits for the publish** (story `606`), its branch
  with it, as the change that deletes a branch names only its top page. One that restores a
  branch is sent with every page of it (story `1279`). See
  [workspaces](workspaces.md).
- **A delete arrives in the recycle bin** (story `430`), with the page's history and the
  branch below it, whether it was moved to the bin or deleted for good where it was made. A
  change destroys nothing: removing a page for good is done on each site, by emptying its
  bin. A blueprint has no bin and is deleted. One already in the bin stays there, and a
  restore, a revert or a later change to a page in the bin takes it out; one that publishes it asks first, as for any page with
  edits not published. A page named by a
  value in use outside its own branch, draft or published, is not deleted.
- **A page keeps its place** (story `425`). A change that makes a page, or moves one to
  another parent, holds that parent's children in order then (`siblings/<key>`,
  `siblings/root`), and its bundle carries them on the page (`siblings`). Taken on another
  site, the page is put after the nearest one before it that the site has, else before
  the nearest after it; the others keep their order, and it is never a conflict. So pages
  that arrive in another order than they were made end in the order they were made in.
  A page or media item that one change deletes and a later one restores, both staged in one
  workspace, takes its place the same way (story `1164`).
- **Where content is locked, a reorder is always applied** (story `425`): nobody reorders
  there, so another order is only pages having arrived in another. A site that is not
  locked still answers a conflict.
- **The recycle bin is the delete.** Emptying it announces nothing more; restoring from it
  is announced as a move. The change that restores it has no workspace (story `1151`), so its publish raises
  `Crombolo.WorkspacePublished` too, with the same `Change.Key`. One published later than it was made raises only that.


### What the served copy holds

A host that applies each published change to the serving copy tells the making copy
which ones it applied (story `395`), so editors there are offered only what is live:

- **`PUT <backoffice>/crombolo/api/changes/served { "key": "<change key>" }`** reports
  one change applied there, pages included, and `GET` answers
  `{ newest: { key, name, reportedAt } | null, waiting }`, `waiting` counting the
  changes to schema not yet reported. Both need the Apply changes right and a sign-in
  token in `Authorization`, as `PUT changes` does. Reports are a set, not a single
  mark, since a page goes out at once and a release later: schema is served when the
  change that last touched it is reported, or came before the oldest one reported.
- **Files that reach a site outside the back office** (a deploy, a site bundle's
  import) are recorded as an `outside` or `bundle` change. Report that change's key once
  the live site holds the same files; until then, a type it made is not offered. A bundle's
  change is known by its bundle's id, as the site's changes list it; reporting the id covers every
  import of the bundle, though a second one has a key of its own (story `1082`). The files an import
  brings with a restart, its code, are that import's change (story `685`, "An import's
  files arrive with the restart" above), so reporting it covers them, and a page of a type
  they change does not `Need` "Changed outside the back office".
- **A conversion needs nothing reported** (story `551`). `crombolo upgrade definitions`
  writes each type's `.type.ts` from its older definition (or from 0.93's folders), and the live site
  runs its own. A type is followed by its key across the conversion, its template with
  it: a change that first writes a type's `.type.ts` where the site had it in an older
  place counts as served and makes nothing. A type made after the last report and before
  the conversion is still held back, by the change that made it, and a page's `Needs`
  never names the conversion.
- **From the first report, schema is built in a named workspace.** A change to a type,
  data type, template, component, stylesheet or script with no workspace, or in a
  person's own, is refused (409, "Build this in a workspace"). The command line and
  installed code are not refused. What no workspace takes is still changed in Main (story
  `1020`): member types by any act, a type or data type moved in its tree, and folders.
- **Schema published but not served** stays in the Settings tree. Outside a named
  workspace it is left out of the types offered for a new page or Library item
  (`allowed-at-root`, `allowed-children`, `allowed-in-library`), and, for a request
  that says it is making content (`Crombolo-Purpose: content`, which the back office
  sends outside Settings), of a type's templates and a block editor's blocks. Only
  what the served copy does not have at all is left out; a type changed since is
  offered as it is now. A named workspace is offered everything.
- **A page using anything not served** still saves and publishes, and its
  `Crombolo.WorkspacePublished` lists the changes it `Needs` and what for, but for media types and
  data types, which it doesn't look at
  ([`webhooks.md`](webhooks.md)), so a host can hold it for the release.
- **A workspace sent for approval passes on one change,** the one its publish makes at the
  last approval (story `664`), which a workspace's publish does not raise: it waits for a release
  like any other. It carries who let it through (`approvals`: each workflow that approved,
  with who; each skipped, with who; each an administrator went ahead without, with who and
  why), and a locked site taking it does not ask those workflows again (story `676`,
  [`workflows.md`](workflows.md#a-locked-site-takes-what-was-let-through-stories-598-676)).
- **A page's approval from before passes on two changes** (stories `413`, `593`, `669`): the
  editor's (their own edits, or their workspace's publish), closed if open, then a change of the
  approval's own (`approval`, named `Approved "<page>"`, made by the editor and applied by the
  approver) holding what it did: the page published, taken down, or its times. Each raises
  the event, in that order; the second names the approver (`ApprovedBy`) and the workflow
  ([`workflows.md`](workflows.md)). The editor's change is never rewritten once finished,
  so a host that took it before the approval takes the approval's alone; and an editor's
  change passed on already, by an earlier approval, is not raised again. Reverting the
  approval's change takes the page down and leaves the editor's.
- **A page whose content was not live when its change was taken arrives unpublished**
  (story `593`): its bundle page says `draft`, however the page stood before. A change that only publishes a page, an approval's or a
  publish with nothing saved, publishes it where it is taken when the page there holds
  the content it published, publishing a draft there that the publish would otherwise
  refuse to; when the page there holds other changes, it is a conflict. It publishes only the
  languages the change published. Up to 0.109.0 only an approval's change said it published:
  any other arrived, was merged with nothing in it and answered as a success (story `782`).
  Staged and then published, whoever publishes it is asked to accept `publishes-shared-draft`.
- **A publish that changes nothing says so** (story `782`): its answer has `nothingToDo: true`, as
  when the page is published there already, and `crombolo workspace publish` says it changed
  nothing in Main. A change made on 0.109.0 or earlier does not say it publishes, unless it is
  taken from the site that made it once that runs 0.110.0.
- **A change carries no times** (story `1122`). A scheduled change is carried once it is published, so its pages go live on another site when it is applied there, not at the same minute.
  A time in a change from a site before 0.118.0 is left out as it is staged or applied, and its notes say so (`timeLeftWords`, `packages/transfer/src/times-left.ts`): *“Offers” was to go live on
  2027-03-01 09:00 UTC. Schedule this change to keep that time.* One that has passed is never acted on.
- **A workspace's publish raises none:** it waits for a release.
- **The event says who made the change:** `By: "person"`, or `"tool"` for a sign-in
  exchanged with an actor (story `364`), named in `Tool`.
- **A host leaves the person a notice** of how it went with
  `POST <backoffice>/crombolo/api/notices { user, message, kind, link?, linkLabel?, headline? }`,
  needing Apply changes. The back office shows it once, while open or the next time it opens; one
  not seen in 30 days is dropped. Every part is plain text, and no markup is taken from it.
  - `kind` is `success`, `failure` or `info`: something to know or do that is neither, in the
    neutral colour.
  - `headline`, at most 60 characters, is the heading. Without one a success says *Live*, a
    failure *Not live yet*, and `info` shows its message alone.
  - `link` is a back office path (`/crombolo/section/…`) or an `http` or `https` address, at most
    1000 characters. The notice has a button that follows it, never the address, and stays until
    it is closed. A path in the back office opens there without a reload, held by the question on
    unsaved changes; anything else opens in a new tab. A path a browser could take for another site
    (`//`, `/\`, or either with whitespace, dots or encoding between) is refused with a 400.
  - `linkLabel`, at most 40 characters, names the button, which says *Open* without one. Without a
    `link` it is refused.
  - **Beside an earlier server** (story `858`): the heading and label are in `key_value`
    (`crombolo:notice:<id>`), so one shows the notice as it always did, `info` as a success. An
    earlier server ignores `headline` and `linkLabel` as it is sent them, and refuses `info`.
