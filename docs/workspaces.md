# Workspaces

**Main is read only.** Main is what the site holds and serves. Pages, media, the Library, types, templates, other code and settings are changed in a workspace, by
everyone, administrators included, and Main changes when the workspace is published. [Which place takes what](#which-place-takes-what-story-906) lists what
Main still takes by itself, such as users, members, languages and folders.

- **A change** is what alters Main. It is there from when it is begun, under one id, and says how it stands: open, scheduled, not published,
  published or reverted.
- **A workspace** is where people work on a change: its name, colour, members, comments, preview and link to another site. Each has one change.

What is done in one step makes [a change with no workspace](changes.md#a-change-with-no-workspace-story-1148), which isn't among the workspaces here.

[Changes](changes.md) says how a change goes from open to reverted, and which id it has.

**To change something that is live:** in the back office open it in Main, choose *Edit in workspace*, change and save it, then *Publish…*
([Main in the back office](#main-in-the-back-office-story-1114)). A command names its workspace with `--workspace <name>`, and
`crombolo workspace publish <name> --yes` publishes it ([Which workspace a command works in](#which-workspace-a-command-works-in-story-1120)). An API
client sends `Crombolo-Workspace` ([Main takes changes only from a workspace](#main-takes-changes-only-from-a-workspace)).

A workspace is a named overlay on Main, for one piece of work, owned by the person who opened it and shared with the people they choose. Story
`375` built pages in a workspace, `380` publishing one, `376` its types and data
types, and `377` its components, stylesheets and scripts. The stories after them
(`378`–`390`) add a process of its own, a workspace's own address, media and the back
office's switch.

Every site has workspaces, and they cannot be turned off (story 1114): a site with
`CROMBOLO_WORKSPACES=false`, or `workspaces: false` in `crombolo.config.ts`, does not start,
and migrates nothing, until that is removed; `crombolo upgrade check` says so first. `true`
does nothing. There is no workspace of one's own (story 670): every workspace is opened by name, and
`CROMBOLO_WORKSPACES_REQUIRED` is no longer read ([Upgrading from an own
workspace](#upgrading-from-an-own-workspace-story-670)).

## Which place takes what (story 906)

Every change is taken by Main or by a workspace, also where a workflow covers its kind, and where a change was reported served (story `1020`). What makes something to be
reviewed is taken by the workspace; what only arranges things is taken by Main, directly.

| Change | In a workspace | In Main |
| --- | --- | --- |
| Pages, media, Library items and blueprints made, changed, moved or deleted | yes | refused: make it in a workspace |
| A Library item copied | yes | refused |
| A page, media or data type made, changed or deleted; copied; a page or media type imported | yes | refused |
| A page type given its template; a type made another kind | yes | refused |
| Folders of the Library, blueprints, types, templates, scripts and stylesheets made, renamed, moved or deleted | no | yes |
| Folders of forms, actions, routes and middleware made, renamed or deleted | forms: renamed or deleted, yes; the rest: no | yes, but renaming a folder with forms or actions in it is refused |
| A type moved in its tree | on the Components screen, yes | yes |
| A member type, by any act but a folder or a move | no | yes; where a workflow covers types, an administrator goes ahead with a reason |
| An import in *Settings → Schema*, which brings `schema.ts`, languages, member types and user groups | no | yes; where a workflow covers types, one bringing a member type takes an administrator's reason |
| The recycle bin, a page's host names and its notifications | no | yes |

- **A folder is not a way past the rule.** A Library folder with items in it is deleted by a change
  of its own, which waits while a workflow covers the Library, and only where nothing in it is in use
  ([changes](changes.md#deleting-a-library-folder-is-a-change-story-1273)). Folders of types and of files are deleted only when empty, as before.
- **Renaming a folder of actions changes their addresses,** and a form's folder is part of what draws
  it, so with any in it the rename is refused in Main as a change to them is.
- **No workspace holds a member type** (story `540`): it says what is kept about people and which
  fields are sensitive, and is the site's setting. So Main takes one, unless a
  workflow covers types, so its review doesn't vanish. An administrator goes ahead with a reason for any
  act, deleting and importing included. With `CROMBOLO_PUBLISH_WITHOUT_APPROVAL=false` nobody
  does: the one change with no place, until the workflow is taken off types. The refusal never names a workspace.
- **Who may make each change is the same** in both places, and each is in the audit log.
- `tests/every-change-has-a-place.test.ts` goes through every operation a workspace refuses, with
  no workflow, with one and with a change reported served, and fails on one with no place.

## What a workspace holds

- **Pages, changed and made.** A save and an unpublish in a workspace change only the
  workspace's copy, and every page in it goes live with the publish: nothing in a workspace is a
  draft, so a page is not published there ([What goes live](#what-goes-live-story-793)). A page
  made in one is found in it and nowhere else.
- **Moves, reorders and deletes of Main pages** are recorded as pending and done at
  publish. What the workspace deletes is gone from it at once ([How it is stored](#how-it-is-stored)).
  Its tree does not show moves, orders and moves to the recycle bin (story `1304`). A page made in the
  workspace moves and goes for real.
- **Types and data types,** content and media types alike (`376`): a copy of the
  site's schema files, each it has not changed following Main's (story 558), and the
  workspace's own rows built from it (below).
- **Components, stylesheets and scripts** (`377`): a frozen copy of the site's, its
  changes rendered with its own views (below), its server actions following Main's while it
  has not changed them (story `722`) and merged with the rest (story `723`). Files the site
  reads only as it starts are carried to the publish.
- **Public files** (`1221`), added, replaced and removed: [Public files](#public-files-story-1221).
- **Media and Library items** (`390`), made, changed, moved, sorted and deleted as pages
  are; a media item's file is its own until the publish (below).
- **Languages, the dictionary, blueprints and forms** (`392`): all but blueprints as files
  in its copy, blueprints as pages are (below). Workflows are not a workspace's: they are set
  in Main (story `674`, below).
- **Who may see a page** (story `460`): setting, changing or removing its members-only
  rule changes the workspace's copy of the page, read back there
  (`GET …/document/{id}/public-access` with the header) and served on its address, while
  Main's stays as it is until the publish. A page whose rule the workspace never touched
  shows Main's.
- **Copying a page** (story `627`), with the pages below it when asked: the copy is made in the
  workspace, as the workspace has the page, without any page it deletes. What Main has moved beneath it since is copied with it, beside a copy
  of the same page that the workspace made there (story `1056`). One in the recycle bin is copied, there or in
  Main, with what went there with it (story `1017`). It is for the people the
  page is for ([permissions](permissions.md#who-may-see-a-copy), story `1010`).
- **Rolling back** (story `691`): [Rolling back in a workspace](#rolling-back-in-a-workspace-story-691).
- **Nothing in the recycle bin** (story `1150`): what is there, Main's or put there by the workspace, stays as it was deleted
  ([What is in the recycle bin](#what-is-in-the-recycle-bin-story-1150)).
- **Not yet:** the recycle bin, hostnames and
  notifications. Each is refused in a workspace with a reason, and done in Main.
- **Never:** users, groups, members and settings. They are the site's.
- **Never member types** (story 540): they are the site's settings, kept in
  `schema/member-types/`. A workspace copies none at open or on update, reads Main's
  wherever it opens its definitions (`withSharedMemberTypes`), and builds no rows of its
  own for them; a member type saved or deleted with the workspace's header, or moved or
  foldered in its tree, is refused, and a change carrying one is refused
  (`changeFileProblem`).
- **Never webhooks** (story 708): a webhook is the environment's own, kept in its database.
  A webhook made, changed or deleted with a workspace open is done in the environment at
  once, held for no publish and covered by no workflow. A file in `schema/webhooks/` is never copied into a workspace or carried by a publish.

## What is in the recycle bin (story 1150)

What was deleted stays as it was deleted, in Main and from every workspace: a page, media item, Library item or Library folder, and all that went with it. It
keeps its id, its versions, the order of what is below it and its comments, and has them when it is restored.

- **Nothing changes it.** An edit, a version put back, a rename, a move, an order, publishing, taking down, who may see it, a hostname, and a deletion from inside
  a workspace each answer 409: *"About" is in the recycle bin. Restore it first.* A selection with one such item is refused whole, naming it. The back office's screens,
  the Management API, the commands, here and with `--profile`, and extensions all ask the same question, `inBinRefusal` (`in-bin.ts` in
  `@crombolo/content`), before anything is written and again under the lock.
- **Restoring makes a change with no workspace,** published at once, that can be reverted (story 1151, [changes](changes.md#restoring-is-a-change-story-1151)).
- **Only what was deleted is restored, or deleted for good.** What went with it is refused, naming it: *"Team" was deleted with "About".* Where the person may not open that, the
  sentence says *what it was in*. So one item can't be taken out of a branch that was deleted whole: restore the branch, then move it.
- **What a workspace put in the bin itself** is taken back by undoing that change in the workspace (`DELETE workspaces/<key>/changes`, *Undo* under Changes).
- **Reading, comparing versions and copying** from the bin change nothing there, and stay.
- **Changes to the site reach it still:** a type or a language removed, a member group renamed, `domains.ts` applied, `content check --repair`.
- **A publish, a revert, an import and a change from another site** work below the operations and are not refused: an import of an item in the bin takes it out.
- **A workspace opened on 0.117.0 or before** that changed something in Main's bin, or moved it out, is published as it stands, and asks what it asked then.
- The rule of a media item is asked about once, before it is written, as it is kept outside the tree's lock.

### The recycle bin in the back office (story 1154)

Content, Media and the Library each have one *Recycle bin* in their tree. It opens a list, newest first, and nothing opens out below it.

- **A row** says what the item is, where it was, how many went with it, who deleted it and when, and when it goes (story 1152). It is tagged where an open change restores it, where an open workspace has edited it or something below it (story 1329), so that it doesn't go by itself, where its place is gone, and where its type is.
- **Only what its reader may open is named.** The rest is counted. A place in the way down that they may not open is *…*. A search says nothing of what it left out. Somebody who doesn't start at the top of a section has no recycle bin there, as before.
- **An item** opens in its own editor, read only, with the same facts at its top, the change that deleted it, and what went with it below. Its bar has *Restore*, *Delete* and *Back to Recycle bin*. What went with something else has a link to that, and neither button.
- **Restore** offers the place it was in, where it is still there and the person may restore to it, and *Another place*. It says that the item comes back unpublished, and who will see it: the rule it had, or else that of the place. Media has no draft, so it comes back live, and the dialog says that.
- **Delete** and **Empty** ask once, naming what goes. *Empty* deletes what its reader may open and leaves the rest: it says how many stay, and isn't there where nothing is theirs to delete (story 1223). A page with one below it that they may not open or delete stays too, and *Delete* on it is refused with how many there are (story 1250). Neither is there in a workspace, whose bin is Main's, nor on a site whose content is changed on another.
- **What is asked:** `GET <back office>/crombolo/api/recycle-bin/{content|media|library}` (`search`, `skip`, `take`), `…/items/{key}` and `…/items/{key}/restore?to={key|top}` (`bin-list.ts`). Restoring, deleting and emptying are the Management API's own routes, so there is no command and no operation of the screen's: `crombolo recycle-bin` does the same.
- **In the client,** the plugin's entry, list, buttons and dialogs (`recycle-bin*.js`) stand in place of Umbraco's, whose tree, collection and actions for the bin are not registered. An extension that added to those has nothing to add to.

## How it is stored

The model is in [data-model](data-model.md#values-are-append-only-and-versions-are-events):
values are append-only `property_value` rows, each the event (`content_version`) that
wrote it.

- **Opening one is a row** in `workspace`, with its owner; `workspace_member` holds the
  people it is shared with, and `workspace_group` (story 451, migration 107) the user
  groups. Nothing is copied.
- **A workspace's events and values sit in Main's tables**, carrying `workspace_id`
  (null for Main). Only the values a save changed are written, over the Main event
  the page started from: its base, kept in `workspace_document` the first time the
  workspace writes the page, with where the page stands there.
- **A workspace's rows are never current.** `content_version.current` and
  `property_value.is_current` stay Main's, so everything that reads the current draft —
  search, relations, references, tags, list views — cannot see a workspace.
- **Every Main read of history** ("latest as of an event", "the newest by id") is
  filtered to `workspace_id IS NULL`: page reads, a page's revision (so a Main editor's
  copy is never made stale by a workspace save), publishing, the published cache, site
  search and clean-up. `tests/workspaces.test.ts` holds each of these.
- **A page made in a workspace** has a node carrying it and an object type of its own
  (`ObjectTypes.WorkspaceDocument`), so Main's node queries, which name their type,
  never return it.
- **A key is unique in Main, and within each workspace** (story 436, migration 101): two
  partial indexes on `node.unique_id`. So a workspace makes a page under a key another open
  workspace, or Main, holds too, and nothing a workspace leaves open stops anyone else.
  - **A lookup by key** answers its scope's row: in a workspace (`NodeRepository` given
    `{ workspace }`, as each workspace's repository and operations are), its own, then
    Main's; with none, Main's. A workspace's tree shows its own copy, never Main's
    beside it, and its published view the same. `tests/keys-per-workspace.test.ts` counts
    every raw query by key against a reviewed list, so a new one says which row it answers.
  - **The first workspace published makes the item.** A later one holding its own copy publishes
    it as a change to Main's from a blank start: what the two set alike goes in, what only
    one sets is taken, and what they set differently is a conflict on that field, answered
    as any other. The copy goes when the workspace closes. The same change staged into two
    workspaces publishes in both, and is held once.
- **What both made is one item** (story `1039`, `workspace-twins.ts`). Once Main gains an item under a key an open workspace made itself, by an import, the API or
  another workspace's publish, the workspace's own copy becomes its change of Main's item, in the same transaction: its versions, comments and times,
  and what it made below it, are held of Main's node, and its own node goes. From then on, what only one side changes is taken, and it can be deleted, binned, moved
  and sorted there as any item of Main's. What the two had otherwise when they met is asked about at the publish, as neither came of the
  other. So is its place: a pending move that began where it leads (`base_parent_id` the same as `target_parent_id`) says that it is in one place in the workspace
  and in another in Main, until somebody moves it or undoes it. Binned in Main since, the publish asks about it even where the workspace changed nothing. A copy of another kind or type stays apart, as
  do copies that met before 0.117.0; what is in one of those goes into Main's at the publish.
- **Who may see a page** is `workspace_document.access` (story 460, migration 112): the
  rule the workspace set, as JSON (its sign-in and error pages by key, groups and members by
  name), `null` for one it removed, empty for one it never touched. `base_access` keeps
  Main's rule when the workspace first set one, its publish base. Main enforces only
  `public_access`, which a publish writes; a workspace's address reads its own rules over
  Main's (`PublicAccessRepository.entryFor` and `allRules` given the workspace). A page used as a
  sign-in or no-access page, by the workspace's rules over Main's, is not removed there (story `816`).
  A member group's new name is written into both, and into what an approval, a schedule or a
  mark was given for, so the workspace neither looks changed nor waits again (story `850`).
- **Per-language state** is `workspace_document_culture`, a copy of the page's
  `document_culture_variation` rows taken when the workspace first writes it.
- **Pending moves, reorders and deletes** are `workspace_pending` rows, with where the
  page stood when each was recorded (`base_parent_id`, `base_sort_order`,
  `base_event_id`), so a publish can tell whether Main moved or changed it since; the
  latest of a kind stands for the page.
- **Where a workspace has an item** (story `1021`) is said in one place: `placesIn` (`workspace-places.ts` in `@crombolo/data`), asked
  through `DocumentRepository.placeOf`. It lays the last thing the workspace did to an item, and to each it is in, over where Main has
  them: a move puts it where it went, a binning in the bin by itself, a deletion takes it away with what is still in it. The order they
  were done in doesn't count, so what was moved or binned out of a branch is never lost with the branch, however often it is moved.
  One moved after it was binned is moved, and is as live as it was. The publish does them in the same sense (`WorkspaceRepository.pending`):
  orders, then moves, outermost first, then what is binned, then what is deleted.
- **An order is of what was below one parent when it was given** (story `1071`). An item Main has since moved elsewhere stays where Main put it, in its place there, and the rest are put in the order given. Moved back since, it is in the order again.
  One Main has put in the recycle bin since, by itself or with what it is in, stays there and is left out of the order too (story `1141`): nothing is asked, unless the workspace changed it in another way.
- **What the workspace moves or restores there is part of that order** (story `1301`), though its tree doesn't show it there. An order may name it, from the back office's API or by `crombolo content sort`. One that doesn't keeps it after the item it follows, or first or last where it was. All that will be below the parent is then numbered afresh (`orderWithMovedIn` in `order-with-moved-in.ts`), and the number of what is moved goes with its move.
- **A publish leaves each a number of its own** (story `1301`): where a workspace gives two items one number, as one from before 0.118.0 may, they keep the order they are shown in (`givingWay` in `child-order.ts`).
- **What both moved to one place keeps the place Main gave it** (story `1141`), as nothing is moved: the publish says of no move, and its change has none. Where the workspace also gave it a place in the order, it takes that one.
- **What was made there and undone, and is in Main since, is Main's** (story `1071`): a package imported in a workspace, undone, and then imported in Main has the same items. Binned in the workspace after that, they are shown until the publish and go to the recycle bin with it, as any of Main's do.
- **An item goes only where it can be** (story `1024`). What it is made in, moved into or copied into has to be in the place it is done in,
  out of the bin there, able to hold others and not below the item itself: `DocumentRepository.whyNotInto` says which of these stops it, in Main
  and in a workspace alike, by where that place has both. So Main makes nothing in what only a workspace has, a Library item or a blueprint
  holds none, and two pages can't be moved each into the other. Going live, bringing back a version and putting in order are judged the same
  way: what is in the bin can't go live or be put in order. No page in a
  workspace has a time of its own, as the workspace goes live whole.
- **Put back to how Main has it, an item is no change** (story `1024`): moved back to where it stands in Main, or binned where Main has binned it
  since, its pending row goes. What a workspace of 0.117.0 took out of the bin is last where it goes, after what it made there.
- **What a workspace made in something Main bins or deletes** (story `1021`, `workspace-lost-places.ts`), a Library folder too, goes to the
  top of the workspace's tree with an `orphaned` row. The publish is refused until it is moved, the top level included, or deleted, and Changes
  says that it has lost its place. Moved to the top level, by *Move to…* or `crombolo content move`, it is kept there (story `1039`). The row holds what it was in while that is in the bin (`target_parent_id`), and it is in it again once Main
  restores that. What the workspace has moved elsewhere itself keeps what was made in it. Undoing a move out of Main's bin puts back what was
  moved, and what was made in it meanwhile is at the top too.
  It holds as well for what was made in something the workspace has *moved into* what Main bins (story `1050`), and it goes back once Main restores that.
- **What a workspace moved into something Main then bins or deletes** (story `1247`) is worked on where Main has it, which is where the workspace shows it: it can be changed, moved
  and deleted there, and so can what is below it (`standing`, `workspace-places.ts`). The publish is refused until it is moved somewhere else or deleted, or what it was moved into is back.
  Deleting it ends its move. Who may open or change it there is asked of both its places, Main's and where the workspace had put it, as if that weren't in the recycle bin (`nodePlaces`):
  a start folder or page has to hold both, and the page permissions of where it was put still count. So nobody reaches more of it than before. That holds once what it was put in is deleted for good too:
  the move keeps the keys of what it was in (`workspace_pending.target_keys`, story `1272`), until the item is moved again or the move is undone. An item *made* in it, which goes to the top level, keeps them in the same way from when Main bins what it was in.
- **What a workspace of 0.117.0 took out of Main's bin, binned again, takes along what it made there** (story `1050`). It is then a change of the workspace's, and what
  it made is listed in the recycle bin as that workspace reads it, beside what is in Main's. With nothing of its own in it, binning it again is no change.
  The publish takes it out of the bin while what the workspace has in it goes there, and puts it back in the same transaction; it is no part of the change recorded.
- **An item set to go live keeps the name it has in the workspace** (story `1051`): one the workspace has only taken down is named as in the version it began
  from, whatever Main has called it since. Its text and its languages are that version's too (story `1061`), so the workspace never shows a name from one and a text from another.
  At the publish each is merged as ever: what Main alone has changed stays as Main has it, and is live already; what both have changed is asked about; and a draft of Main's that would go live with it is asked about.
- **A package imported into a Library folder that Main then bins or deletes** goes to the top at the publish, in the folders it brought. The
  folder isn't made again: a staged change names the folder it goes in as `here` (`filed`, story `1021`).
- **An undo that would lose the item is refused** (story `1021`): of a move or a binning, where what it was in is deleted in the workspace, and
  of what the workspace made, where one of Main's was moved into it out of something deleted there.
- **What a workspace deletes of Main's is gone from it at once** (story `1011`), with all below it: from its trees, lists
  and search, and a read, a change, a move or anything made in it answers 404 or 400. `goneIn` (`workspace-gone.ts` in
  `@crombolo/data`) says what that is, and every read of nodes in a workspace asks it (`NodeRepository`). What was moved
  or binned out of a branch before the branch was deleted stays, and is where it went once published. The deletion is still listed
  under Changes, where undoing it brings all of it back. What is moved to the recycle bin is shown until the publish, as
  a workspace has no bin of its own to take it out of.
- **Parts of one branch moved, changed, binned and deleted** in one workspace are reverted as one: [Changed more than once by one publish](changes.md#changed-more-than-once-by-one-publish-story-1011).
- **What is made, copied or moved there goes last** (story `1012`), after all it stands beside in the workspace:
  Main's, its own, and those it is to sort or move there (`nextPlace` in `nodes.ts`). At the publish it goes after all
  that is there in Main by then (`placeMade` in `child-order.ts`), so what Main made meanwhile comes before it, and two
  workspaces that each add one publish in either order. One that somebody put before some of Main's keeps that place:
  sorting names all that is below the parent, so the order chosen is kept whole (`allPlaces`). One it is to move away is
  left out of it, unless named: its place is where it goes.
- **A page made in the workspace and deleted there goes at once, with every page beneath
  it** (story 606): none was ever live, so nothing goes to the recycle bin. The
  confirmation counts them first. One a *staged change* deletes is kept instead, marked as
  deleted and unpublished with its branch, so a change staged later can bring it back;
  otherwise the publish puts the branch in the recycle bin, and leaves it out of its change.
- **The published state a page began from** is kept apart from the workspace's own
  (`workspace_document.base_published`, `workspace_document_culture.base_published`), so
  a publish tells what the workspace published from what Main did.
- **A Main delete of a page a workspace changed** leaves a `gone` row, with the page's
  name, that the publish must answer (migration 084).
- **Clean-up** leaves a workspace's events alone, and keeps every Main event an open
  workspace started from.
- **Discarding** removes, in one transaction under the content tree's lock, every row
  carrying the workspace and the pages made in it.

## Types and data types (story 376)

- **A copy of the schema files, taken at open.** Opening a workspace lists Main's
  schema files (the `schema/` folder, or, where a site has none, its definitions exported
  as files) in `workspace_file`, each by the SHA-256 of its text, the text kept once in
  `file_blob` however many workspaces hold it. The hash then is each file's publish base.
  The copy is taken from the site's list of files in the database (story 493); a node
  behind the database's schema state has not taken the latest files, so its disk is not
  brought into the list first (story 558), and a workspace opened on it seconds after a
  publish still holds the published types. Such a node publishes nothing: whether it is
  behind is asked again once its publish has the schema's lock (story 1001), so one that
  waited for another node's publish is refused rather than putting its older types back.
  It takes up what the other published within seconds (story 1066), and may then publish.
- **Rows of its own, built at its first schema save.** Until then a workspace reads
  Main's types as they are now. Its first type or data-type save syncs its copy of the
  files into rows of its own (`syncSchema` with `workspace`: types and data types only,
  no schema state, languages, URL options, workflows, groups, folders, template rows or
  cache instruction).
- **It follows Main's types (story 558).** Every request in a workspace first compares
  its definitions with Main's in the database (`follow` in `workspace-schema.ts`): the
  site's list where it is kept, its rows where it has no schema folder. Each file the
  workspace has not changed (its hash still its base) and Main has since is brought to
  Main's, as its text and its base, and its rows are built again if it has them, under
  the schema lock in one transaction. A file it changed keeps its own until it is updated
  from Main. So a type it has not changed reads as Main has it now, and a property
  Main gained after it opened takes a value there. Its action modules follow Main's the same
  way (story 722). Where Main's would not build with
  the workspace's changes, nothing moves and it keeps its types as they were. This was
  chosen over hooking every place Main's types change (a publish, a sync, a back-office
  save, an applied change, another node): following on use needs no hook, reads the
  database every node shares, and reuses the build "update from Main" runs.
- **A save waits for a publish that is running, then follows it (story 901).** A publish holds the schema lock, and
  so does everything that builds a workspace's rows from its files (`rebuilt` in `workspace-schema.ts`): a save of a type,
  data type or language, a move to a folder, opening, updating from Main, settling a file, an undo. Each brings what the
  workspace has not changed to Main's again once it has the lock, since the request's own `follow` ran before it. The lock
  is taken before any transaction, and nothing that holds it waits for a publish, so neither can block the other. Where
  Main's do not build with the workspace's, it is built without them as before; if that is refused because Main's pages
  use a type the workspace has not got, the save is a 409, `MainChanged`: *Main has changed. Update the workspace from
  Main, then try again.* Any other definitions refused are a 409, `InvalidDefinitions`, with why
  (`definitions-refused.ts`), after the name of the type whose definition is refused (story 904); a type still in use is
  named, and its pages are not.
- **A change from the command line starts from Main as it is now (story 876).** `types …` and `components new`
  with `--workspace` read Main's files with the workspace's own changes laid over them (story 923,
  `packages/cli/src/support/workspace-types.ts`), so a type or a field made only there is found, changed and removed by
  name; `types show` and `types list` read the same. A change is refused, and noted, for what it does itself, not for what the
  workspace had changed before it. `assets new` works from Main's files. `edit` in `workspace-schema.ts` writes the change:
  a file the workspace has not changed is brought to Main's first, so removing a field Main gained after it opened is
  recorded; one it has changed takes Main's changes, then this one over its own, setting by setting for a property. Where
  Main and the workspace contradict each other the command is refused and nothing is written, until the
  workspace is updated from Main. A file the workspace made is not made over again.
- **A value for a property the type has not is refused** (story 558), 400, naming it:
  `This document's type has no property "x".`, as PATCH says it. A create, save and
  save-and-publish check every value against the type as the request sees it (the
  workspace's copy, where it has one), in Main and in a workspace alike, and media
  saves the same. Where the workspace changed the type itself and only Main's has the
  property, it says so: `… in this workspace. Update the workspace from Main to use
  it.` Writing the values throws rather than skipping one (`UnknownPropertyError`), so
  nothing else that writes them drops a value either.
- **A copy is a node and keys of its own.** Each copied type or data type has a node of
  its own object type (`WorkspaceDocumentType`, `WorkspaceMediaType`,
  `WorkspaceMemberType`, `WorkspaceDataType`), stored under a key derived from the
  workspace's and its own (`workspaceRowKey`), with `workspace_id` and the key it stands
  for (`origin_key`); its properties and groups likewise. Main's alias index covers
  Main's rows only. `ContentTypeRepository` and `DataTypeRepository` in a workspace
  (`inWorkspace`) read and write it under the keys it stands for, so the API, the files
  and a page's type key are the same as Main's.
- **Pages read through it.** A page's type resolves to the workspace's copy where it has
  one, and a copied property reads and writes the Main property's values while they
  are stored the same way, so Main's values show through and a publish maps nothing. A
  property given another editor there reads Main's values as that editor's (story `975`), and has rows of its own for
  what is changed. The publish converts Main's, or is refused, naming the items, where one would be lost
  ([schema as code](schema-as-code.md#a-field-given-another-editor)). One that varies otherwise than Main's,
  by segment or environment too, still reads and writes Main's (story `974`).
- **A save writes the copy of its file,** canonically, as Main's back office writes
  Main's, with the class of the change (`none`, `additive`, `data-requiring`,
  `breaking`). It is checked against the workspace's own definitions (story 344's
  check), and refused where the site's schema files are read-only.
- **A type deleted there can be made again by its name** (story `1013`), as in Main: it is that type again,
  with the fields it is given now. Where it is made as another kind, the deleted one lets go of the name, unless items or
  blocks are still made of it, which is refused.
- **With the header,** the type and data-type operations listed in `WORKSPACE_OPERATIONS`
  work in the workspace: copying, importing and giving a page type its template among them
  (stories `892`, `906`). Folders and moving a type in its tree are Main's (`WORKSPACE_REFUSALS`,
  [Which place takes what](#which-place-takes-what-story-906)); the trees, item lookups, search and configuration are
  the site's (`WORKSPACE_SHARED_SCHEMA_READS`). A guard test holds every type and
  data-type operation to one of the three.
- **Merging** merges each changed file three ways (its text at open, the workspace's,
  Main's now) by line (`node-diff3`). Changes that don't overlap merge. A type's file only one
  side changed is that side's, to the letter (story `998`). One both changed is published as a
  type (`type-file-merge.ts`, story 474): Main's is the base, and what the workspace has that
  Main lacks is laid over it, so two workspaces that each added a property both keep theirs. A
  property only one side changed takes the change, and one only one side removed goes; so does a
  setting, a name or an icon say; allowed children and compositions are joined. Its layout is
  merged the same way (`type-layout.ts`): the order of its fields, tabs and groups, the one a
  field is in, and what a tab or group is called are the side's that changed them. A field added
  goes after the one it follows where it was added, Main's first. A tab or group that has the
  fields of one that is gone is that one renamed. The comments of both stay, whichever file they
  are in (`definition-merge.ts`). What is left is a conflict that refuses the publish,
  naming the file: a property, a setting or the layout both changed differently, a property
  removed on one side and changed or moved on the other, or comments that can't all be kept. The merged files are synced into Main on the merge's own
  transaction, under the schema lock, the version moved by the greatest class, before the
  workspace's pages are written; then written into `schema/`, and put back if the publish is
  undone. A page made of a type made in the workspace moves onto Main's type of that key.
- **The published definitions are checked before anything is written,** as a sync checks
  them, so a rehearsal names the same: each problem Main's definitions would refuse
  (a type allowing one Main removed, say) refuses the publish, 409, naming the file and
  what is wrong. So does a type the workspace removes while pages, media or members are
  made of it, naming them, and a definition it removes that another open workspace
  changed, naming no workspace: as a Main delete of it is refused.
- **The same type made in two workspaces** (one alias, two keys) refuses the second
  publish, naming the file and asking for an update from Main. Updating joins the two
  as a type publish does, on Main's key: the workspace's own type gives way, its pages
  move onto Main's with every value they had, its properties Main's lacks added to
  it, so the publish after it carries them to Main as an addition.
- **Update from Main** (`POST /{key}/update`) is the same publish the other way, a type's
  file published as a type likewise: each file
  Main changed since the workspace's base is published into the workspace's, which takes
  Main's as its new base; where the two overlap, the workspace keeps its own and the
  file stays a conflict. So is a setting of a type that both changed differently: neither is taken until it is answered. On a site with no
  `schema/languages.ts`, the languages are compared with Main's as they are, as the publish compares them (story `1002`). A conflict is answered with `POST /{key}/files/resolve { path,
  side | text }`, which takes Main's file as the base and the workspace's, Main's
  or the given text as the workspace's.
- **Where an item goes there is the workspace's types' to say** (story `912`): one is made, moved or copied
  under a parent, or at the top level, only where the types allow it as the workspace has them, with
  Main's answer (`types-as-placed.ts`).
- **A type written from the command line with `--workspace` is there at once** (story `912`): the workspace's
  types are built with it, so a page of it can be made next, and definitions that would not build are refused.
- **A type stays in its folder there** (story `997`). A workspace has the folders its files are in and Main's empty ones (below), so a save writes a
  definition where its file is. One made, copied or imported into a folder is published there however often it was saved.
- **What is in use is not deleted there,** 409, as in Main: a type while anything there uses it (story `972`):
  an item of it or with a block of it, its own or Main's, leaving out those it deletes too, or a definition that names it; a data type while a type there names it (story `892`).
  What uses a data type, what a type composes and where it may go are read there as well.
- **What uses an item is asked there too** (story `891`): *Used by*, and what is said before a page, media
  item or Library item is binned or deleted, name the pages and items the workspace made or changed, as it
  has them, and Main's it left alone; not one it deletes or moves elsewhere, and none of another workspace's
  (`ReferenceRepository` given `{ workspace }`). What they may not open there is counted, not named
  (`openable`), and an item someone may not open doesn't say what uses it.
- **What a workspace deleted leaves Main** at the publish: a type or data type is in no list, and nothing is
  made of it, there or in a workspace opened after (story `903`). What kept values or items still need is
  retired ([schema-as-code](schema-as-code.md), "Removal is retirement").
- **What is in the recycle bin doesn't keep its type** (story `1026`). The type is set aside and the items stay in the bin,
  those the workspace bins and those already there. The publish names them, and says that they can't be restored
  until the type is back. An item out of the bin, in a draft or an open workspace, still stops the deletion, named.
  So does one moved out of what is binned. See [schema-as-code](schema-as-code.md), "Removal is retirement".
- **A type renamed there is the same type** (story `1026`): it is known by its key (`definition-identity.ts`), so
  its publish takes Main's items with it, those in the recycle bin too, and asks only about the new name (`type-renamed`), and not even that where nothing is made of it (story `1166`).
- **A field renamed is told as renamed** (story `1242`): a publish pairs a type's fields by key, the derived one where the
  file states none, then by alias (`fieldsPaired`, `fields-paired.ts`), as the sync does. So one removed beside a new one is
  told as both. A type renamed whose old name another takes is told as renamed and as added, and one renamed to the name of
  one deleted as renamed and as removed (`cameFrom`, `definition-identity.ts`).
- **A Main delete of a type or data type an open workspace changed** is refused, 409,
  naming no workspace; an administrator may force it (`?force=true`), and the
  workspace's publish then finds the file changed on its side and removed on Main's: a
  conflict to answer. A type's file is code (story 527), so the command line's schema
  edits (`schema/edits`) never reach it; another workspace's publish removing it is refused
  until the work changing it is published or discarded.
- **A type with no file** (story `1166`, `unfiled-types.ts`). An earlier release could leave a type whose alias no file can be named for (`has space`). A workspace reads Main's, and no publish of other types takes it away. Given an alias that can be used, it has its file there, and the
  publish renames Main's. Deleted there, the workspace notes it by the type's key (`components/content-types/<key>.type.ts`), and the publish deletes Main's. That deletion can't be reverted once it is published, as there is no file to put back; *Undo change* takes it back until then.
- **A type that pages, media or members are made of is never deleted,** wherever they
  are: in Main, in a workspace or in the recycle bin. The delete answers 409 `InUse`.
- **Discarding or publishing** removes the workspace's copies, its file list, and every
  kept text no list names.

### A type is known by its key (story 996)

A workspace lists its files by path, and Main moves or renames a type at once. So wherever a workspace's
definitions are held against Main's, each file is first put where Main has that type, by the key it has
(`workspace-places.ts`, `definition-identity.ts`). The plan, *Update from Main*, the publish, what is said to be in the
way and a file's own diff all ask there.

- **A type Main moved** is published where Main has it, with what the workspace changed, whether it was moved by itself,
  with its folder, or by its folder's rename. One the workspace deleted is deleted there. A file that imports it is made to
  import it from where it is; so is one that uses a member type, which is Main's alone.
  Its template goes with it, also in a workspace that has changed nothing yet (story 1205).
- **One the workspace moved** takes what Main changed in it since. Nothing is asked in either case.
- **Moved or renamed on both sides** differently, it goes where the workspace put it, under the name the workspace gave it. The
  publish shows the move.
- **What is asked is as before:** a field, a setting or a place in the layout both changed differently, by the file as Main has it now; and a
  type one side deleted that the other changed.
- **Deleted on both sides,** the publish says that it is gone from Main already (`gone-from-main`, a warning in its answer), and
  never that there was nothing to do.
- **What a scheduled workspace is warned of** (story `789`) is still what would stop it. Moving a type it only changes no longer does,
  so nobody is asked; moving one it moves too does, and so does a change to the type wherever Main has it.
- **Nothing is written to find out.** A plan and a release's rehearsal work it out in memory. The workspace's own list is
  put right when it is next written: as it follows Main, is updated from it, or has a conflict answered. That is
  nobody's work, so what it was approved as, its time, its marks and the answers given for it still stand (`workspace-remembered.ts`).

## Definitions in TypeScript (story 505)

A workspace holds the site's definitions as the site keeps them: `schema/`, and under
`components/` each page type, block type and composition as its `.type.ts` beside its
template, each data and media type, and each form (story 527). Those are
code, so the workspace changes them only for someone with Code, and not at all where the code
is locked. Member types (story 540) and workflows (story 674) are Main's alone: it holds no copy
of either, and Main's are laid in wherever its definitions are opened (`withMainOnly`).

- **Its rows are built from both folders,** laid out as the site has them, so a
  definition finds what it imports. Main's are read the same way for a publish's check.
- **A type saved there is written into its copy of the type's file,** in place, its
  comments kept; a renamed page type's template is renamed with it. Languages and forms are
  changed in its copy. A file's Source is read-only in a workspace.
- **A move is the workspace's** until its publish: the type's file and its template leave
  one folder and arrive in another, and the files that import it follow. A folder is
  made there by moving a type into it.
- **A folder with nothing in it is Main's alone** (story `1167`): it has no file for a workspace to hold. It is made,
  renamed and deleted in Main at once, and each workspace's trees show it: types, forms, actions, routes, middleware,
  components, stylesheets and scripts (`withEmptyFolders`, `createWorkspaceFilePort`). A folder of types or forms
  renamed or deleted in a workspace while empty is refused, 409, and one made there, 400. One inside a folder the workspace renamed or emptied isn't shown there.
- **A type publishes as a type:** the three sides are read against Main's
  definitions, published as above (story 474), and the result is written into
  Main's file in place. A side that does not read there is left to the line publish.
- **Every other definition merges by line,** and one the lines leave unreadable is a
  conflict, never a broken Main.
- **The version** moves in the site's own settings file, `schema.ts`. It is raised from Main's; what the
  workspace's says is ignored (story 927, `schema-as-code.md`, "The version is Main's").
- **Where the code is locked,** a type kept in `components/` is code and is not
  changed, in Main or a workspace.

## Components, stylesheets and scripts (story 377)

- **A full copy, frozen at open,** in the same file list as the definitions:
  `components/…`, `stylesheets/…`, `scripts/…`, each text kept once by hash, so
  opening a workspace on a site of thousands of files lists them and copies no text
  another workspace already holds. A file of more than a megabyte is not copied, and is
  refused on save.
- **With the header,** the partial-view, stylesheet and script operations read and write
  the workspace's copy (`createWorkspaceFilePort`); folders are made and removed in
  Main, and the template writes change the page type's template file in the
  workspace, as any other file of it (story 498). A component that does not compile is refused on save,
  saying the line. Where the site keeps these files read-only (story 337), a workspace
  may not change them either.
- **A stylesheet or script made in a folder that isn't there** is made with its folder, as a type is. In Main such a save is a 404 (story `1166`).
- **A folder where a file goes** (`article.type.ts` is a folder), or a file where a folder goes (`css/shop` for `css/shop/new.css`), stops the publish, its rehearsal, and a save in Main, by its name (story `1166`).
- **A type that was broken before, or has no file** (story `1285`, `definitions-beside.ts`, `beside` in `workspace-schema.ts`) stops no save or publish of another. Where a workspace's types, or Main's with a publish over them, have a problem, they are checked without that change as well. A broken file that the change doesn't write is then left out:
  - its type, or data type, is taken as the database has it, so what is composed of it holds together, and its file is not touched;
  - the answer names the file: the `Umb-Notifications` header of a save, and the warnings of a publish;
  - a file the workspace hasn't changed is read as Main has it now, so a workspace opened before the file was mended goes on;
  - a problem that is new, one more in a file that had one, and any in a file the change writes refuse it as before. So does a problem in any other definition, such as the languages or a workflow.

  A type of Main's that no file defines stays as it is, whatever else is published. Deleted in a workspace, it is noted by its key, as the next point has it. Saved there, it is given its file. Nothing writes one as the site starts, since a missing file is also how a deployment deletes a type.
- **A component that was broken before** (story `1283`, `broken-before.ts`) stops no publish of something else. Where the merged components have a problem, Main's are checked as they are too. A file the publish doesn't write may have as many problems as it had, in other words too, as what it imports may have changed; the answer says each as a warning. What stops it is a problem that is new, one more in a file that had one, and any in a file it writes, so a broken file is published only once it is mended. Addresses and middleware are then compared with what Main's files hold, so what the broken file answered isn't said to be taken away.
  While an action, a route or middleware that the site runs is broken, the live site takes none of its code anew. A publish that writes a component, a template or other code there is then refused whole (`heldBackWords`), as its pages would go live and its code would not. The refusal names the broken file and its problem, and tells somebody who may change the site's code to fix it in the same workspace (`fixesCodeIn`): with that file mended, the publish goes through. Somebody who may not, and a change that has no workspace to work in, get the file and its problem alone. Pages, media, settings and types are published beside it. A type made with a template brings the template's file, which is code, so it waits too.
- **A `?` in a component's path:** Bun loads no module from it, so nothing draws with such a file. It stops the publish that writes it, and no other (story `1166`). `crombolo components check` names it. `#` and `%` load as they are.
- **Actions (story 722).** A workspace takes a copy of `components/actions/` as it opens, in
  the same list as its other components, each text kept once by hash. One it has not changed
  follows Main's, as its types do (story 558, below): `follow` brings each such module to Main's
  text on every request with the header, so one Main changed, made or removed is so in the
  workspace, and none of them builds rows, so they move even where its types cannot. One it
  changed, made or removed keeps its own, and is marked "Changed in Main" when Main moves on.
  With the header the Actions row in Components lists the workspace's modules
  (`GET <plugin>/api/actions`), and one is made, opened, saved, renamed and deleted there as a
  template is: with the Code permission, never while code is locked, compiled first, its name
  held to an action's (`workspaceActionFilePort`), audited. Folders are the site's, as a
  template's are: the row offers no folder changes in a workspace, and `actions/folders` answers
  409 "Folders are the site’s, and are changed in Main.". An action is code, so a workflow
  covering *Types and code* covers it. *Undo change*, *Copy to another workspace*, *Update from
  Main*, the diff and the conflict view treat it as any other file, and its screen has the
  "Changed in Main" line any file's has. A post from the workspace's site runs the workspace's own
  action (story 724, below). At the upgrade to 0.108.0, migration 153 gave every open workspace
  without a staged change Main's actions, replacing a copy hidden since story 645, changed or not.
- **Its actions merge with it (story 723).** An action module merges by line with Main's as any
  other component does, and one changed in both on the same line is settled in the conflict
  view; one Main changed and the workspace did not is left as Main has it. Before anything is
  written the publish loads Main's actions as they would be after it, with its other components
  (`componentProblems` in `workspace-schema.ts`), and refuses, naming the file, a module that
  does not compile, an export that is not a function, two modules answering as one id, or a
  component still importing a module the publish removes ("components/content-types/page.tsx:
  imports components/actions/cart.ts, which this publish removes.", `removedActionsInUse` in
  `action-modules.ts`). The preview lists the workspace's actions first, under Actions, "Anyone
  can send to these from the site.", each New, Changed or Removed (story 645's group, read from
  the diff's `actions`). Its diff, the change it is exported as (`GET …/workspaces/{key}/change`,
  `workspace push`) and the change once staged on another site carry them too. Publishing one
  needs the Code permission, as a template's does; a workflow covering *Types and code* covers
  it, and one covering only pages lets it ride along ([docs/workflows.md](workflows.md)).
  `crombolo workspace diff`, `workspace publish` (its `--dry-run` too) and `workspace push` print
  them as `action` lines and answer them as `actions`.
  *Publish*, in the bar and on the Workspaces page, counts a workspace's files with its
  pages (`GET …/workspaces/{key}/files?listed=true`, their paths without a publish plan), so one
  holding only an action is published as one holding a page; its publish view then shows the Actions
  group alone.
- **Posts to its actions (story 724).** `/crombolo/actions/{id}` on a workspace's site, and in
  its preview, answers from the workspace's own actions, where its templates are drawn and with
  what they have: in its process (below), or on the node where it has none. One that changed no
  component posts to Main's, as the workspace.
  - **Where a form was drawn.** Every action form a workspace's site or a preview (a
    workspace's or Main's) draws carries a hidden field, `__place`, and an island's action
    carries it as `$place`, which the browser posts with the call. It names the workspace, or
    none, and whether it was a preview, signed with a key derived from the site's form key
    (`signActionPlace` in `actions.ts`). The live site's forms carry none.
  - **Run by the field, never by a cookie.** A post is run by the workspace its field names,
    and only where the request was let into that workspace's site or preview: one naming
    another workspace, or a workspace the browser is not let into, is answered as a stranger to
    its site is, 404 "There is no such workspace, or it is not yours to see.". A field that does
    not verify is refused 403, "This form could not be checked. Load the page again and send it
    again.". A post with no field runs Main's action, so on a site with no workspace hosts a
    browser holding a workspace's cookie still posts a live page's form to Main; on a
    workspace's own host it is refused 403, "This form was not drawn by this site. Load the
    page again and send it again.". `postToAction` in `server.ts`.
  - **Who may post:** whoever its site or preview lets in: its members, a share link's holder, a
    preview link's holder, its approvers, and an administrator who asked to read it. Each post
    it runs is audited, `ActionPosted` on the workspace, "The action notes.save", with ", from a
    preview" and, for a link's holder, who is not known, ", through a link made by Ada" (or "a
    preview link"), in place of the person.
  - **What it reaches.** A page made, changed, published, unpublished or deleted through
    `site().content` is one of the workspace's changes, made as the `content.actAs` API user and
    audited "In the workspace "Spring sale". Through action notes.write", listed by its diff and
    `workspace diff`, and Main is untouched (`withWorkspaceContent` in `site-content.ts`). Its
    reads are the workspace's pages too. A workspace waiting for approval refuses the write,
    "Waiting for approval, so it can't be changed.", and one holding a staged change, "A staged
    change is not edited here: change it where it was made and stage it again.", as `forbidden`.
    Members, jobs, the shop, the cart and the site's own tables (named queries) are Main's, for
    real: a draft action that sends an email or queues a job does so, unless its developer
    wraps the operation in `interceptable` (story 725, [`actions.md`](actions.md#performed-only-on-the-live-site)):
    then it is intercepted and listed on the page the post returns to, and a job it queues
    intercepts what it wraps too. An action wrapped whole, `interceptable(action)` (story 726,
    [`actions.md`](actions.md#a-whole-action-and-its-scratch-store)), writes neither to the
    workspace nor to Main: its pages, members and jobs go to the tester's visit's scratch store,
    one per workspace (`scratch_record`, migration 155), seen at the pages' addresses by that
    visit alone. The workspace's publish or discard ends every visit's store in it (`onClosed` in
    `server.ts`).
  - **When it cannot answer.** A workspace whose process is stopped for the site's memory (story
    699), ends on its own, runs over its time, or has no actions that loaded answers 503 with
    words naming it, as a page for a browser and problem JSON for a call: "The workspace "Spring
    sale" could not answer: previews are off for now.", "The workspace "Spring sale" stopped on
    its own (exit code 3).". It never falls back to Main's action. An action that throws is a
    500 with a reference, as in Main, its log naming the workspace.
  - **In the process.** The node settles the field, who may post, CSRF, the rate limit and the
    member, then sends the form (files included) and the request's plain values to the process
    (`act` in `workspace-processes.ts` and `workspace-render-child.ts`), which runs the action of
    the generation its pages are drawn with. Its `site()` calls come back to the node, made in
    the post's context, so its page writes land in the workspace. Cookies it sets are set on the
    answer. The process's time limit is a render's.
  - **A form's post** (story 742) is held to the workspace's own forms and types there, before its
    action, and its entry is kept by the node ([`forms.md`](forms.md#sending-a-form-to-its-action-story-742)).
  - **No command:** a post comes from a page. `crombolo components intercept` tries an action of the
    folder's, as Main's preview would run it ([`actions.md`](actions.md#trying-an-action)).
- **Its routes (story 769).** `components/routes/` is copied, followed, marked, undone, copied, updated
  from Main, compared and settled as its actions are (above): `isRoutePath` in `action-modules.ts`. The
  site's own request for a route follows Main's too, once each time Main's change, so a workspace opened
  before it held routes has them. With the header the Routes row lists the workspace's
  (`GET <plugin>/api/routes`), and a save, rename or delete there is tried first with the workspace's
  files (`workspaceRouteTrial` in `ports.ts`), refused where its routes would not serve, and asks what a
  save in Main asks. Folders are the site's. `crombolo components new routes/<name> --workspace <name>`
  writes one.
  - **Who answers.** A request on the workspace's site, or in its preview, that no page, file or API of
    Crombolo's answers first is matched against the workspace's routes and its extensions' and bundles',
    which are Main's (`workspaceRouted` in `server.ts`, `workspace-routes.ts`). A path the workspace took
    away is 404 there. One that changed no component is answered by Main's code, as the workspace.
  - **Where it runs.** In the workspace's process, or on the node where it has none. The node keeps the
    route's rules: members, the anti-forgery check, CORS, the time limit (`CROMBOLO_ROUTE_TIMEOUT_MS`)
    and the rate limit, counted for each workspace apart from the live site. Bodies cross both ways in
    pieces of at most 64 KB, each sent when the other side asks for it (`workspace-streams.ts`), so a
    route's answer is made no faster than the visitor reads it, whatever its type or size. A visitor who
    leaves aborts the route's `signal`.
  - **When it cannot answer:** 503 naming the workspace, "The workspace "Spring sale" could not answer:
    its routes could not be loaded.", where its process is stopped, its routes do not load or clash, or
    the route runs over its time (504 on the live site). Never Main's answer. A process that ends partway
    through an answer ends that answer. Its pages, stylesheets and scripts are still served.
  - **Who may call one:** whoever its site or preview lets in. Each `POST`, `PUT`, `PATCH` and `DELETE` is
    audited, `RoutePosted` on the workspace, "The route POST /api/records", with ", from a preview" and
    ", through a link made by Ada" as an action's is. A read is not. A pre-flight to a workspace's host
    is answered alike for a workspace that is there and one that is not.
  - **What it reaches** is what an action reaches ([Posts to its actions](#components-stylesheets-and-scripts-story-377)):
    pages through `site().content` are the workspace's changes, refused in one waiting for approval or
    holding a staged change; the rest is real unless wrapped in `interceptable`.
- **Its routes publish with it (story 769).** Before anything is written the publish loads Main's routes as
  they would be after it, beside its extensions' and bundles', and is refused, naming the route, where
  they would not load or would clash (`componentProblems` in `workspace-schema.ts`). `route-changes.ts`
  says what changes of the addresses, `routes` in the diff: added, taken away, changed in its methods or
  callers, and each protection turned off, in the words of a save. A module whose code alone changed is
  listed as a file only.
  - **An address nothing will answer** is an item, `route-removed:<address>`, that stops the publish until
    it is accepted by that or by `route-removed`: "Nothing will answer /api/records/:species.
    records-list.tsx may still call it." The files are the components and scripts, as published, whose text
    has the address, or for one with parameters what is before the first: a text search, so one that
    builds the address from pieces is not found. An address another route answers is not one.
  - **Asked** in the back office at *Publish*, *Send for approval* and a publish without approval, and as a
    route is deleted in the Routes row. A publish from the list of workspaces opens the publish view instead
    where an address goes or a protection is turned off.
  - `crombolo workspace diff` and `workspace publish`, its `--dry-run` too, print `route` lines first and
    answer `routes`. `workspace publish --yes` stops without `--accept-lossy route-removed`.
- **Its middleware (story 771).** `components/middleware/` is copied, followed, marked, undone, copied, updated
  from Main, compared and settled as its routes are (`isMiddlewarePath` in `action-modules.ts`). With the header
  the Middleware row is the workspace's (`GET <plugin>/api/middleware`): its modules are made, saved, renamed,
  deleted and moved up and down there, each tried first with the workspace's files (`workspaceMiddlewareTrial` in
  `ports.ts`). Folders are the site's. `crombolo components new middleware/<name> --stage <stage> --workspace <name>`
  writes one.
  - **What runs.** On the workspace's site and in its preview, its own set runs where the config lists
    `componentMiddleware()`; the config, and what else it lists, is Main's. Main's preview runs Main's
    (`componentMiddlewareFor` in `server.ts`, `workspace-middleware.ts`). A request runs one set to its end,
    whatever is saved meanwhile, and the set is part of the ETags of the pages it was run around.
  - **Where it runs.** In the workspace's process, or on the node where it has none. The node answers `next()`:
    the request crosses in, a rewritten one back out, and the answer in and out again, their bodies in pieces as a
    route's are (`workspace-middleware-calls.ts`). One the config stops reading is stopped at its source. `after()`
    and `interceptable` work as in the workspace's actions. The time limit is `CROMBOLO_MIDDLEWARE_TIMEOUT_MS`,
    and neither starting the process nor what `next()` waits for counts in it.
  - **When it cannot run** the site answers its error page, never a page without it and never with Main's: one that
    throws or overruns, a process that stops during a request, or files that do not load. A workspace whose files
    stop loading goes on with its last good set; with none, the page names the file.
    One that cannot be brought up to date with Main's answers the error page too, and tries again at the next request.
  - **One off on the live site** is off in every workspace. A workspace may turn it on for itself, for its site and
    preview alone: from the list, or with `crombolo components middleware enable <name> --workspace <name>`;
    `disable` has it follow the live site again. It asks for Code, works while code is locked, and is audited on the
    workspace. One that is on live cannot be turned off for a workspace. It is kept in `key_value`
    (`Crombolo.ComponentMiddleware.Workspace.<key>`, `workspace-middleware-switch.ts`), follows a rename, and is
    removed when the workspace is published or discarded.
  - **At a publish** `middleware-changes.ts` says what changes, `middleware` in the diff, listed with the routes: one
    added or taken away, one whose stage, matcher or name changed, and a stage's new order. "Runs on every page" is
    said of one added, or changed to do so, "Not run" where the config does not list its stage, and "Stays off" of
    one off on the live site: a publish never turns one on, whatever the workspace called it or ran. The publish is
    refused, nothing written, where Main's middleware would not load after it. A publish from the list of workspaces
    opens the publish view where any changes. `/:path*` is every page but the home page, so it is shown as written.
- **Its own views.** A workspace that changed a component renders with a tree of its
  own (`workspace-views.ts`): its whole copy of the components written into a folder
  under `<componentsCacheDir>-workspaces/<key>/`, with a snapshot over it, so an
  unchanged template importing a changed component renders the changed one, and each
  save is read fresh at a new path with nothing restarted. Its actions are its own (story
  722), so a template importing one it made or changed compiles, and a generation whose
  actions fail their checks is not taken; a post runs that generation's (story 724). One that changed none renders
  with Main's, and opening one builds nothing. The tree lives in the workspace's own
  process (below).
- **A process of its own (story 378).** A workspace that changed a view renders in a Bun
  child process (`workspace-processes.ts`, `workspace-render-child.ts`), started at its
  first render. It opens its own connection to the site's database and builds the
  workspace's published cache and views; the node resolves each page and settles who may
  see it, then hands the process the page's key and the request's plain values over
  Bun's IPC. It writes nothing. A template that never finishes, crashes or grows only
  ends that process: the page answers with an error naming the workspace, and the next
  request starts it again, while Main's pages are served throughout. Its limits, each a
  setting:

  | Setting | Default | |
  |---|---|---|
  | `CROMBOLO_WORKSPACE_PROCESSES` | 10, or what half the memory limit has room for (story 699) | processes on a node; past it the least recently used is stopped |
  | `CROMBOLO_WORKSPACE_PROCESS_IDLE_MINUTES` | 30 | stopped after this long unused |
  | `CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB` | 1024, or its share of that half | stopped past this much memory, reported every two seconds |
  | `CROMBOLO_WORKSPACE_RENDER_SECONDS` | 30 | one page's time; past it the process is stopped |

  While the site is short of memory none is started, and those running are stopped: the
  preview answers 503, "Previews are off for now" ([`operations.md`](operations.md), "When a
  site is short of memory").

  A publish or discard stops it too. A database in memory (`CROMBOLO_SQLITE_FILE=:memory:`,
  as the unit tests run) cannot be opened from another process, so there the workspace
  renders on the node as before. Site search works in the process; signed deferred
  parts are Main's renderer's.
- **`after()` (story 772).** What a workspace's own action gives [`after()`](rendering.md#after-the-answer-is-sent)
  stays in its process, where the code is, and the node that answers keeps its place in line
  (`workspace-afters.ts`): it is told of each, says when the answer has gone and one is to run, answers what it
  asks of the site's services as the request's, and times, counts and logs it. A process with one waiting is not
  stopped as idle. One stopped or crashed before its turn loses it, and the log says so.
- **Its islands (story 755).** Each generation of the workspace's views has its islands built with
  it, as Main's are ([`rendering.md`](rendering.md#islands)), all of them and from its components;
  a page asked for while they build waits for them.
  - **Where.** The workspace's process asks the node, which builds them in a process that lives for
    that one build (`island-builds.ts`, `island-build-child.ts`): some 30 MB for about a tenth of a
    second, all of it given back ([`operations.md`](operations.md#the-memory-a-site-needs)). One
    build runs at a time on a node, Main's own included, which goes before the workspaces' that
    wait. A build has half of `CROMBOLO_WORKSPACE_RENDER_SECONDS`, its wait included, and ends with
    the workspace's process.
  - **A build that fails**, or runs over its time, is logged with the workspace, the component and
    why: "The islands of the workspace "Spring sale" did not build; its pages show each island's
    fallback: components/shared/map.tsx:3: Could not resolve: "virtual:words"." The pages are drawn.
  - **Its files** are at `/crombolo/islands/<generation>/…` on the workspace's site, in its preview
    and through its preview link, to someone let into it and never kept by a cache. Anywhere else,
    another workspace's site included, they are 404. A node that did not draw the page brings the
    workspace's views up to date first.
  - **Where Vite builds the site's islands** (`islands.manifest`, or `islands.devServer` in
    development), the workspace uses Main's until it changes what runs in the browser: a
    `'use client'` component, a module in `components/client/`, or a file either imports
    (`changesBrowserCode` in `islands.ts`). From then Crombolo builds them all, since two builds on
    a page are two copies of React. One that needs a Vite plugin does not build, and shows its
    fallback until it is published and Vite has built it.
- **The site's services, from that process (story 717).** `site()` and `cart()` answer there as
  they do in Main, as the same visitor. Media and the shop's listings are worked out in the
  process, which keeps up to 8 MB of media; every other call (queries, members, jobs, content, the
  shop's reads, the cart, the customer) goes over the same IPC to the node, which makes it with the
  services it built for that request, in the request's own context, and says whether the answer made
  the page personal. A refusal comes back as the same `Outcome`, an error as the page's error in the
  same words. What crosses is plain values: a query that answers a class instance loses its methods,
  and one given or answering a function is an error saying so. One place says what may be asked:
  `packages/server/src/workspace-services.ts`. The page checks before a publish have the services too.
- **The rest of a page, in that process (story 719).** The site's forms are sent when they change,
  and it signs their tokens with the site's key. A form's field an extension makes (story 750) is
  drawn and checked by the node, which the process asks. A product's own address, the result of an
  action (`actionState()`) and what a status page answers (`usePage().outcome`) are the request's,
  settled by the node and handed over. What a visitor submits goes to the node, not the process.
- **A process that keeps failing is reported (story 396).** Each node records in the
  database which workspaces' processes it runs, and each failure: a process that exits on
  its own, a render over its time, or one that never comes up ready. A template that
  throws on one page is that page's error, not a failure, and a process stopped for
  idling, its memory or another workspace needing its place is not one either. Failures
  older than an hour are pruned. Each failure logs `workspace.process.failed` with the
  workspace's key, the node and the reason. `GET <plugin>/api/workspaces/processes`, for
  anyone with the Settings section, by cookie or bearer, answers for the whole site from
  any node: each workspace with a process on a node seen in the last minute, and each
  with three or more failures in the hour, as
  `{ key, name, owner, nodes, running, failing, failures, lastError, since }`. `/health`
  counts the failing ones in `workspaces: { failing }`, naming none, and stays 200: a
  workspace failing is its owner's to fix, not a reason to drain a node.
- **`GET /{key}/render?path=/`** renders one page with the workspace's views on Main's
  published content, for its members, until the workspace has an address of its own
  (`379`), which also serves its stylesheets and scripts.
  Someone it is shown to, and anyone reading Main's (`main/render`), is held to the
  page the path resolves to: one they may not read is 404, however the path is written
  (story `662`).
- **Files the site reads only as it starts** (its `package.json` and lockfile, those of `extensions/<id>/`,
  `crombolo.config.ts`, routes, jobs, handlers, middleware that is not in `components/middleware/`, and what `package.json`
  names as the site's code in `crombolo.code`) are carried by an
  administrator, or whoever holds *Install code on this site*, with `PUT /{key}/site-files { path, text }`, and listed as
  taking effect at publish. An import puts them in its change too (story `1220`, [`content-transfer.md`](content-transfer.md)).
  (`server/src/held-code.ts`)
  - **One that isn't text** (a package kept in `bundles/`, say; story `1259`) is held as a [public file](#public-files-story-1221) is: by a line that names its SHA-256 and size, with the bytes in the media
    store, kept for good once published, under the same limit. So is one over 64 MB, and a text that itself reads as such a line, so that no file is taken for another. Two sides of one are never joined: a
    conflict is answered with one side. It keeps the permissions of the file it replaces.
  - `PUT /{key}/site-files?path=` takes such a file, text or not, as the body, and `DELETE` with the same takes one away. `crombolo workspace code set <workspace> <file> [--as <path>]` and
    `crombolo workspace code remove <workspace> <path>` do the same. A package in `bundles/` may be put there whatever `package.json` names.
  - **A package kept in the site** is tried with the bytes the publish gives it, also where the change replaces it and leaves `package.json` alone. The lockfile has its SHA-512, and one it wasn't made with is refused: Bun would
    install the copy it has of the old one.
  - Its publish, and its revert, say *Its code takes effect once the site restarts*, and the site waits for a restart: `crombolo
    status` and `/health` list the files until it has started again. Nothing is restarted by itself.
  - Where `runtimeInstalls` is off, a change to what is installed (the lockfile, or anything in `package.json` but its name,
    scripts and the like) is refused, with nothing written, as it is published, tried or reverted.
  - **Packages are installed once the publish, or the revert, has gone through** and its files are in place: the site's own and those
    of each extension's folder it changes, from the lockfile. No lock is held meanwhile, and the publish answers when it is done.
    One that fails leaves the publish as it is: the site tries again every minute, and the publish, `crombolo status` and
    `/health` say not to restart until it has worked. `crombolo revert` takes the change back. A server that stops halfway leaves
    it to the next: `crombolo start` installs what is missing before it reads the site's code, and starts all the same where it
    can't. A deploy doesn't restart a site whose packages aren't installed. A revert takes no package out of `node_modules` that
    `bun install` leaves there. (`server/src/site-packages.ts`, `folder-install.ts`)
  - **Packages are tried before the publish.** One that changes them installs them first in a folder of its own,
    `.crombolo/trying/`, as `bun install --frozen-lockfile --ignore-scripts` would: ten minutes at most, outside any
    transaction, and the folder is taken away after. Where that fails the publish is refused with what the install said, and
    nothing is written. What else refuses the publish is said first, without the wait. A rehearsal and a revert don't try them:
    a revert whose packages can't be had any more goes through, and says they aren't installed.
    Where the site's packages, or what the workspace holds, changed meanwhile, it is refused and can be published again.
  - **Given a time,** they are tried as the time is set, which is refused where they can't be installed; again within the hour
    before, telling whoever set it if they can't be; and at the time, before it goes live, so it may be minutes late. Meanwhile
    others due go live, unless they change packages too or change something it changes. Those wait for it, and the hour after
    which a publish counts as missed starts from then. A release is tried once, with all it holds. A server that stops gives
    the trial up, and the publish is taken up again by the next look. (`server/src/package-trial.ts`, `trials-beside.ts`)
  - Where the host delivers the code (`codeFromHost`, [`bundles.md`](bundles.md#where-the-host-delivers-the-code)), no workspace
    is given one, and one that holds some from before is refused at its publish, naming them.
  - **On servers that don't share a folder** a publish, or a revert, that holds one of these files is refused, saying why, as it
    would write them on one server only. Pages, templates and components are published there as on any site. Put the code on
    each server with a deploy of the site's code. A server counts for a minute after it was last seen; each records the id of
    its folder (`.crombolo/place`, `server.place`). While one of an earlier release runs, which records none, it is refused too.
  - What each asks is decided in `server/src/published-code.ts`.
- **Merging** merges each file three ways as for definitions, then compiles and imports
  Main's components with the published ones laid over them, refusing where one would
  break and saying where; then writes every file where it lives, put back if the publish is
  reverted, and tells every node to take a new generation of the views. Publishing
  templates, actions, routes, middleware, stylesheets, scripts or public files needs Code; a file the site reads at start,
  *Install code on this site*, or an administrator.

## Rolling back in a workspace (story 691)

A page or a Library item is rolled back in a workspace as any other change is made there:
Main keeps it as it was until the publish, and refuses a rollback of its own. One asked for in Main's back office asks which workspace first.

- **The versions** are Main's, up to where the workspace's copy began and after, and the
  workspace's own saves, newest first, each tagged *Main* or *This workspace*
  (`DocumentRepository.versionsHere`). Another workspace's are neither listed nor read: rolling
  back to one is a 404.
- **What rolls back** is shown before it is done (`GET …/history/content/versions/{id}/rolls-back`,
  `rollsBack` in `page-history.ts`): each field whose value differs, now beside the version's,
  a field Main changed since the version tagged *Changed in Main since*
  (`DocumentRepository.changedInMainSince`). The whole version comes back: there is no choice
  per field in the back office (the command line's `--property` and `--culture` remain).
- **A rollback is a new version,** the workspace's newest, its event `rollback` with
  `content_version.rolled_back_to` the date of the version it brought back (migration 148,
  `AddRolledBackTo`), listed as *rolled back to <when>*. No
  version is removed, so a rollback is itself rolled back by picking an earlier one. It is a
  change of the workspace's like a save: in its Changes list, and, where Main changes the item
  after it, a conflict at the publish (story 679).
- **Where:** the Management API's `PostDocumentVersionByIdRollback` and
  `PostElementVersionByIdRollback` with the `Crombolo-Workspace` header (`WORKSPACE_OPERATIONS`),
  which is how the back office sends one asked for in Main (story 1114); and the History
  routes (`<backoffice>/crombolo/api/history/…`), which take the header too, refusing a published
  workspace and a write to one sent or staged. In the back office the item's *Rollback*
  action, while the tab is in a workspace, opens the workspace's screen in place of Umbraco's
  own (`workspace-rollback.js`, the condition `Crombolo.Condition.InWorkspace` appended to
  Umbraco's two rollback actions); its History tab tags each version the same way, and says
  *Current* and *Restore* where in Main it says *Draft* and *Restore as draft*, as a workspace
  holds no drafts (story 851, `historyWords` in `history-model.js`). From the
  command line: `crombolo content rollback <item> <version> --workspace <name>` and
  `crombolo content history <item> --workspace <name>`.
- **A version the workspace saved** is read, compared and rolled back to only there (story 893): from Main it is *not found*.
  [Who is shown what a workspace holds](permissions.md#what-a-workspace-holds-and-who-is-shown-it).

## Publishes in a page's history (story 714)

A page's History tab lists each workspace published into it as one entry, in place of the versions
the publish wrote: the workspace's name, "Published <date> by <name> · sent by <name>", and "Goes live
<date>" where its request set a time. *Sent by* is there only where it was sent for approval; an
approved publish is made as its sender, so *by* is its last approver.

- **Which versions are a publish's** is read from its change: those after the page's
  `before_event_id`, up to its `event_id` (`page-merges.ts`). `itemHistory` gives them a `workspace`,
  and lists those apart in `workspaces`. A workspace's own versions are never a publish's.
- **One that wrote no version of the page** (it moved or scheduled it) is listed, with nothing to
  compare or restore. So is one whose versions cleanup removed, which reads "No longer kept.".
- **Chosen,** it is compared with the version before it, and its comments are below
  ([`comments.md`](comments.md)). Restoring brings back the page as it was just after it.
- **One language** lists the publishes that changed that language or what all languages share.
- **A Library item's** history lists its versions alone.
- ***See the change*** on an entry a publish made opens that change's page, in the History of a page, a media item and a Library item (story `1149`).
- `crombolo content history` names each version's publish, who published it and who sent it.

## Every operation is tried (story 892)

`tests/workspace-operations-*.test.ts` try each operation in `WORKSPACE_OPERATIONS` on an item made in the workspace, on
one of Main's and on one of Main's changed there, for each type. Each is judged by what it did: read back there, Main
and another workspace unchanged, and Main the same once published. An operation added to the list needs a try in
`tests/support/workspace-*-tries.ts`, or the suite fails.

Each is tried again on a page or Library item of Main's that was never published, has a newer draft of its name and value, or
was taken down with a draft (story `926`, `tests/workspace-operations-drafts*.test.ts`). `publish()` in
`tests/support/workspace-operations.ts` holds every publish of theirs to *What goes live* below: a draft it would take is asked about,
with Main untouched until it is accepted, and no other is. When the draft was saved, languages, approvals, undo, copies and what is
below are tried by hand in `tests/workspace-main-drafts*.test.ts`.

`tests/pages-in-a-workspace.test.ts` asks the back office's own routes that take a page's id for a page only the workspace
has (story `1009`). A route that answers as if there were none ignores the workspace: it fails, unless it is listed there with
why it is Main's. An operation on pages in neither `WORKSPACE_OPERATIONS` nor `WORKSPACE_REFUSALS` is listed there the same way.
A media or Library item is checked before a save against the workspace's own type too, and what is above it is as the workspace has it
(story `1019`, `tests/media-and-library-in-a-workspace.test.ts`).

A publish goes ahead whole or not at all: a move, order or removal Main refuses stops it, with the reason,
and the workspace is kept.

## Public files (story 1221)

A workspace holds what it does to the site's `public/` folder, and nothing live changes until the publish.

- **How it is held.** An ordinary file of the workspace at `public/<path>`, whose text is one line: `public file sha256:<hash> <size> bytes` (`publicLine`,
  `packages/core/src/public-file.ts`). So conflicts, the publish's base, a change's record and a revert treat it as any other file, whole and never merged by line.
- **The bytes** are kept once each in the media store under `.public/`, listed in `public_blob` (migration 188), from the moment they are taken. No server keeps them on its own
  disk between two requests, so any server takes any of them. They are read and written a piece at a time.
- **Nobody reaches them by address.** The key in the store has a random id that no route and no error tells, `/media/` answers for nothing under `.public/`, and `publicUrl` is never asked for one. A media folder on
  disk is not served as a folder. In an S3 bucket they are written `private` where the site sets an ACL, and with none by the bucket's own rule; an Azure container has one rule for all in it. In a bucket or
  container that anyone may read, the random id is what keeps them unseen, as with media staged in a workspace.
- **A path the site doesn't serve** is refused: one outside `public/`, one under an address of Crombolo's own, and a file or folder that begins with a dot, except in `.well-known/`.
- **Who may.** What puts a stylesheet or a script in a workspace and publishes it (*Code*), and a workflow that covers code covers these.
- **On the workspace's own site** its public files are served over Main's, never stored by the browser, and one it removes is a 404 there.
- **Publishing** gets the bytes ready beside the site's folder before the transaction, on the disk `public/` is on, so a full disk refuses it with nothing changed. They are renamed into place after the
  commit, as the other files of a publish are ([Stopped halfway](#stopped-halfway-stories-788-1098)), and the other servers are told. What a stopped server got ready goes once it is an hour old.
- **What it replaces is kept** in the store first, for as long as a change names it, which is for good. A revert puts it back, and removes what was added.
- **Refused by name, before anything is written:** a file where a folder goes or a folder where a file goes, and a path that differs from another only in case.
- **Removing one** is accepted as for any file (`file-removed`).
- **Bytes nothing names go,** each hour, once they are 24 hours old. What goes is decided in one place, `bytesToLetGo` (`packages/data/src/repositories/public-blobs.ts`).
- **A `.gitkeep`** is no public file: it is not listed, sent or removed.

| | |
| --- | --- |
| `PUT /{key}/public-files?path=` | the file as the body: `{ path, size, replaced, unchanged? }`. `Crombolo-Sha256` is checked where it is given (400). 413 over the limit, naming `CROMBOLO_REMOTE_MAX_UPLOAD_GB` |
| `DELETE /{key}/public-files?path=` | removes it from the workspace's site, or takes out one the workspace added |

`crombolo workspace public set <workspace> <file> [--as <path>]` and `crombolo workspace public remove <workspace> <path>` do the same. The back office shows one among a
workspace's changes, compared by size; adding one there is story `1241`. How they move to another site is in
[`remote-protocol.md`](remote-protocol.md#a-changes-public-files-story-1221).

## Media and the Library (story 390)

- **Made and changed as pages are,** through the media and Library operations with the
  header (`WORKSPACE_OPERATIONS`): an item made there is a node of the workspace's own
  (`WorkspaceMedia`, `WorkspaceElement`), and a change to a Main item is a version of
  the workspace's, its moves and deletes waiting for the publish. An item made there is moved at
  once, and binning or deleting it takes it away, with its file unless something else names that
  (story `891`). The order items are put in is published too (story `892`). The *Restore* of their recycle bins, the
  Library's folders and copying a Library item are Main's. A Library item is rolled back in a
  workspace as a page is (story 691).
- **A file is placed as any upload is,** at a path never reused in the site's one store,
  and named only by the workspace's version: Main's ownership index
  (`content.file_url`, `node_file`) is untouched, so Main answers 404 for it, as for a
  missing file. The workspace's site serves it, crops and sizes included, because the
  workspace's own values name it. Anywhere else it
  goes to someone signed in to the back office who may open its media item in that workspace
  (story `866`), so *Details*, the media list and the pickers show it: `private, no-store`,
  crops too, and still 404 to everyone else. Where the store is read directly (a public bucket or a
  CDN), its random path is all that keeps it unseen.
- **Its lists are the workspace's:** the folder view holds what it made beside Main's, and the
  addresses of pictures (`GetMediaUrls`, `GetImagingResizeUrls`) are of its files.
- **The publish moves no bytes:** media and Library items publish before pages, through their
  own kinds' Main writes, under the media tree's lock too; the published save points the
  ownership index at the file. A file replaced on both sides is a conflict on its
  `umbracoFile`, settled by choosing one.
- **Paths are those it has there.** `library:/…` and a media path name an item by where and what it is in
  the workspace, so a second `--workspace` update starts from what the first left. `media folder new` makes
  a folder under one made or renamed there, and is refused where one it needs is not found.
- **Discarding** removes the workspace's items, then, once committed, each file its values
  named that nothing else in the site names.
- **A file the live site received, added by hand** (story 548, the live side's Received
  files): its copy is made as a media item where an upload by the person goes, in the tab's
  workspace (their own where the site requires one, opened at that first change) or Main,
  in the folder they pick there ([forms](forms.md#files-sent-with-entries-added-to-the-library-story-548)).

## Languages, the dictionary, blueprints and forms (story 392)

- **Languages** are the workspace's copy of `schema/languages.ts`, read and written
  there by the language operations with the header. The publish brings the file in with
  the other definitions, and the sync applies it. Where Main has no such file, as on a site whose
  languages were only ever set in the database, the workspace's are compared with the languages Main
  has (`mainLanguagesFile`, story `861`): only what it adds, changes or removes is said, and one it
  removes is accepted as below. The first change to them keeps Main's languages then as what it began from.
- **A language it removes** (story `888`) is deleted from Main as the workspace is published, with all it holds, as one
  deleted in Main is ([Deleting a language](data-model.md#deleting-a-language)). `workspace-language-removal.ts` plans it, and
  `LanguageRepository.drop` does it last in the publish's transaction (`atEnd`), once the pages and the change are
  written, as those may name it. The files it leaves unnamed go after the commit.
  - Only what the workspace took out goes: in the copy it began from or was last updated from, not in its own, and still in Main's.
    Any other language the published file would lack is kept in it. One an import into the workspace did not bring is left out of
    the file, stays in Main, and is not listed as removed.
  - Anything it holds has to be accepted (`language-values-dropped`), said with its counts. What is accepted as the
    workspace is sent, approved or scheduled carries `seen`, which stands for all the language holds, so a value written in it
    since asks again. One with nothing in it goes with nothing asked.
  - Its synonyms stay, as when one is deleted in Main, and are named to be accepted
    ([Synonyms](search.md#synonyms), story `910`).
  - Refused as in Main: the default, unless the workspace began with it so and chose another, one another falls back to, and
    one that another workspace sent for approval or scheduled has changes in. The language's row is locked as the publish plans, so nothing is written in it meanwhile.
  - An administrator alone publishes one that holds anything. Someone limited to languages does not publish one outside theirs.
  - The user groups' files are written without it as part of the change, and `domains.ts` beside it: the change does not
    carry that file, as its hostnames are each site's own.
  - Undoing it writes the files back, so the language returns with nothing in it and its hostnames do not. The undo says so first
    (`emptied`).
  - Reverting a publish that added one takes it out the same way (story `900`, [`changes.md`](changes.md#a-language-the-change-added-story-900)).
- **Nothing is written in a language only the workspace has**, until the publish (story `897`): a page's
  values are kept against a language of Main's. A save with a name or a value in one is refused, saying so, as one in a
  language nobody has is, and nothing of it is saved; an empty version in one is left out. `DocumentRepository` checks every
  create and update of a page, a Library item, a blueprint and media, so every way in is covered. A publish, an unpublish, a
  bring-back that name such a language are refused in the same words (`cultureLacking`). In the workspace the back
  office leaves the language out of the picker and the editors (`app-languages.js`); the Languages screen and the dictionary
  have it. Story `946` makes languages settings of the whole site, so that they can be written in at once.
- **The dictionary** is a file of the workspace's own, `content/dictionary.jsonl`: one
  item per line, with its key, parent and translations, in name order. Until the
  workspace first changes it, it reads Main's rows. It merges three ways by item,
  and within one by language (story `585`): what one side changed comes through, and the same
  words, name or place changed on both is a conflict,
  settled by choosing one (`files/resolve`). An item the workspace removes is accepted
  by name or kind at the publish (`dictionary-item-removed`, story `402`), as a deleted page
  is. The publish writes the result into Main's rows in its own transaction, a name used again or traded
  included, and is refused where Main has given a name to another item or deleted what one is under (story `892`). Exporting
  and importing a dictionary file are done in Main.
- **Blueprints** are held as pages are: one made there is a node of its own
  (`WorkspaceDocumentBlueprint`), and a change to Main's is a version of the
  workspace's, its delete waiting for the publish. One can be made in a folder (story `616`).
  Their folders, moves and history are Main's. A type is offered those of the workspace.
- **Forms** are set up through Crombolo's own routes, which read and write
  `components/forms/` as files. With the header (the back office sends it on these calls too), a
  request runs against a folder holding the workspace's copy (`inSchemaPlace`), and
  whatever the request changed there becomes the workspace's files. `forms new` and `forms remove` with
  `--workspace` read its copy too, and removing a form made there leaves nothing to publish.
- **What a removal costs is checked against the site.** A language that holds values becomes a
  change that loses something (`language-values-dropped`), accepted by name before the publish goes
  ahead. Each removal says how many pages it affects and how many are live (story `832`,
  [`schema-as-code.md`](schema-as-code.md), "What a change costs"). Without data at stake it publishes as it is. A form's field is its type's property, and one
  taken away is accepted by name as any property is; the entries keep its answers.

## Workflows are set in Main (story 674)

A workspace cannot change the workflow that judges it. Workflows are set on the *Workflows*
card in Settings, in Main, and take effect at once ([workflows](workflows.md#where-workflows-are-set-story-674)).

- **A workspace holds none.** It takes no copy as it opens, and Main's are laid in wherever its
  definitions are read. The workflow routes ignore the `Crombolo-Workspace` header.
- **Refused, naming the file:** a write under `components/workflows/` through a workspace's file
  routes (`"<path>" is a workflow, and workflows are set in Main, in Settings.`), and a change
  carrying one staged into a workspace, packed from another site or not (`its file "<path>" is
  a workflow, and workflows are set in Main, in Settings`). A site bundle staged as a change
  (story 680) leaves its workflows out and names them (`workflows`, and a note).
- **Not marked or published:** `workspace-marks` passes a workflow file by, a publish
  leaves one out.
- **The upgrade** (migration 145, `TakeWorkflowsOutOfWorkspaces`) takes every workflow file out
  of each open workspace's list. `crombolo upgrade check` names each workspace whose changes to
  a workflow it takes out (`workflowChanges`), before it runs.
- **The workspace's site** renders with its own languages and dictionary.

## Settings (story 544)

Search and sharing's content settings, each extension's settings but its secrets, media
access rules and item policies (`crombolo media access` too, story `892`), and the redirects added by hand are held as the dictionary
is: a file of the workspace's own once it changes one (`settings/…`,
`content/redirects.jsonl`), merged with its other changes by item. Its site renders with
its own search and sharing and redirects, and every server reads what was published at once; media access and an extension's settings take
effect once published. Secrets, e-mail, the sitemap, indexing and robots.txt are Main's,
written there from any workspace. [`changes.md`](changes.md#settings-in-a-change-story-544).

## Looking at a workspace (story 379)

- **Its own host.** With `CROMBOLO_WORKSPACES_HOST` set, such as
  `{workspace}.preview.example.com`, a request on a workspace's host (its key's 32 hex
  digits for `{workspace}`, and `{host}` for one of the site's own hosts) is answered from
  that workspace's site. Unset, a cookie on the site's own host switches the view; the
  site's own host with no cookie is Main.
- **Its site** (`workspace-sites.ts`) is a published cache of its own over
  `DocumentRepository.inWorkspace(…).loadPublished()`: Main's published pages, with
  each page the workspace changed as it goes live: one it changed or made is as last saved
  there, and one that stays down or comes down is not there (story `793`). It renders with the workspace's views where it changed any, and serves its
  stylesheets and scripts at `/css/` and `/scripts/`. A request reads the workspace's
  revision (its newest event, its newest waiting change, its changed files) and the
  cache starts again when it has moved, and the request waits for it (`readersWait`), as a
  visitor to the live site does not; nothing goes on the cache instruction stream. A
  node keeps `CROMBOLO_WORKSPACE_SITES` (3), each dropped after
  `CROMBOLO_WORKSPACE_SITE_IDLE_MINUTES` (15) without a visit.
- **Rendering, the Delivery API** and everything else handed the site's cache and
  renderer answer from the workspace while a request is served for it: the server's
  `cache` and `renderer` follow the request's scope. The Delivery API does at both its
  addresses, Crombolo's `/crombolo/delivery/api` and Umbraco's `/umbraco/delivery/api`,
  under the same rules (story `711`). So are its actions (story `724`), its members' sign-in,
  `/umbraco/members/`, what a visit's scratch store shows, `/crombolo/scratch/` (story
  `733`), its islands (story `755`), and the scripts its pages load, `/crombolo/forms.js`,
  `deferred.js` and `bundle.js`, with the forms and deferred parts they ask for (story `758`);
  nothing else under the back office's path or `/umbraco/` is ever a workspace's
  (`besideWorkspaceSites`, `workspace-access.ts`).
- **Who may look:** a member, who gets in by `POST /{key}/open { path }`: a link with a
  signed token used once within five minutes and swapped for a host-only cookie, checked
  again on every request (still a member, still enabled, the workspace still open); or
  whoever holds a link a member made (`POST /{key}/links { days }`, at most
  `links.maxDays` / `CROMBOLO_LINK_MAX_DAYS`, 0 by default, which makes none; story
  `447`), reusable until it lapses or
  is withdrawn (`DELETE /{key}/links/{id}`), and no use once its maker leaves the
  workspace. Its secret travels once in the address, then as a cookie, or in
  `Crombolo-Workspace-Link` on a Delivery API call. A link is kept by the SHA-256 of its
  secret (`workspace_link`, migration 087). A stranger on a workspace's host is answered
  404. On a closed site (446) whoever is let into the workspace this way reads its Delivery
  API too, with no other sign-in (story 562).
- **The link is only ever on the workspace's own host** (story 410): `path` must start
  with exactly one `/` and hold no backslash or control character, or the answer is a
  400 ("Give a path on the workspace's site, such as /about."); and the address made
  from it must have the workspace's origin, or none is answered. A shared link's address
  is held to the same check. So no path a caller passes on can send the sign-in it
  carries to another host.
- **The addresses are on the site's own address** (story 415): the one the request to
  make them came to, `X-Forwarded-Host` and `-Proto` followed, or with no request
  `CROMBOLO_APPLICATION_URL`, with the workspace's label where workspaces have hosts of
  their own. Never the SEO public address, which may be an app that serves no workspace,
  and never `localhost` stood in for a request. `crombolo workspace address` in a site's
  folder makes the request itself, at `CROMBOLO_APPLICATION_URL`, or with none set at the
  port `crombolo start` took on this machine, else the configured one. With nothing
  serving the site there, it gives the address it will have and warns that the site is
  not running.
- **Every answer** is `private, no-store`, `X-Robots-Tag: noindex, nofollow`, with no ETag;
  `robots.txt` disallows everything and there is no sitemap. A workspace's publish fires
  no webhook and changes nothing in Main's search (story 375).
- **The preview link** (`368`) takes a workspace: `{ document, workspace }` answers a link
  to the workspace's draft of the page, on the site's own address
  ([Previews in a workspace](#previews-in-a-workspace-story-721)). It no longer opens the page
  on the workspace's site (story 721): `open` and the workspace's links do that.
- **The site's own code runs as on the site:** a form's entry is a real one. The page writes of a
  route or a server action are the workspace's and the rest is Main's
  ([Posts to its actions](#components-stylesheets-and-scripts-story-377)), and what either wraps in
  `interceptable` is intercepted.
- **An extension's public routes** (story 459) read the workspace's content there: what
  they read through `api` is the workspace's. A visitor's write to one answers 409, "This
  is a workspace's preview", so a preview never writes the extension's tables.

## Previews in a workspace (story 721)

A preview asked for in a workspace shows the workspace's draft, as one asked for in Main shows
Main's. The workspace's site (above) keeps showing what would go live at the publish.

- **Drafts throughout.** Each page reached from the preview, by its key or its address, is the
  workspace's draft of it; a page the workspace has not changed is Main's draft, and a page made
  in it is there by its key. Addresses resolve against the workspace's published pages. It
  renders with the workspace's templates, views, stylesheets and scripts, in the workspace's
  process where it changed a view (story 378), with the site's services (717, 719), and stops
  with the other previews while the site is short of memory (699): "Previews are off for now".
- **Its forms post to its actions (story 724).** A form in the preview posts to the workspace's
  own action, told `preview: true`, and the page it returns to shows what it answered
  (`actionState()`), as Main's preview now does too ("Posts to its actions", above).
- **How the workspace is known.** The back office asks for a page's preview address
  (`GET …/document/{id}/preview-url`) with the tab's `Crombolo-Workspace` header, which 716's
  *Save and preview* into a new or chosen workspace sends too. Asked in a workspace, the answer
  sets `crombolo_preview_workspace` beside `UMB_PREVIEW`: httpOnly, `SameSite=Lax`, for the
  browser's session and at most 12 hours, signed with a key derived from the preview key for
  this alone (`preview-workspace.ts`), naming the person and the workspace. Asked in Main, the
  answer clears it, and leaving preview (`DELETE …/preview`) clears both. The site honours it
  only with `UMB_PREVIEW` and that same person signed in, their security stamp unchanged.
  It is one per browser, as Umbraco's preview is: the preview last asked for decides.
- **Who may preview:** whoever may open the workspace in the back office: its members and its
  approvers (story 666), and an administrator (401), who asks by naming it in a preview link.
  The preview address is refused with 404, "There is no such workspace.", to anyone else, and
  each request checks again: someone taken out of the workspace, and anyone once it is published or
  discarded, is answered as a page that is gone (404), never with Main's draft. The back office's
  preview then goes to Main and says so ([below](#a-tab-whose-workspace-has-gone-story-841)).
- **The preview link** (story 368) made with `{ document, workspace }` names the workspace in
  its token and its cookie: the page's draft as the workspace has it, at the page's address in
  the workspace (or `/<key>`), and every other page as the workspace's site has it. It is asked
  for by the same people, `404` "There is no such workspace" otherwise, and audited as *A
  preview link, in the workspace "<name>"*. Its holder sees "Preview of <name>" on every page, with
  *Exit preview*, which goes to the page on the live site (story 757,
  [rendering](rendering.md#preview)).
- **Code:** `findPreviewPlace` and `inWorkspaceOf` in `server.ts` run the request in the
  workspace's scope with `drafts` set (`workspace-site-scope.ts`), and `renderPreview` and
  `draftModel` read the draft through `loadDraftNode` with the workspace. Without `drafts`, a
  workspace's scope renders no draft at all.
- **No command:** a preview is looked at in a browser, and the preview link has none.

## A tab whose workspace has gone (story 841)

A tab keeps its workspace. Once that is published, deleted or no longer shared with the person, the
tab goes to Main and says so, *Spring sale was published. You are now in Main.*

- **When.** As the back office loads, before its first call, it asks `GET /standing?of={key}`:
  `open`, `published`, or `gone` for anything else. `published` is only for those in the workspace;
  someone it was taken from reads `gone`, as for a key that never was, so the message for both is
  *Spring sale was deleted, or is no longer open to you.*, in the name the tab already had. While
  it is open, a call sent in the workspace and refused with 404 or 409 asks the same, before the
  refusal is shown.
- **Where.** The same address in Main. An item Main does not have opens its section: Content, for
  a page.
- **How.** By loading the page again, never in place. The tab names its workspace until the page
  goes, so whatever is still on its way, or sent next by something begun there, is refused and not
  made in Main.
- **Something unsaved,** or a dialog open: nothing moves. The message says *Nothing more can be
  saved in it.* and has *Go to Main*, which asks first, as leaving the page does. The screens with
  code beside them can't say what is unsaved, so anything typed there counts.
- **The message stays** until it is closed, over a reload, or until a workspace is chosen
  (`crombolo.workspace-gone` in the tab's `sessionStorage`). It ends *Open a new workspace to make changes.*
- **The preview** shows the workspace its cookie names, whatever its tab holds. Each time a page
  opens in it, it asks `GET /standing?preview=true`. Once that workspace has gone it asks for the
  page's preview in Main, which clears the cookie, and shows the same page there.
- **A tab that publishes or deletes its own workspace** goes to Main as before, with no message.
- **Each tab** finds out for itself.
- **Code:** `workspace-gone.js` and `workspace-gone-model.js` in the plugin; `standing` in
  `packages/server/src/workspaces.ts`.
- **No command:** `crombolo` names its workspace each time, and says that it was published.

## Putting one change back (story 677)

*Undo change* puts one item the workspace changed, a page or a file, back as Main has it,
without editing it back or discarding the workspace. A page or file the workspace made goes
from it.

- **Offered** in the Changes panel, on the Workspaces page's list of changes, in the Actions
  of a changed item's own screen and in the tree menu of an item marked as changed (an
  entity action, `Crombolo.EntityAction.UndoChange`, shown by the condition
  `Crombolo.Condition.ChangedInWorkspace`; the type, data-type and form trees add it
  to their own menus). It asks first, with the back office's own confirmation: "Undo the
  changes to <item>?", *Undo change* or *Cancel*. The command line does not ask.
- **A page** loses the workspace's versions, values, languages and pending move,
  reorder or delete (`dropPage`, `dropPending`); one made there is deleted
  there with what is below it, as a delete in the workspace does. A page's conflict is
  settled with it.
- **It goes where Main has it now** (story `1054`), in what the workspace has that in: out of the recycle bin where the workspace has moved what it is in
  out of there. Undoing a deletion brings back what the workspace had made in the item too. Where Main has binned the item meanwhile, what was made in it is
  at the top level, its place lost, as it would be had it never been deleted.
  Undoing a move out of Main's bin puts the item back in it, with what the workspace had moved into it (story `1084`), as when Main binned it. Moving that elsewhere takes it out.
- **One put in another order goes back to its place in Main, and the rest keep the workspace's order around it** (story `1159`, `takeOut`): as many of Main's items come before it as do in Main. Main has Home, About, News, Contact, and a workspace drags Home to the end, then News to the front. Undoing Home gives
  Home, News, About, Contact. Where Main's items are then in Main's order, no order waits any more, so undoing the one item dragged leaves nothing listed for the others. It is the same for one waiting change dropped, a move to another workspace, a copy over the item and a release that gives it another's change. One the workspace neither put in order, moved nor deleted is left as it is.
- **So does one moved or deleted there** (story `1163`), where the others were put in order meanwhile: undone, dropped as a waiting change, moved back to where Main has it, no longer brought by a source staged again, or undone at the other end of a linked workspace. Main has A, B, C and D, a workspace moves A away and puts the others in the order C, B, D: undoing the move gives A, C, B, D.
  In a linked workspace, what was made there in an item whose deletion is undone goes to the top level where Main has binned the item, as for *Undo change*.
- **A file** is brought to Main's text now (`WorkspaceSchema.putBack`): one the workspace
  copies (types, templates, stylesheets, scripts) takes Main's text, or goes where Main has
  none; the dictionary, the settings and a site file carried to the publish lose the
  workspace's own copy, so Main's is read again. Its rows are built again, and the conflicts
  are worked out again, so its conflict and its mark in the trees go.
- **Refused, naming why:** by anyone not in the workspace (404, as for any workspace they are
  not in) or without the right to change that item there (403: for a page, *Update* where it
  is; for a file, its area, as `fileRefusals` asks); while it holds a staged change not opened
  to work in, or was published (409); a code file while the site's code is locked (409); and a
  type made there that pages still use, as a discard is refused (story 434): "Article is
  used by News and Events, so its changes can't be undone.", the type named as the workspace
  has it (`DefinitionsRefused.inUse`, from the sync's `inUse`). What the person may not open is counted
  and not named (story 905), here, where a discard is refused and where a type can only be copied.
- **Recorded** in the audit log under the workspace, `Undo`, "Undid the changes to <item>",
  with who did it.
- **Not yet:** the rejected rows of a sent-back workspace (story 667) offer it once that is
  built. While a workspace waits for approval (story 668) *Undo change* is disabled in the
  Changes panel, not on the workspace's page, in an item's Actions or in its tree menu (story
  1218), and refused by the site. *Copy to workspace…* stays: a copy takes nothing from it.
- **From the command line:** `crombolo workspace undo <workspace> <page or path>`, with
  `-o json`; a page by its key or a path starting `/`, anything else a file's path.

## Copying a change to another workspace (story 678)

*Copy to workspace…* copies one item a workspace changed, a page, media or Library item, or
a file, into another open workspace of the site, or moves it there, so work begun in the wrong
workspace, or needed in two, is not made again by hand.

- **Offered** beside *Undo change*, above it: in the Changes panel, in the Actions of a changed
  item's own screen and in its tree menu (`Crombolo.EntityAction.CopyChange`, on the same
  condition; the type, data-type and form trees add it to their own menus with
  *Undo change*). A dialog, "Copy <item> to a workspace", lists the open workspaces the person
  is in, but this one and those staged, with *Copy* or *Move*. The back office's own
  confirmation asks only where something comes along or a change there is replaced; then
  "<item> is in <workspace>." with *Back to changes*. The command line does not ask.
- **Applied as the person's own edits,** not as a staged change, so the other workspace stays
  open to edit and is not marked staged. Rather than taking the item out as a change (change
  transfer, stories 403 and 434) and staging it, it is read and written directly
  (`workspace-copy.ts`): a staged change carries a base to merge three ways and marks the
  workspace, neither wanted here, and the two workspaces share the site's own rows.
  - **A page** is written as the first workspace has it: a page that workspace made is made
    in the second under the same key, so it publishes once whichever publishes first (story 436);
    one of Main's takes the names and values the first workspace changed, over Main's as it is now, so what Main
    changed since is not put back. A field both changed stays a conflict there: its `kept_bases` hold what the
    first compared it with (story `926`). It is published there only
    where the first workspace published it as it stands; one edited since arrives as a draft;
    one it unpublished is unpublished. Who may see it comes too, and a pending move, removal
    or delete is recorded again there. A new order alone is not copied.
    One with pages below it, made there or moved there, is not moved but only copied, and the refusal names them (story `1141`).
    One that would only come along stays where others are moved into it.
  - **Where it was moved to** arrives too (story `970`), the top level included. A page only the first workspace holds comes along to be moved beneath. Where the second can't put it there, as that is
    deleted or in the recycle bin there, the copy is refused with both names. The pages are written together or not at all, and a move out of the first comes after, so neither workspace changes.
  - **A file** takes the first workspace's text, keeping the second's base, so its publish still
    goes three ways against Main. A definition's rows are built again there; where they would
    not build, nothing is written.
- **What it needs comes along, named in the ask:** a type (or block type) only the first
  workspace made, its definition with its template and the definitions it imports that only
  that workspace made; a type it changed that the page's values need, where the second has not
  changed it too (if it has, the copy is refused, naming the type); a media or Library item its
  values name that only the first made; and a page above it that only the first made.
  - A page, media item or Library item that comes along is named only to somebody who may open it in the first workspace (story `995`). The ask, the
    answer and the audit log count the rest: "1 item you may not open comes too." The answer's `comesUnnamed` is how many. A refusal for one of them doesn't name it either.
- **The second workspace's own change to the item** is said in the ask ("<workspace> already
  changed <item>. Its change will be replaced.") and replaced: a page of Main's loses its
  versions and pending changes there first.
- **A move** undoes the item in the first workspace once it is in the second (story 677's
  undo), then what came along, where nothing left there uses it: a type its pages there use,
  a definition another file there imports, a media item another page there names and a page
  with pages below it stay, listed as `kept`. A page made there with pages below it, or a type
  made there that its pages use, is only copied (409, saying so).
  What is saved in the first workspace while it is moved stays there (story `1042`): each item is compared with how it stood
  before the copy, under the lock its undo takes, and one changed since is not undone. It is listed as `kept` and as
  `changedSince`, and the dialog and the command say so. The other workspace has it as it was before that edit.
- **Refused, naming why:** into or from Main (400, "A change is copied between workspaces,
  never to or from Main."); by someone not in both (as for any workspace they are not in,
  404 or 403); without the right to change the item or what comes along (403), or a field, language or
  state of it that the copy changes there, asked as saving it there would (story `991`,
  [`permissions.md`](permissions.md), "Going back to a version, and copying a change"); into a workspace published or holding a staged change, or out of a published one, and a
  move out of a staged one (409); and a code file while the site's code is locked (409).
- **Recorded** in the audit log under each workspace, `Copy` or `Move`, naming the other:
  "Copied "<item>" to "<workspace>"" and "Copied "<item>" from "<workspace>"", with what came.
- **From the command line:** `crombolo workspace copy <from> <to> <page or path>`, with
  `--move`, `--yes` and `-o json`. Without `--yes` it refuses (`confirmation_required`), listing
  what would come along or be replaced. For MCP clients it is destructive, as is
  `workspace undo`.

## Bringing Main's changes into one item (story 679)

*Update from Main* on one item brings Main's changes into the workspace's copy of just that
item, so work continues on the latest and the publish does not meet every difference at once.
Only an item the workspace itself changed is in scope: one it did not change already reads
Main's.

- **"Changed in Main"** marks an item the workspace changed (not made) while Main has changed it
  since the workspace's copy began: a page whose latest event in Main is newer than the one its
  copy began from (`workspace_document.base_event_id`, `WorkspaceRepository.pagesBehindMain`);
  a file whose text in Main now is not the base its copy began from (`behindMain` in
  `workspace-schema.ts`, the test *Update from Main* already makes), an action module among
  them (story 722). A file carried to the publish
  (`site/`) follows no copy of Main's and is never marked. `GET /{key}/changes` and
  `GET /{key}/files` answer `changedInMain: true` on such an item, and `GET /{key}/marks`
  answers `main`, each marked item by the names a tree or screen knows it by, `readOnly`, and
  `sent` while it waits for approval (story 668).
- **Shown** in the Changes list and on the item's own screen: a line at the top, "Changed in
  Main", with *See changes* (story 668), opening the Changes panel with that item chosen, and
  *Update from Main* at its right end (`workspace-update-line.js`, in `crombolo-screen-banner`,
  the place the fork gives the top of an item's screen, under the item's header and tabs); the
  action is in the item's Actions and its tree menu too
  (`Crombolo.EntityAction.UpdateFromMain`, on `Crombolo.Condition.ChangedInMain`). The trees do
  not show it. While the workspace is read only (staged, or sent for approval) the line still
  shows with *See changes*, its button disabled, and the action is left out of the menus, which
  cannot show one disabled.
- **What only Main changed comes in without asking.** A page field by field (`threeWay`): what
  Main changed and the workspace did not is taken as the page begins again from Main's latest
  (`rebaseWorkspacePage`, as answering a conflict does). A file is merged three ways as *Update
  from Main* merges it (`mergeOf` in `'update'` direction: the dictionary by item, a type as a
  type, anything else by line); its base moves to Main's text and its rows are built again. The
  file is read once nothing else can write it (story `999`), as is one put back or copied.
  Nothing else in the workspace moves.
- **What both changed apart is asked, in a view, not a dialog.** It takes the item's screen's
  place (or, in the Changes panel, the chosen change's): "Update <item> from Main", *‹ Back*, a
  *Side by side* / *Combined* toggle, and a card per field or block of lines, *Mine* and
  *Main's* with the words that differ highlighted, each kept with *Keep mine* or *Keep Main's*.
  A file's block is headed by its lines in the workspace's copy ("Lines 3 to 4", "Line 9") and
  has a third choice, *Edit*: the block as text to change by hand, starting from mine. Then
  *Update* or *Cancel*. Every clash is answered at once or nothing changes, so *Cancel* leaves
  the item as it was. A file the line publish would take but *Update from Main* would not (a type
  both changed, an unreadable definition), or one a side removed, is asked as one block. The
  mark goes once the item is up to date.
- **Side by side or Combined** is remembered between visits, in `localStorage`
  (`crombolo.changes.view`), for the Changes panel and the update view alike.
- **Refused, naming why:** by anyone not in the workspace (404); without the right to change
  the item there (403, as for an undo); in a workspace published or holding a staged change not
  opened to work in (409); a code file while the site's code is locked (409); an item it has not
  changed (404) or that is up to date ("<item> is up to date with Main.", 409); and, with a
  clash left unanswered, 409 "Main and this workspace both changed <item>. Choose which to keep
  for each.", each clash in `refusals`.
- **Recorded** in the audit log under the workspace, `Update`, "Updated "<item>" from Main".
- **From the command line:** `crombolo workspace update <workspace> <page or path>`, with
  `-o json`. It cannot ask, so where both changed something it refuses (`conflict`), naming each
  clash, unless `--keep mine` or `--keep main` answers them all. `workspace status` lists each
  item Main changed (`changedInMain`). For MCP clients it is destructive: it replaces the
  workspace's copy of the item, and with `--keep main` its own edits.

## The Changes panel (stories 677, 678, 679)

Opened from the workspace switch's *Changes*, headed "<workspace> · Changes"
(`workspace-changes.js`); once the workspace was sent, filtered by its marks (story 667, below). The workspace's changes are listed on the left: each name, where it
is, *Changed*, *Made here* or *Removed*, and *Changed in Main* where that applies. The one
chosen is on the right: its actions at the top (*Update from Main* where Main changed it,
*Copy to workspace…*, *Undo change*), then what it changed, a card per field or block of lines,
Main's and mine side by side or combined (`GET /{key}/changes/diff?page=|path=`, which answers
`{ item, code, changedInMain, cards, clashes }`). It replaced the row-per-change panel of 677
and 678. An item the person may not open there is listed by name, with the names of what it is in and what was
done to it, and its comparison is refused (story 893).

## Temporary records (story 734)

What an action wrapped in `interceptable` writes on a workspace's site is kept in the scratch
store, not the workspace ([actions](actions.md#a-whole-action-and-its-scratch-store)).
A workspace's page lists the records the signed-in person's own visits made there, so a tester
sees what their testing left and starts again.

- **Two tabs** under the workspace's details, which stay at the top: *Changes*, the list it
  had, with *Undo change*, and *Temporary records*. Each shows its count. The address holds
  the tab (`?workspace=<key>&tab=records`; *Changes* has none), so Back, a reload and a link
  return to it (`chosenTab` and `showTab` in `workspaces-state.js`).
- **The list** is each record by its name, then its kind and what tells it apart: "Ada
  Lovelace — Member, ada@example.test", "Spring offer — Page, new", "Cottage — Page,
  changed", "Trade sign-up — Entry", "3 items, £115.20 — Order" (`workspace-records-model.js`).
  Entries ([forms](forms.md#storing-an-entry-from-an-action-story-743)), members, pages and, on a
  site with a shop, the orders its checkouts made
  ([commerce](commerce.md#checking-out-off-the-live-site), story 738) are Crombolo's kinds; a record the
  site's own code kept with `scratch.put` (story 733) is listed by its key under the kind the
  code gave it. A session, a reset link, an e-mail and an upload go with the visit and are not
  listed.
- **A toggle for each kind** the list holds, with its count, shows or hides its records; all
  are on as the page opens. They are the back office's filter pills, the Changes panel's
  (`filter-pills.js`, shared by both).
- **Clear,** at the right of the toggles, asks with the back office's own confirmation ("Clear
  temporary records?"), then destroys every record the person's visits made in the workspace,
  whatever the toggles show. A session started as one of them ends with it, as do the visits'
  links, e-mails and uploads (`onScratchCleared` in `workspaces.ts`, `dropUnlistedScratch`).
- **Whose they are.** The visit's cookie is set on the workspace's site, often its own host,
  which the back office never sees; so each record says whose it is instead: the back-office
  person whose post kept it, by their user key (`person`, migration 156). A post on the
  workspace's site or its preview knows who is posting from the way in its cookie holds
  (`posterOf` in `server.ts`, story 724), and `scratch.within` keeps it with the visit. Every
  visit of theirs, in any browser, is listed together. A link's holder is nobody: their records
  are on no page, and go as every visit's do. Nobody else's are listed, an administrator's view
  included, and Clear touches only the person's own.
- **Over HTTP:** `GET /{key}/records` (`?kind=`, an entry, a member, a page, an order where there is a shop, or a kind it lists) and `DELETE /{key}/records`, for
  anyone who may read the workspace, a workspace waiting for approval or a locked site
  included, as they change nothing it holds.
- **From the command line:** `crombolo workspace records <workspace>`, `--kind <kind>`,
  `--clear`, with `-o json`, for whoever the command acts as.

## Over HTTP

The routes are crombolo's own, at `<backoffice>/crombolo/api/workspaces`
(`packages/server/src/workspaces.ts`), for people with the Content section:

| | |
| --- | --- |
| `GET /` | Main first (story 447), then yours: those you own or are a member of, yourself or through a group; `?all=true` every one, for an administrator. After them, marked `changeOnly`, each change with no workspace the person may act on (story 1148). Each has its `change`: `id`, as `changes/{id}` takes it, `key` and `state` ([changes](changes.md#from-begun-to-reverted-story-1147)) |
| `POST /` `{ name }` | opens one |
| `GET /{key}` · `PATCH /{key}` `{ name }` · `DELETE /{key}` | reads, renames (its owner; Main's name and one another open workspace has, whatever its case, refused with 400, story 729), discards (its owner, or an administrator) |
| `POST /{key}/members` `{ userKey }` · `DELETE /{key}/members/{userKey}` | shares it with a person, and stops (its owner) |
| `POST /{key}/groups` `{ groupKey }` · `DELETE /{key}/groups/{groupKey}` | shares it with a user group, and stops (its owner, story 451); an unknown group is 404 |
| `GET /{key}/members` | its owner and people, `items: [{ key, name, email, owner }]`, and its groups, `groups: [{ key, name }]` |
| `GET /share-options` | who it may be shared with: `{ users: [{ key, name, email }], groups: [{ key, name }] }`, every enabled back-office user and every user group, by name (story 451) |
| `GET /{key}/changes` | each page it changed or made, and each pending move, reorder or delete, with `where`: the names of the pages above it, from the top, a media or Library item's beginning with its section (story 677) |
| `POST /{key}/changes/copy` `{ to, page \| path, move, check, confirm }` | copies one page or file the workspace changed into the workspace `to`, or moves it; `check` only answers `{ item, to, move, comes, replaces }`; without `confirm`, one that brings or replaces anything is refused (409), saying what. Answers `{ copied, to, move, comes, replaced, kept, changedSince }` (story 678, below) |
| `GET /{key}/changes/diff?page=\|path=` | what one change differs from Main's by, a card per field or block of lines (`cards`), and where Main changed it since, what both changed apart (`clashes`), each `{ id, field, theirs, mine }`; `changedInMain` and `code` (story 679, above) |
| `POST /{key}/changes/update` `{ page \| path, answers?, keep?, against? }` | brings Main's changes into one page or file the workspace changed: `answers` by clash id, `mine` or `theirs` (or `{ text }` for a file's block), or `keep: "mine" \| "main"` for all; `against` as for `conflicts`, refused with the clashes as they are now; a clash left unanswered is refused (409), naming each. Answers `{ updated: { page \| path, name } }` (story 679, above) |
| `GET /{key}/records` `?kind=` · `DELETE /{key}/records` | the temporary records the person's own visits made on its site: `{ total, kinds: [{ kind, count }], items: [{ kind, key, name, detail, state, madeAt }] }`, `kind` one kind (400 for one it does not know); the delete destroys them, answering `{ cleared }` (story 734, above) |
| `DELETE /{key}/changes` `{ page \| path }` | puts one page (by key or path) or file (by its path as `files` shows it) back as Main has it; one made in the workspace goes. Answers `{ undone: { page \| path, name } }` (story 677, below). `DELETE /{key}/changes/{page}` does the same for a page and answers 204 |
| `GET /{key}/publish` | what a publish would do: each page and the fields it takes, whether it goes live (`publish`), comes down (`unpublish`), or stays down (`stays`, with `arrives` for one new here), what waits, conflicts, those with its copy on another site under `linked` (story 730), findings, and what the caller may not do; in a staged workspace each conflict, a page's or a file's, names the change here that last changed it as `lastChange` (story 458). `files.items` is each change to the types and files, with `accept` and how many items it affects (story 832) |
| `GET /{key}/losing` `?item=&skip=&take=` | the pages one thing to accept takes something from (story [`842`](workflows.md#what-a-workspace-takes-away-story-842)) |
| `POST /{key}/publish` `{ accept?, rehearse? }` | publishes it (see below); `rehearse` runs it all and undoes it |
| `POST /publish` `{ workspaces, accept? }` | publishes several as one |
| `GET /{key}/link` `?agreed=true` | its copy on another site (story 730, above): `{ workspace, link }`, `link` `{ site: { name, address, environment }, workspace, name, revision, toSend, toBring, conflicts, agreedAt }` or null; `ended: { how, … }` once this end is published or discarded and the other has not been told; with `agreed=true`, what the two agreed, to a member who may open all it holds (story 902) |
| `PUT /{key}/link` `{ workspace, name, site, revision, agreed, toBring }` · `DELETE /{key}/link` | keeps what the other end answered, 409 for a workspace linked to another; and ends the link |
| `GET /linked/ended` | `{ items: [{ key, name }] }`: the workspaces the person was in whose link ended here untold |
| `POST /{key}/conflicts` `{ page, answers, against?, linked? }` | answers a page's conflicts in the workspace, `mine` or `theirs` per field; `against` carries, per field, the `against` each was listed with, and is refused (409) where either side has changed since (story 971); with `linked: true` those with its copy on another site (story 730); 403 to someone who may not change what is settled (story 902); in one staged from another site and not opened to work in, for whoever may apply it (403), and refused (409) while it is sent, scheduled or in a release (story 1149) |
| `POST /{key}/editable` | *Edit in workspace*: makes a change with no workspace, or one staged, a workspace to work in, for good, for someone who may act on it, who is then in it. It answers the workspace, with the name it was given. 409 where it is scheduled, sent, in a release or a workspace already. Nothing more is staged into it (stories 457, 1148) |
| `POST /{key}/send-back` | rejects a staged workspace not opened to work in and answers this site's changes behind its conflicts as one change bundle (`application/gzip`, `Crombolo-Sha256`), naming them in `includes`, for its owner or an administrator, holding *Apply changes* (story 650); 409 when there is nothing to send back, the workspace kept (story 458, [changes](changes.md#a-conflict-sent-back-story-458)) |
| `DELETE /{key}/pending/{id}` | drops a pending move, reorder or delete, or a `gone` marker, so it does not go; asks the right to change the page, as undoing it on the page does (403), and is refused in a staged workspace not opened to work in (409) (story 971) |
| `GET /{key}/beneath/{page}` | `{ pages }`: how many pages go with one made in the workspace when it is deleted, null for any other page (story 606) |
| `GET /{key}/live/{page}` | how a page or Library item stands there (story 793): `{ made, live, was, cultures: [{ culture, live, was, made }], workspace, may: { unpublish, bringBack } }`, `was` whether Main has it live |
| `GET /{key}/now-live` · `POST /{key}/now-live` | `{ pages: [{ key, name }] }`: in one open at the upgrade, the pages that go live with it now, until the POST says they were seen (story 793) |
| `GET /mine` | whether the site requires a workspace, and the caller's own |
| `GET /standing?of=\|preview=true` | whether a tab may go on in a workspace, or the browser's preview in the one it shows: `{ state }`, `open`, `published` or `gone` (story 841, above) |
| `GET /{key}/files` | each definition file it changed, with its class, its `name` and the tree it is in (`where`), and what conflicts with Main |
| `POST /{key}/update` | brings Main's later changes to the definitions in (story 376) |
| `POST /{key}/files/resolve` `{ path, side \| text, against?, linked? }` | answers a file's conflict; `against` as for `conflicts` (story 999); with `linked: true` one with its copy on another site |
| `PUT /{key}/site-files` `{ path, text }`, or `?path=` with the file as the body · `DELETE /{key}/site-files?path=` | carries a file the site reads only as it starts to the publish (an administrator, or *Install code on this site*); 409 where the host delivers the site's code |
| `GET /{key}/render?path=/` | one page as the workspace's site renders it |
| `POST /{key}/open` `{ path }` | a member's link to the workspace's site, used once (story 379); `path` is on that site, or 400 (story 410) |
| `GET /{key}/links` · `POST /{key}/links` `{ days }` · `DELETE /{key}/links/{id}` | links for someone else to look |

Each workspace answers its key, name, owner, members (`memberKeys`) and groups
(`groupKeys`), its privacy, its state, `mine`
(the caller owns it), `mayPublish` (whether the caller may publish it, story `650`),
`release` where it is in one and `mayRelease` (whether the caller may put it in one there is or could make, or take it out,
story `790`). The
remote protocol's workspace routes answer the same.

One linked to another site's answers `linked: { site, name }` (story 730). Each also answers `conflicted` and `conflicts` (story `407`): whether it is in conflict
with Main and over how many items, so a board of workspaces needs no publish preview
per workspace and need not have caught the event. It is what was last found, the rows
the conflict event keeps (`workspace_conflict_raised`, below), read in one query for
the whole list; a fresh answer is still the publish preview. `crombolo workspaces` and
`workspace list` show the count beside a workspace that has one.

**A change may be as large as an upload (story `422`).** A change carries the media it
added, so wherever workspaces are on, remote access or not, the site listens with
`CROMBOLO_REMOTE_MAX_UPLOAD_GB` (8 GB unless set) and takes a change up to that size at
the Management API's `PUT changes` and `PUT changes/from-site`, streamed to a file. Every
other route is still held to `CROMBOLO_MAX_REQUEST_BODY_MB` (32 MB) from its headers,
and a caller without Apply changes is refused before any of the body is read. With
workspaces and remote access both off, the site listens with 32 MB.

**A workspace's errors are the whole site's (story `408`).** `GET /{key}/errors?since=`
answers what went wrong rendering the workspace's pages, oldest first, as
`{ at, node, page, says }`: each page that failed in a `check` or a `pages`, and each
that failed when asked for through `render`. A page with nothing to render, of a type
with no template, is not a failure and is noted nowhere; a check lists it in `notChecked`
as `{ kind: "page", why: "no-template" }` (story 418, [`changes.md`](changes.md)). They are rows (`workspace_error`, migration
096), written by the node that rendered and read by whichever node answers, so a site
with several nodes gives one list and a restart loses none. The newest 200 are kept for
a workspace, and none once it is published or discarded. A note that cannot be written is
logged and changes nothing the page answers. A page that fails while someone browses
the workspace's site is not noted.

Someone else's workspace answers 404, as one that is not there. An administrator may
list and discard any, to clear one left behind, and reads one they are not in only when
they ask to (story `401`): with `includePrivate=true` (the command line's
`--include-private`) they read the workspace, a person's own included, and its
`changes`, `publish` preview, `conflicts`, `diff`, `errors`, `pages`, `files`, `members`,
`render` and `POST check`, and open its site, honoured while they remain an
administrator. Writes stay with its owner and members, but for publishing it, which an
administrator may do to any (story `650`), and `member` stays false.

### Main (story 447)

Called Shared, with the key `shared`, until story 642 renamed it; neither old name is taken now.

Main answers the same routes under the key `main`, which no workspace can have
(keys are UUIDs, and `WorkspaceRepository` refuses the key and never finds it), so a
tool that looks at, checks and links to places to work has one path for all of them.
Everyone who may use workspaces (the Content section) may read it.

| | |
| --- | --- |
| `GET /main` | `{ key: "main", name: "Main", main: true, mine: false }`, no owner or members, no dates |
| `GET /shared/render?path=` | one page as the site serves it, rendered as a check renders it |
| `GET /shared/pages?since=&all=&failing=` · `POST /shared/check { since?, all? }` | Main's own check (story 406, `shared-check.ts`): with no `since`, every published page, up to 500 |
| `GET /main/errors?since=` | each page of Main that failed in `render`, `pages` or `check`, kept in `workspace_error` under the key `main` |
| `GET /shared/diff` · `GET /shared/changes` | nothing: Main is its own base |
| `POST /shared/open { path }` | a single-use way in for the caller, at the site's own address |
| `GET /shared/links` · `POST /shared/links { days, writes? }` · `DELETE /shared/links/{id}` | links for someone else to look; the caller's own, or every one for an administrator |

- **Refused, with a sentence saying why (400):** renaming, discarding or deleting it,
  `members`, `publish` (and `POST /publish` naming it), `update` (and `changes/update`), `conflicts`, `pending`,
  `site-files`, `files`, `marks` and `change`.
- **Listed first** by `GET /`, with `main: true`, so a host listing only people's own
  work leaves it out by that. The back office does.
- **The header:** `Crombolo-Workspace: shared` on the Management API is the same as no
  header (`workspaceHeaderOf`).
- **The way in** (`packages/server/src/shared-access.ts`): `open` answers the site's own
  address with `?crombolo-shared=<token>`, a hand-off signed for the person and used once
  within five minutes; a link answers it with `?crombolo-shared-link=<secret>`. Either is
  swapped, on a `GET` or `HEAD` at any site path, for a host-only `crombolo-shared`
  cookie (eight hours, or less to a link's lapse) and a 303 to the address without it.
  Where workspaces have no host of their own, the swap also clears a workspace's
  cookie, which would otherwise answer in Main's place.
- **Past a closed site's gate** (story 446): a request not signed in, with that cookie,
  reaches the site's pages, media, routes and the Delivery API as a signed-in user would.
  The back office and the Management API never read the cookie, so it reaches neither;
  the site's code is never shown it, as with the back office's own cookies. On an open
  site it changes nothing.
- **What it lets its holder do:** look, `GET` and `HEAD`, unless it came from an
  administrator: `open` by an administrator, or a link one made with `writes: true`
  (refused, 403, to anyone else). Anything else is a 401 with problem details saying a
  link only lets them look. A write it lets through from another origin is refused, as a
  session's is. Its rights are read again on every request.
- **A link stops** when it is withdrawn or lapses, when `links.maxDays` is 0, and when its
  maker loses the Content section, is disabled or locked out, or is deleted; an
  administrator's `writes` stop when they stop being one. `open`'s cookie stops with the
  opener's the same way, and when their security stamp changes. Links are kept by the
  SHA-256 of their secret in `shared_link` (migration 106), with `writes`, rather than in
  `workspace_link`, whose `workspace_id` SQLite would have had to rebuild to make
  nullable.
- **Audited** as `Link`, `LinkUsed` (when a link is swapped for its cookie) and `Unlink`,
  on the entity `Workspace` `main`.

**The Management API takes the workspace as a header:** `Crombolo-Workspace: <key>`.
The router asks once the request is authorised:

- on a page read or write (`WORKSPACE_OPERATIONS` in
  `packages/api-management/src/document-writes.ts`) the handler runs with the workspace
  held for the request;
- on what a workspace cannot hold yet (`WORKSPACE_REFUSALS`) it answers 409 with the
  reason;
- on anything else, which is the site's, the header changes nothing.

The workspace reaches the data layer explicitly. Only the server's document port and
operations read the one held for the request (`inWorkspaces`), and they hand it to
`DocumentRepository.inWorkspace` and `createWorkspaceOperations`; nothing in
`@crombolo/data` or `@crombolo/content` reads request-wide state.

**A workspace's change is audited, naming the workspace, and announced nowhere else:**
no webhook, outbox event, notification, live back-office event, redirect, cache
instruction or approval gate. Its work reaches anyone else only by its publish (`380`),
which a covering workflow's approval comes before ([Sent for approval](#sent-for-approval-story-664)).
Sending it, and each step of its request, raise approval webhooks (story 676).

## Publishing

A publish (`packages/content/src/workspace-merge.ts` plans it, `workspace-merge-run.ts`
runs it) is all of a workspace or none of it, in one transaction under the content
tree's lock:

- **Per field, three ways.** Each value (by property, language and segment), each name,
  the template and who may see it (`@access`, story `460`) are compared as the page began
  (`base_event_id`; for the rule, `base_access`), as the workspace has it, and as Main
  has it now, by the rule a content import uses (`threeWay` in `@crombolo/core`). A field
  only one side changed comes from that side; one both changed differently is a conflict,
  and the publish is refused naming it ("who may see it").
- **A page in languages is named per language** (story `470`): each language's name is a
  field of its own (`@name:<iso>`), read as begun from the names `base_event_id` carries.
  Every Main version carries them, a publish's too, copying the version it publishes;
  before 0.88.0 a publish left them out, and migration 115 gave those versions theirs. The
  page's own name, which is only its default language's, is not compared as well, so a
  rename is one conflict, in its language.
- **A rule taken is written to Main** (story `460`) once every page is in, so a sign-in
  page made in the workspace can be named; one naming a sign-in or error page Main will
  not have refuses the publish, saying which. A page whose rule alone changed is not saved
  again. The publish view lists in `notes` each group a rule names that the site has not
  got: the rule goes in, and nobody is in the group until someone is.
- **A page beside one Main gained since takes a free name** (story `739`). Each page the publish
  makes, renames or moves is named beside those that will be there once all of it is done
  (`namesAtMerge`): one Main gained since the workspace opened, or since it made the page, keeps
  its name, and the workspace's takes "Team (1)" ([architecture](architecture.md#content-writes)).
  What the publish deletes or moves away stands in the way of none. The answer lists them (`named`,
  and in words `warnings`), a rehearsal's too, as do the audit and `workspace publish`, and the
  change it records carries the names saved. In the workspace itself the rule is kept as pages
  are made, renamed and moved there.
- **A conflict is answered in the workspace:** `POST /{key}/conflicts` takes `mine` or
  `theirs` per field, and the page begins again from Main's latest, keeping the
  workspace's value or taking Main's. A field in conflict and not answered is still asked, compared
  with what it was before ([data model](data-model.md#a-conflict-left-unanswered), story `907`). Every field
  Main changed that the workspace did not (its name, its template, a language's name and
  who may see it among them) is taken from Main as it begins again, as a publish would take
  it, so answering never undoes Main's other changes (story `463`).
- **An answer is to what was shown** (story `971`). Each conflict is listed with `against`, twelve letters
  and digits naming both its sides. An answer that carries it (the back office's always do) is refused, *This was
  changed again since you looked. Choose again.*, where Main's value or the workspace's is another by then. It is
  checked under the lock the answer is written in. One that carries none is taken as it stands.
  `workspace conflicts` ends each with `@` and its `against`, for `workspace resolve` to be given; `workspace update --keep`
  carries what it was told of itself. No command was added. A file's conflict, a block of its lines and one
  with the copy on another site are answered the same way (story `999`).
- **Replayed through Main's own writes,** as new events with new ids: a save sending
  every value, then publish each language that goes live and unpublish each that comes down
  ([below](#what-goes-live-story-793); story `628`: one it left alone stays as Main has it), then
  each pending move, reorder and delete. A page made in the workspace becomes Main's,
  parents first. Anything refused, a page's validation included, undoes all of it.
- **Open comments block nothing** (story 675): a publish resolves the threads still open and
  keeps them with their pages, read only ([`comments.md`](comments.md)). `open-comments`, a
  finding from story 583 to 675, is taken in `accept` and ignored until 1.0 (story `619`).
- **Findings are accepted by name or kind** (`accept`): publishing a page whose Main
  changes were not published, publishing a page, or one of its languages, Main took down
  since, a page Main
  deleted, and (story 382) each page the workspace deletes (`page-deleted`) and each
  change to its files that loses data, removes or renames, listed in the preview's
  `files.items` with its class and the pages a lossy one touches
  ([schema-as-code](schema-as-code.md)). Nothing is asked for a type nothing is made of, one with none in the
  bin or in blocks either: it, its fields and its template can be renamed or removed, and nothing warns of a
  component that still uses the old name (story `1166`). A form's entries count, so a field visitors have answered is asked about (story `1240`). A value the workspace gave a property Main has
  removed since is a finding too (`value-on-removed-property`): accepted, the value is
  kept on the retired property, and comes back if the property is restored. It is asked whatever the
  workspace did in between, for a property of a composition too, or one that went as the composition was taken off, and
  *Changes* and `crombolo workspace diff` show the value until then (story `909`). A property the workspace itself removed
  or added is not asked about. **A field Main moved** between a type and its composition, with a new key, is another field of that
  name, and Main's own values stay with the one removed: so do the workspace's, asked about the same (story `922`), also
  where the workspaces published with it move it. Moved with the key it has (story `928`), it is the same field: what the workspace gave it goes
  with it, and is asked about only where the page has the field no more. **A field the workspace adds of the name of one Main removed**, stored alike, is that
  field again, as it is in Main: what was typed before is in it at once. Stored otherwise, the earlier value is asked about, and
  kept as an earlier version where the new field has one. Where a copy's key is one Main has not, it stands for Main's field
  of that name, and shows what Main has in it (story `933`). A workspace
  that changed that property's own definition meets a conflict on the type's file
  instead. A page the workspace removes that Main came to use as a sign-in or no-access page
  since, and a rule of its own naming a page Main has since removed, are findings that cannot be
  accepted (`access-page-used`, `access-page-gone`; story `816`). A pending change Main moved past (a move of a page moved since, a delete
  of one changed since, a page left `orphaned`) cannot go as it is; move it again in
  the workspace or drop it.
- **What is in Main's recycle bin is asked about** (story `913`): a page, media item or Library item the workspace changed that Main has
  since moved to its bin, by itself or with what is above it, is a finding by name (`in-recycle-bin`). Accepted, the change is kept with
  the item in the bin, and is there if it is restored. Nothing is asked where the workspace deletes it too, or moved it out of the bin on 0.117.0 or before.
- **An item moved out of the bin in a workspace of 0.117.0 or before publishes from any depth** (story `935`; no workspace moves one out since story `1150`), with what is below it, whatever it was in staying
  in the bin. Its move holds that it stood in the bin (`workspace_pending.base_parent_id` is the bin itself). Main restoring it since is a conflict,
  *was moved in Main since*, by itself or with what is above it; Main deleting it for good is asked about by name (`gone`). An item the
  workspace moved before Main put it in the bin is still refused: *is in the recycle bin in Main*. Moved again in the workspace after that, if only to where it is already, it
  comes out of the bin as that is published, with all that is below it (story `1065`).
- **A deletion says how many items go with it** (story `913`), and so does a move to the recycle bin: all that is below at every level,
  less what the workspace moves out and with what it moves in or makes there (`goesWith` in `@crombolo/data`). What Main has
  added there since counts. `toAccept` has the numbers, `loses` (*12 pages go with it*) and `accept`, which accepts it as it is now
  (`page-deleted:<id>@p12.m0.u0.l0`) and is asked again once more goes. The back office sends that, an approval and a publish set for a time
  keep it, and an id or a kind alone accepts it whatever goes. `…/losing?item=page-deleted:<id>` lists the pages, those the reader
  may not open counted without a name. Of several workspaces published together, each is asked again with the ones before it in Main.
- **A deletion asks where the item was moved since** (story `1302`, `deleted-after-a-move.ts`): a page, media item or Library item that the workspace deletes, and another has moved in Main. *Offers was moved to Shop. Delete it anyway?* Accepted, it goes from where it is now.
  To keep it, undo its deletion in the workspace. The place is named for whoever may open it, and is *elsewhere* for anyone else. A request's approvers and a publish at a set time are told *elsewhere* too. What was accepted before the move, or for another place, is asked again (`….s<mark>`); `page-deleted` alone accepts it wherever it is.
  An item moved out of a Library folder whose deletion waits is asked about as well. The folder isn't: it goes from where it is, and the publish says what it is called now and where it was moved to: in `notes` before it, which the back office has under *To know*, and in `warnings` after it.
- **A deletion for good says when it takes changes in Main that were not published** (story `926`): the newer drafts of the item and of all
  below it (`draftsLost`). `loses` adds *and changes not published*, and `accept` names those drafts (`….s<mark>`), so one saved or
  published since is asked about again. The recycle bin keeps a draft, so a move there says nothing of it. Reverting the deletion in Main brings the
  item back live as it was, with its draft: the change keeps both (`asRemoved`). Undone in a workspace, it is live as it was and the draft
  is listed as not back. A change recorded before 0.116.0 kept the draft alone, so its revert brings the item back as a draft, not live, and says so.
  All that was below it comes back too ([What was below it](changes.md#what-was-below-it-story-931)).
- **A type still in use is refused by the names the reader may open** (story `920`), the rest counted: *"News", "Offers" and 2 you may
  not open* (`typeKeptTold`). Whoever publishes is the reader, at the check and at the publish. Words that are kept for more than one
  person, a sent-back request's or why a scheduled publish can't go ahead, give the number alone.
- **The back office leaves out how the command line accepts** (story `920`): *Accept "page-deleted" to go ahead* is
  in what the API answers, and `forScreen` takes it out of every refusal and kept reason a screen shows. What is asked about is ticked there:
  in *Scheduling*, of a workspace or a release. In `GET /{key}/publish`, `accepted` on one of
  `toAccept` says its approval or its time already covers it.
- **What Main's definitions no longer allow is named, and nothing publishes.** A page
  made under one Main moved to the recycle bin is a finding that cannot be accepted
  (`parent-in-bin`, `blocking`): move it in the workspace first. As each page is written,
  against Main's definitions as the publish's files leave them, a page made or moved
  where its parent's type does not allow it (or at the top level, where its type is not
  allowed there) and a block whose element type its property no longer offers (story
  456's rules, for the values the workspace changed) are named, and the publish is undone,
  rehearsed or not. A page made of a type the workspace made or changed is placed as that
  type once published, so a new type that allows itself under it arrives with the pages nested
  under each other (story 709). Only what the workspace makes or moves is placed: a page
  already under a type the workspace narrows stays where it is.
- **Whoever may work in it publishes it** (story `650`): its owner, a member, or someone in
  a group it is shared with; an administrator publishes any, and an editor it is only shown
  to none. A staged change needs *Apply changes* as well. Each change needs what making
  it directly would, by its kind: a page its verbs at its place, start place and
  languages; media Media and its start place; a Library item the Library's; a type
  Components and Code; a language Translation; and so on, as
  [permissions](permissions.md#each-change-directly-and-at-a-publish) lists them. So a
  publish never does what they could not do directly, and is refused naming each change.
  Each workspace answers `mayPublish` for the person asking.
- **A workspace a workflow covers is not published** (story 664): the publish, one or several,
  from the back office, the remote protocol or `crombolo workspace publish`, is refused, *A
  workflow covers this workspace: send it for approval.*, and the view's `mayPublish` is
  `false` and `covered` `true`. It reaches Main by being [sent for
  approval](#sent-for-approval-story-664). An import's change is asked for the same approval. One from
  another site applied as it came is not asked for its workspace's approval, but one that publishes or takes down a covered page no
  workflow let through where it was made is refused, naming the workflow (stories 669, 676);
  one opened to work in is sent.
- **A covered change starts in a workspace** (story 669): Main refuses it
  ([workflows](workflows.md#the-gate)), and the back office changes nothing a workspace holds in Main
  ([Main in the back office](#main-in-the-back-office-story-1114)).
- **What follows a Main write follows the publish, once:** each page's event goes
  through Main's event sink (webhooks, search, the outbox) and the published cache is
  rebuilt.
- **The workspace closes:** every row carrying it goes, and it stays listed as
  `published`, with when and by whom. It takes no more edits.
- **Several at once** (`POST /publish`) are all published or none: a field two of them
  change differently is named before anything is written, and each is planned against
  Main as the ones before it left it. That plan is held to everything a publish alone is (story 967): conflicts,
  deletions, the bin, moves, times and what has to be accepted. So together they refuse, or ask about, whatever publishing them one after the
  other in that order would, naming both: *In "B": once "A" is published, "Hours" was changed in Main since.* With `rehearse`, and in
  `crombolo workspace publish "A,B"` without `--yes`, it is said and nothing is written. A release says the same of
  what was not settled between its workspaces.
- **Blocks changed in different languages** of one field are merged as they are when one is published after the other (story `1027`).
  The same language changed in both is still settled first. Two workspaces scheduled apart are asked to settle either.
- **An order replaced is said, not asked** (story `1027`): where a workspace puts items in an order and Main's order of them was
  changed since, the workspace's replaces it. *Scheduling* says so under *To know*, a dry run and the
  publish itself in `warnings`, and the plan in `notes`. In a release or several together it names both: *In "B": once "A" is published, the order
  of what is at the top level was changed in Main since; the workspace's replaces it.*
- **What came there in Main since keeps to its place** (story `1133`) unless the workspace gives that place to something: it then comes straight after it,
  so no two items have one place after a publish. It is the same for an order given by an undo in a workspace.
- **One after another** (story 564): a workspace published after another meets the first's
  publish as it meets a change made in Main directly, its pages having begun from a Main
  older than that publish. Fields each changed apart both go in; one both changed differently
  is a conflict for the second; pages of one name made in each both arrive, as two made in
  Main would; a page the first deleted, moved, edited or put in the recycle bin is named
  in the second's publish as above. Two publishes sent at the same moment run one after the
  other under the content tree's lock, the second planned against the first's result.
- **A host** publishes through the remote protocol's `workspaces/{key}/publish`
  ([remote-protocol](remote-protocol.md#workspaces-workspace-publish-optional)).

### What goes live (story 793)

A publish leaves each page the workspace changed live as the workspace has it, or down. It never
leaves one live with a newer draft behind it. The rule is made once, in `planPage`
(`workspace-merge.ts`), so every way of publishing follows it: the back office, the command line, the
remote protocol, several workspaces together, a request's last approval and a held workspace.

| In the workspace | When it is published |
|---|---|
| A page made there | Live, in each language it was given |
| A live page changed there | Live with the change |
| A live page taken down there | Comes down |
| A page down in Main, changed there | Stays down, with the change |
| A page down in Main, brought back there | Live |
| A page from another site, not live there | Arrives down, until it is brought back |
| A page with a time of its own to go live | Live at that time |

- **Each language by itself,** and Library items as pages. A language added to a live page goes
  live; one added to a page that is wholly down stays down with it.
- **What every language shares** goes live in each language live in Main, one added since the workspace
  opened too (story `899`, `WorkspacePageMerge.liveElsewhere`). One down in Main stays down. Publishing one
  page alone (`Workspace.asPublished`) publishes the languages asked for, as in Main.
- **A page only touched** (saved with nothing changed, moved, reordered) is as Main has it. One in the
  recycle bin, or going there, is not made live; one put back (story `677`) is no part of the publish.
- **A draft of Main's own** in a page the workspace changed is still asked about
  (`publishes-shared-draft`), in the languages the publish makes live (story `817`). In a language the
  workspace does not publish it is left as Main's, and asks nothing.
  A shared value published in one language is what visitors see in all of them, so a language published
  before it is *behind* and has no draft: it asks nothing, and goes live with the next shared change.
- **A name is compared with the one the page had when the workspace began.** Where that version does not
  name the language, as an earlier release could leave it, the latest version before it that does is read.
- **A page beneath one that is not live** is published all the same, and is seen once the one above is.
- **Publish is needed for each page that goes live,** and Unpublish for each that comes down, of
  whoever the publish is made as: the person publishing, or for an approval its sender, whose covered
  pages the approval stands in for. Anyone else is refused, "You can’t publish News or Events", in
  the preview, a rehearsal and the publish ([permissions](permissions.md#each-change-directly-and-at-a-publish)).
- **Publishing one page there is refused,** through the Management API, the remote protocol, an API
  client, the command line, a site's own code and `publish()`: `LIVE_WITH_WORKSPACE`. So is taking
  down a page made there: `MADE_IN_WORKSPACE`. So is a time on
  one page or Library item, there and in Main (stories `788` and `1122`): *A page has no time of its own. Schedule the workspace.*, `PAGE_HAS_NO_TIME`.
- **Bringing one back:** `publishing/bring-back` with `Crombolo-Workspace`, `{ page, cultures? }`;
  `bringBack(page)`; or `crombolo content bring-back <page> --workspace <name>`, `--culture` for one
  language. It needs Publish, or a covering workflow, and undoes a take-down made there too. A page
  that is live already is left as it is. Beneath a page that is not live it is refused, as publishing it in Main is, unless the workspace alone took it
  down: it is then as Main has it, and nothing goes live by it. One that Main has taken down since is brought back as any that is down in Main is, so it
  goes live with the workspace once the publish's question about that is accepted (story `1055`). A Library item is brought back in whatever folder it is, as a folder is never live or down
  (story `1014`). One in the recycle bin is refused, naming what to restore; one deleted, saying that it or what it was in is gone.
- **The publishing request's own workspace**
  publishes what was asked and nothing else (`Workspace.asPublished`). Kept after a conflict, or sent
  for approval, it is a workspace like any other.
- **How it is kept:** `base_published` is null on a page or language made in the workspace, and on one
  that arrived down it is false. `DocumentRepository.workspaceLiveness` answers how one stands.
- **Main itself is unchanged:** where it can be changed directly, *Save* there keeps a draft.

### Scheduled (story 788)

A workspace is given a time and published whole then: pages, media, types and code, in one
transaction. `packages/server/src/workspace-go-live.ts` holds the rules,
`packages/data/src/repositories/workspace-go-live.ts` the rows.

- **Who and what.** Whoever may publish it, by the checks publishing it now would make, tried out
  whole first: anything in its way is said and nothing is scheduled. One a workflow covers is
  scheduled once approved; a time sent with its request schedules it, as its sender, at the last
  approval. A time in the past is refused, and so is a CI sign-in, which is nobody at the time.
- **While it waits it is read only** by every route, *Scheduled, so it can’t be changed.*
  (`Workspace.goLive` makes `stagedReadOnly` true). Published by hand meanwhile, all of it goes
  live then and the time goes.
- **A new time** is set the same way and makes it that person's. **Taken off**, it is open as it was, or
  approved and waiting where it was approved; whoever may publish it takes it off, and an administrator
  always. *Change it* on an approved one takes the time off too.
- **Checked as it waits.** The timer runs each minute and looks at each one at most every three and a half: what
  Main changed in its way, whether whoever set the time can sign in and still may, a workflow come to cover
  it, its files, and that it holds what it held when it was scheduled, or approved. A reason shows on the
  workspace, is told to its scheduler once, and clears by itself.
- **Tried out whole** in the hour before, or as it is scheduled within the hour: the publish itself, rolled
  back, writing nothing. One that failed is tried again at each look; one that passed is not.
- **At its time** one server claims it (`go_live_claim`), checks and tries it again, and publishes it as
  whoever set the time, on the rights they have then. The claim is read again under the row's lock inside the
  publish, and the time is ended in that same transaction, so it is published once. The claim is renewed each minute while the
  publish goes on (story `962`), so one five minutes old is of a server that died, and is another's to take. Two for the same time are published in the order they were
  scheduled, each apart.
- **Not published** (`failed`): nothing is written, the reason is kept and told, it stays read only
  with its approvals, and it is never tried again. It is published by hand, given a new time or taken off.
- **Late** by an hour or less it is published, saying how late in the audit log; later it is not, *the site
  was down*. A site too busy to write tries again at the next minute.
- **Where the timer runs:** on every `all` and `api` node, `CROMBOLO_JOBS=off` included, as publishing writes
  the site's files. At least one must be running at the time; a `web` or `worker` node publishes nothing.
- **Recorded** as a publish by hand is, by its scheduler: the change, `Crombolo.WorkspacePublished`, and
  the audit log, which says *scheduled for …*. Setting, changing and taking off a time, and one not
  published, are in the audit log too.
- **Against Main and the others scheduled:** "In the way", below.
- **Kept** in `workspace.go_live_*` (migration 166). `go_live_holds` is a fingerprint of what the workspace
  changes (`workspaceHolds`), and `workspace_request.approved_holds` the same as it was approved: whatever changed
  it since, by any release, it is not published.
- **Beside a server on an earlier release** during an upgrade: a scheduled or approved workspace has a
  request row that `stands_in`, waiting, which that server reads as a workspace not to touch; a request with a
  time has a part, `crombolo:timed`, that no approval there can finish, so its last approval there publishes
  nothing and a server on this release schedules it.
- **Routes:** `POST /{key}/publish` with `at` (and `rehearse`), `POST /{key}/unschedule`, and `goLive` on a workspace,
  `{ at, by, state, reason, mayUnschedule }`, its `state` `scheduled`, `cannot-publish` or
  `not-published`. `publishWorkspace(key, { at })` in `@crombolo/crombolo/publishing` answers
  `outcome: 'scheduled'`.

### Until a time (story 1117)

A workspace that puts pages up may be given a second time, at which they come down again. It undoes
nothing else: what it edited on pages that were live already stays.
`packages/server/src/workspace-until.ts` holds the rules,
`packages/data/src/repositories/workspace-until.ts` the rows.

- **What comes down** is each page the publish puts up, new or brought back, in the languages it put up
  (`putUpBy`). Library items and media are not taken down.
- **The time** is after now and after the time to publish. It is set as the workspace is published, scheduled or
  sent, by somebody who may also take those pages down, and is refused where no page is put up. It goes with the
  time or the request it was set with (`until_with`): once either is taken off, by any server, so is this.
- **A second change**, named "<workspace>, until", with no workspace, is made and scheduled once the first is published.
  What was put up is noted in the publish's own transaction (`until_pages`), and the timer of any server makes the
  change if the one that published stops first. It is made once, under the first's row lock.
- **It is a scheduled change like any other**, set by whoever set the time and published on their rights as they
  are then: its time can be changed, it can be unscheduled, and it can be published early.
- **An edit in between is not in its way**, and it is in the way of none. A page deleted, in the recycle bin or down
  already is passed over, and the change says which. One deleted for good takes its rows in the change with it, so
  one that is live again by then, as its deletion was reverted, is put in it again (`madeAgain`), after each publish
  and at each run of the timer.
- **Under a workflow** the second change goes on the approval of the first, which is copied to it
  (`approvedAs`). Once approved, a later time or none needs no new approval; an earlier one, or a first one, does where a workflow covers unpublishing.
- **Held once approved,** the time is kept. Passed by the time somebody presses *Publish*, the publish is refused until
  it is changed or taken off.
- **Late:** a first published late, with this time gone by, is still followed by its second at the timer's next run, up
  to the hour any late one is allowed. After that it is *Not published*.
- **In a release** a workspace has no time of its own, so it loses this one too.
- **Beside a server on an earlier release** during an upgrade: one published by that server has nothing noted, so
  nothing is taken down by a guess. Whoever set the time is told in their Inbox to unpublish the pages.
- **Kept** in `workspace.until_*` (migration 183). `until_made` is the key of the second change, `until_of` that of the
  first.
- **Routes:** `until` on `POST /{key}/publish`, `/{key}/send` and `/{key}/without-approval`: a time sets it, `null` takes it off, and left
  out it stays. `until` on a workspace, a request and a row of `releases/coming-up`; `putUp` on `GET /{key}/publish`; `passedOver` on
  the second change.
- **At the command line:** `--until <time>` or `--until none`, on `workspace publish`, `workspace send`,
  `changes publish` and `changes send`.

### In the way (story 789)

Two scheduled workspaces may change the same page, media item, type or setting. Where they change the
same part of it differently, which goes live is settled before either is published. A change in Main to
what a scheduled one changes is warned of, then allowed.

**What clashes** (`packages/content/src/scheduled-clash.ts`): the same field in the same language, a name,
a place, who may see a page, live or not, an address both make, or a page one deletes that the other
changes. The same value from both is in nobody's way. A draft in Main is in the way of a page the
workspace publishes, in a language it publishes, in any field, as publishing the workspace publishes it
too (story `817`). Files (types, code, the dictionary, settings) clash where merging both would conflict.

- **Scheduled after one it clashes with,** it is refused with 409 and `conflicts`: each has an `id`, both
  values and whose the other is, or `hidden` and no value for an item the person may not open (story 902). The same request with `answers: { <id>: 'mine' | 'theirs' }` settles
  them. *Mine* replaces the other's at its time; *theirs* leaves that field alone. An answer stands while
  the other's value does: the `id` holds a fingerprint of it, made with a key the database keeps, so it is no way to check a guess at a value someone is not given (story 908). When the other changes, is taken off its
  time, moves to a later one or is not published, the answers are looked at again within five minutes. While one no longer stands,
  the later one can't be published and its scheduler is told. Settling an approved workspace takes its
  approvals away: it is sent again.
- **Scheduled before one it clashes with,** it is refused with 409 `ScheduledChange` until told to go ahead. The
  later one then can't be published until its scheduler settles it.
- **A change in Main in its way** is refused with 409 `ScheduledChange` before anything is written, naming in
  `scheduled` what and when, until told to go ahead. It is then made, and the scheduler told at once.
  Publishing another workspace, its dry run and the last approval of one are the same.
- **A draft in Main** (story `817`) that the scheduled one would publish is refused the same as it is
  saved, naming the page and no field: a restored version, an import and a collected translation too.
  A save published in the same request leaves no draft and is not asked, nor is one whose second step
  publishes it (`askBeforeServing`). Saved anyway, the workspace can't be published until someone
  settles it, and its scheduler is told. Whoever saved a draft of the page since the time was set, and
  since it was last published, is not asked again, only the scheduler told: a new time, or a new
  draft after a publish, asks again. The command line on the box is asked each time.
- **An agreement to a draft** (`publishes-shared-draft`, accepted as it is scheduled) covers that draft
  as it was. `go_live_accepted` holds it as `publishes-shared-draft:<page>@<event>`, the page's latest
  event in Main then; edited since, it stops the workspace. Scheduling again, accepting it again,
  agrees to the draft as it is. A release keeps for each of its workspaces what was agreed to as it was
  scheduled, one approved before included, and an approver's own agreement holds for a time set after it
  (story `969`). One kept before 0.113.0, by kind or by page without an event, stands for the draft as it
  is until the next edit, when the checkpoint writes the event it was at. A scheduled one published before it that leaves the draft
  moves its agreement on with it. No migration.
- **Told to go ahead** by the header `Crombolo-Accept: scheduled`, `accept: ['scheduled']` where a body takes
  `accept`, or `--accept scheduled` at the command line. An administrator and a service account are asked as anyone is.
- **To someone who may not open the scheduled one,** only who scheduled it and when is said, in every
  message, refusal, webhook, job and e-mail: never its name, nor its value.

**One checkpoint.** `packages/data/src/main-checkpoint.ts` is called by the database itself: a transaction
that holds the content or media tree's lock is looked at as it begins and again before it commits,
whoever writes. `scheduled-in-main.ts` compares the two, and undoes the write where it is in the way. A
file or a setting is asked about before it is written (`filesInTheWay`). `tests/writers-to-main.test.ts` lists every operation and
route that writes to Main with what holds it, and fails on a new one that nothing does. A write that
hands its work to a job asks before it does (`askAhead`), and one of two steps before the first
(`askBeforeServing`).

- **With nothing scheduled** the only read is whether anything is.
- **Order.** A write waits on the same lock as a publish. One that waited while a scheduled workspace was published is
  asked about what that changed (`published: true`), so it never writes over it unsaid. Locks are taken
  request, then workspace.
- **Not asked, only told:** the site's own code writing outside a person's request, and files changed on disk or by a deploy. The scheduler is told on the timer's next look.
- **Not held,** as no workspace holds them: hostnames, blueprints, users and groups, webhooks, and workflows.
  A change from another site can still hold a user group's file. Whether it goes on doing so waits for question 4 of `1258`.
- **Kept** in `workspace.go_live_main`, `go_live_answers` and `go_live_about` (migration 167).

### Releases (story 790)

A release puts workspaces together by name, so they are reviewed apart and go live as one change, or
not at all. `packages/server/src/releases.ts` holds the rules, `release-routes.ts` the routes,
`packages/data/src/repositories/workspace-releases.ts` the rows.

- **One release at most.** `workspace.release_id` is on the workspace's own row, taken with an update that
  asks for it to be empty, so two people adding it at once cannot both have it. Two open releases do not share a
  name, whatever its case (a unique index on `open_name`, empty once published).
- **Who.** Whoever has *Releases*, or is an administrator, makes, renames, deletes, publishes, schedules and unschedules
  one (`mayManageReleases`, story `856`). The last three need the right to publish every workspace in it as well; an
  administrator may always unschedule. Whoever may publish a workspace adds it and takes it out, *Releases* or not, as
  an administrator may. What is scheduled goes live by its scheduler's right to publish alone: the timer never asks for
  *Releases*. A CI sign-in may not schedule.
- **What it waits for:** `empty`, `waiting`, `conflict`, `ready`, `scheduled`, `cannot-publish`,
  `not-published` or `published`, with each workspace `approved`, `waiting`, `sent-back`, `needs-approval` or
  `no-approval`. A workspace in it is approved and waits; it is not published at its last approval.
- **What its workspaces do to each other is in its list to accept** (story `1027`): two times for one page, a deletion that takes
  what another adds. *Publish* and *Schedule* try the release out as they open, and what comes of the others is listed with what each
  workspace asks by itself, naming both. A dry run no longer stops at the first thing to accept: it goes on, and says all of it (`inTurn`
  in `workspace-merge-run.ts`). `POST /{key}/publish` answers it as `toAccept` beside `blockers`, for someone who may open every workspace in
  the release; `crombolo release publish` prints it and takes `--accept-lossy`. Agreed to as the release is scheduled, it is kept with
  the workspace it is asked of and holds at the time, as story `969` has it.
- **Not published alone.** `runWorkspaceMerge` refuses a workspace in a release, *In release <name>*, unless it is
  that release being published, so every way of publishing one is refused in one place: by hand, several
  together, without approval, the last approval, a change applied, site code, and the timer. A time of its
  own is refused too.
- **Published** in one `runWorkspaceMerge` over all of them: one transaction, one change named after the
  release and one note for each workspace's files ("Stopped halfway", below). The release is marked published, and each request
  ended, in that transaction, so two servers or two people publish it once. Each workspace raises
  `Crombolo.WorkspacePublished` as it would alone. Reverting it is reverting its change.
- **Scheduled,** it follows "Scheduled" and "In the way" above, for all of it. The release's row holds the time,
  its claim and its reason. Each workspace's row holds a copy of the time, so it is read only and is
  compared with the others scheduled as it would be alone. One that can't be published stops all of it.
  Not published, the reason stays on the release and its workspaces can be changed again.
- **Added to a scheduled one,** a workspace must be ready, in no conflict, and publishable by whoever set the
  time. **Taken out,** the rest stay scheduled and are looked at again at once. The last one out takes the
  time off.
- **A time of its own,** or one on its request, goes as a workspace is added, once `dropTimes` says so; before that
  it is refused with 409 and `times`.
- **Conflicts between its workspaces** are found as two that clash when scheduled are (`scheduled-clash.ts`). Each has an `id`, a
  fingerprint of both values, and is settled by `settle: { <id>: <workspace key> }`, the workspace whose value is
  taken. The value is written into the other workspace (`workspace-give.ts`), which needs the right to change it, in the
  same transaction as the release is made or the workspace added. The other loses its approval, if it had one. A
  conflict left, or one that comes up later, keeps the release from being published or scheduled. A scheduled release is
  unscheduled before it is settled. What can't be written so is said, *<item> can’t be settled here.*
- **An item someone may not open** (story 902) is named in a conflict, its sides marked `hidden` and with no value.
- **Seen by someone who may not open a workspace in it:** whose it is, how much it changes and where it stands, never
  its name or a value, in every answer, refusal, event, notice and job.
- **Discarded** workspaces leave it. **Deleted,** its workspaces are as they were. A scheduled one is
  unscheduled first.
- **Lock order:** the schema, media and content trees, then the release's row, then requests, then workspaces, each by id.
  Whoever holds a workspace's row never waits for a release's.
- **Kept** in `workspace_release`, `workspace.release_id` and `release_added_at` (migration 168).
- **Beside a server on an earlier release** during an upgrade: a workspace in a release has a request that `stands_in`,
  as a scheduled one does, so that server does not publish it.

At `<backoffice>/crombolo/api/releases`, and on the remote protocol as `releases`:

| | |
| --- | --- |
| `GET /` `?published=<n>` | `{ items, published, mayMake }`: the open ones, the last published, and whether the person may make one (story `856`) |
| `GET /coming-up` · `GET /stuck` · `GET /published` `?skip=&take=` | the lists of the *Releases* tab and its count ("What is listed", below) |
| `GET /workspaces` | the workspaces the person may put in one, saying which release one is in |
| `POST /` `{ name, workspaces?, settle?, dropTimes?, check? }` | makes one, with its workspaces or not at all; `check` writes nothing and answers `{ conflicts, times }` |
| `POST /check` `{ workspaces }` | the same for no name |
| `GET /{key}` · `PATCH /{key}` `{ name }` · `DELETE /{key}` | reads, renames, deletes |
| `POST /{key}/workspaces` `{ workspaces, settle?, dropTimes?, check? }` · `DELETE /{key}/workspaces/{workspace}` | adds, and takes out |
| `POST /{key}/settle` `{ settle }` | settles conflicts |
| `POST /{key}/publish` `{ at?, accept?, answers?, rehearse? }` | publishes it, or schedules it with `at`; `rehearse` writes nothing |
| `POST /{key}/unschedule` | takes its time off |

### What is listed (story 791)

The *Releases* tab lists the releases, what has a time and what went live.
`packages/server/src/releases-list.ts` answers it, and `releases-model.js` sorts it into the tab's three lists.

- **Releases:** those not published yet, each with its time where it has one, what is in it and what it waits for.
- **Scheduled** (`?scheduled=1`, story `1116`): every release and workspace with a time in one list, soonest first, with
  its time, what it does (*1 page unpublished*, or *Release of 3 workspaces*), who set it and its tag, those not published or stuck too.
  A workspace in a release is in that release's row and has none of its own. One with no time and in no release stays on the
  Workspaces page. One waiting for approval with a time asked for is there too, tagged *Waiting for approval*, with nothing to do
  from the list (story `1149`). *Publish* and *Change time* open its own page at *Scheduling*; *Unschedule* is done from the list.
- **Each row** has its state, how many changes it holds, its time, who set it and the reason it is stuck, with `mayPublish` and
  `mayUnschedule`. A release still waiting, in conflict or empty has neither.
- **The count** is the stuck ones the person may publish or unschedule. The tab shows none at nought.
- **Published:** releases, and workspaces published by schedule alone, newest first, 25 to a page and at most 100. A workspace
  published by hand is in [*Changes*](changes.md#in-the-back-office-story-1149) only. The number of changes is read from the recorded change.
- **A workspace the person may not open** has its `owner`, `changes`, state and time. It has no `key`, `name` or `change`, and its
  `reason` is null, as a reason names what is changed.
- **What it costs.** A scheduled one is not looked at again to list it: the reason is the one the timer last found, up to five
  minutes old. Changes are counted, not read. Content is read in two cases only: to compare the workspaces of a release not
  scheduled, and to ask whether someone who isn't an administrator may publish all of a release. The second is kept
  while the release is scheduled and until its time, Main or the person's rights change.
- **It changes without a reload.** Whatever changes a release, a time or a reason sends every server a `cache_instruction` of kind
  `inbox` with `releases: true`, and each open back office the event `Crombolo:Releases`, which names nothing. A server on the
  release before takes it for a change to the Inbox. A new conflict from an edit in a workspace whose release is not
  scheduled sends none: it shows when the list is next read.
- **At the command line,** `release list` and `workspace list --scheduled` read the same rows. Times are in UTC there.

### Stopped halfway (stories 788, 1098)

The rows of a publish are one transaction, and its files are not. So a publish goes in this order, for one by hand, by its time,
several together, and a change reverted:

1. **Before the commit** each file that changes is written beside its place, as `.<name>.<id>….new`, and one that is to go gets an empty `.<name>.<id>….gone`
   (`prepared-files.ts`). The site, its list of files and `crombolo dev` leave such names out.
   Where one goes in another folder of the site's code than `routes/`, `jobs/`, `middleware/` and `handlers/`, `.crombolo/prepared-in.json` says which first: a start looks there and not through the whole of the site's folder. It looks at the files of each folder named, never in the folders in it, and
   only at folders inside the site's that a change may hold code in, whatever the note says. The note goes when a look finds nothing left prepared. Under the schema lock, one publish adds its folders to those of the one before.
2. **In the transaction** goes a note in the journal (`unfinished_work`): each file with its text before and after
   ([architecture.md](architecture.md), "Work that writes the database and files").
3. **After the commit,** still under the schema lock, each file is renamed into place, and then what follows is done: the schema store, the other servers told, open workspaces told of a conflict.

**A server stopped before the commit** leaves the publish not made. The files under other names go as a server next starts in that folder, with the folders made for them.
**Stopped after it,** the publish was made. The next server to start, publish, revert or run the timer puts its files in place, from the note where the prepared ones are gone.
A file someone has changed since is left alone, and the log names it.

**A server with a folder of its own** finishes the note there. When the stopped one starts again, or another in its folder next compares the files with the site's list, there is no note, so it puts a prepared file in place where its text is what the site lists for that path and the file there is as it was before
(`nextForPrepared`, `prepared-names.ts`). The name holds the start of the database's id, and another database's on the same folder is left alone.

**Between the commit and the last rename** the database has the new types and a template can still be the old one: for milliseconds, or until the next server after a stop.

A note 0.117.0 or before left in `.crombolo/publishing` is finished after the upgrade (`publish-journal.ts`). Nothing writes one any more.

The media files a published change brings are finished the same way, from a note of their own (story 960,
[changes.md](changes.md), "A change's media").

### Once it is published (story 1330)

A workspace that has been published takes nothing more. Every request that names one looks at it as it begins, and a publish can
be made between that look and the write. So it is looked at again where it writes, in one place:

- **The request names it.** `WorkspaceRepository.asked(key)` finds a workspace a request names, and notes it for the rest of the
  request; `namesWorkspace(id)` does the same for one found another way. A new route finds its workspace so.
- **The database looks.** Before the first statement of a transaction that writes to what workspaces are or hold
  (`OF_WORKSPACES`, `packages/data/src/workspace-open.ts`), the row of each one noted is held. Published, the write is refused with
  "This workspace was published already." (409), and its transaction goes: nothing is written, recorded or sent. A statement
  outside any transaction is given one.
- **Deleting one** looks too, whoever asks (`WorkspaceRepository.discard`).

The row is held shared (`FOR KEY SHARE`), so people write to one workspace side by side as before. A publish and a deletion hold
it alone. While a publish runs, a save waits for it as it does for a lock, `CROMBOLO_LOCK_TIMEOUT_SECONDS` (15s), and then is
answered 503 "Someone else is changing this content right now. Try again in a moment." On SQLite the one queue does both.

Two things are still done to a published one: the other site of a linked pair says that the link is over, and a person clears
their own temporary records. What a server does by itself, as its timer does, names none: it looks under the row's lock.

`tests/workspace-while-published.test.ts` publishes a workspace just after each route has read it, and compares every row. It
fails for a route on a workspace that it doesn't list.

### All live or not at all (story 1000)

The same holds for a publish and for reverting a change.

- **A file that can't be written** (a full disk, one the server may not write) refuses it with 409: *<file> can't be written on the site's server, so nothing was
  changed.* No file of the site was touched: those prepared before it are taken away.
- **Once the database has it, it was made,** and is answered so whatever fails after it. What follows is done one thing at a time, so one
  that fails stops none of the others. It is an error in the log, `warnings` in the answer says some of it isn't finished, and the server tries it again each minute under the schema lock.
- **A file that can't be put in place then** waits the same way. Until it is there nothing else that changes files is published or reverted: 409, *The files of an earlier change are still being put in place on the site’s server, so nothing was changed.*
  `crombolo health` names it under “Work cut short”.
- **An answer lost as it commits,** a connection closed at that moment, is not taken for a failure. The database is asked first, waiting for the rows the publish locked. Where it can't be asked
  after three tries, the prepared files stay, and the note, if it is there, is finished within the minute.
- **Reverting a change** finishes what a stopped publish left before it looks at anything, and again under the schema lock, so nothing puts its files back later.
- **Comparing the files on disk with the site's list** (`reconcileSiteFiles`) takes the schema lock itself, and waits for files still to be put in place: neither is recorded as a change made outside the back office.

### Open at the upgrade (story 793)

Migration 164 (`AddWorkspaceNowLive`) keeps on each open workspace the pages it only saved
(`workspace.now_live`), which go live with it from this release. The back office names them once,
until someone presses *OK*; a waiting request shows its approvers the same; and `crombolo upgrade
check` counts such workspaces before the upgrade (`nowLive` in its JSON). A page made in a workspace
staged from another site and not published there is marked as arriving down instead.

### Sent for approval (story 664)

A workspace a workflow covers can be sent for approval as one request instead of published
straight away; what each workflow does with it is in
[workflows](workflows.md#a-workspace-sent-for-approval-story-664).

- **Sending rehearses the publish** as whoever sends it, by the rules above: what they may
  not change, a conflict and a pending change that cannot go each refuse it, in the publish's
  words; what it takes away is left to its approvers
  ([workflows](workflows.md#what-a-workspace-takes-away-story-842)). A workspace no workflow covers is not sent: it is published;
  one a workflow covers is never published directly. Only someone working in it sends it.
- **The approval stands in for Publish** (story 665): a page a covering workflow approves
  needs no Publish of its sender, nor Unpublish where the workflow
  covers take-downs; nor of anyone working in the workspace who brings it back or
  takes it down there ([permissions](permissions.md#sending-a-workspace-for-approval-story-665)).
  `check: true` (`crombolo workspace send --dry-run`) makes every check sending makes and
  sends nothing, answering `{ workflows, toAccept, asksSender }`.
- **While it waits it is read only,** as a staged change is: every route that changes it is
  refused, *Waiting for approval, so it can't be changed.* Its own `state` stays `open`; the view's `sent` is
  `true`, and `mayPublish` is `false`. Looking at it, sharing it, copying out of it and
  renaming it or changing its description still work. The flag is not stored: a waiting
  `workspace_request` row (migration 141) makes `Workspace.sent` and `stagedReadOnly` true.
- **Its approvers look at it without being in it** (story 666): whoever decides one of its
  current stages, or decided one, reads it as an administrator does, opens its site and reads
  each change's difference from Main (`changes/diff`), while it waits; never anything that
  changes it.
- **Its sender withdraws it,** and it opens again as it was.
- **Held once approved** (story 787), the last approval leaves it approved and read only, to be
  published by its own `publish` route or opened with `POST /{key}/reopen`
  ([workflows](workflows.md#held-once-approved-story-787)). The view's `sent` stays `true`,
  `approvedAt` says since when, and `mayPublish` is `true` for whoever may publish it.
- **Sent back to its editor,** by any workflow covering it, it opens again with the note.
- **The last approval publishes it as its sender,** rehearsing again against Main as it is
  then: a new conflict or finding, or a change its sender may no longer make, sends it back
  naming it. Each publish or take-down goes through Main's own writes in that publish,
  approved. The change it makes records each workflow and who approved it, or skipped it, or
  went ahead without it (`approvals`), and carries them to a locked site
  ([workflows](workflows.md#a-locked-site-takes-what-was-let-through-stories-598-676)).
- **Each step raises an approval webhook** (story 676): sent, each stage reached, approved,
  sent back, withdrawn, a workflow skipped, published without approval, and published at the last
  approval, each naming the workspace, its workflows and its pages ([webhooks](webhooks.md)).
- **A time on it** (`at`) schedules the whole workspace at its last approval, as its sender (story
  `788`, [above](#scheduled-story-788)). Approved after that time, the time goes and it waits to be published.
- **Routes:** `POST /{key}/send` `{ note?, at?, hold?, accept?, check? }`, `POST /{key}/withdraw`,
  `POST /{key}/reopen`,
  `GET /{key}/request`; `crombolo workspace send|withdraw`, and `crombolo approvals
  approve|send-back|withdraw <workspace>` (story 676). The check answers each workflow
  with the items it covers there (`{ workflows: [{ alias, name, items }] }`, story 668), and a
  refusal known once coverage is known carries the same `workflows` beside its `blockers`.

### Sending from the bar (story 668)

In the back office a workspace is sent, followed and withdrawn from its bar: the buttons at
the end of the Content strip and the switch beside them (`workspace-switch.js`), and the
workspace's page at Workspaces.

- **The main button** is *Send for approval* where a workflow covers the workspace (the view's
  `covered`), in Publish's place; Publish where none does. While it waits there is none, and an icon,
  *Withdraw*, disabled for anyone but its sender, saying why. The switch's menu offers *Send
  for approval* in *Publish*'s place, and *View request* once sent; the workspace's
  page at Workspaces does the same in its footer.
- **The bar says where it stands:** the switch reads "<workspace> · Waiting for approval" while
  it waits and "<workspace> · Sent back" once its last request came back
  (`requestState` in `workspace-request-model.js`, from the view's `sent` and
  `GET /{key}/request`, read only for a workspace sent or covered).
- **It is sent from *Scheduling*** (story `1116`, below; `?workspace=<key>&view=send` leads there), with *Approval* (each covering
  workflow with what it covers there, "5 pages, 1 new, 2 edited, 2 deleted"), *For an approver to accept* (what it takes
  away, story 842; *To accept*, each with a box to tick, where the sender is asked), *Note*, and *Now*, *At a
  time* or *Hold once approved*. It asks the check first (`check: true`) and again as
  the time changes; a refusal is listed, its reason and each thing to settle, and
  *Send for approval* stays off until it is settled. Story 671: a workflow its sender may skip has *Skip
  this approval*, unticked; ticked, the row says *Skipped*, the check is asked again with
  `skip`, and with every workflow skipped the button is *Publish*, which publishes it at once, or
  *Schedule* where a time is given.
- **Its request is a view too** (`?workspace=<key>&view=request`): while it waits, who sent
  it and when, "Publishes <day> <time>" where a time was set, and each workflow with
  *Waiting* (and the stage it is at), *Approved* (who and when) or *Skipped*; *Withdraw* for
  its sender, which asks first (`ask()`) and opens the workspace again. Once sent back: who
  sent it back, through which workflow and when, their note, and each workflow's state, with
  *Send for approval* again. A workflow ended because another sent it back claims no state.
  Story 672: while it waits, an administrator has *Publish without approval* (danger), which
  asks in a dialog, listing each workflow *Not approved* yet and a *Reason*, then publishes it
  ([`workflows.md`](workflows.md), "Publishing without approval"). Published so, each workflow
  passed over says *Not approved*.
- **Approved and waiting** (story 787, artboard 41): the switch reads "<workspace> · Approved", and
  the bar has *Publish* and an icon, *Change it*, each for who may. The workspace's page and its
  request view show *Approved*, "Approved by <workflows>, <when>", "Held by <name> · <n> changes",
  "Main has changed since: <items>" and "Its time has passed: <time>" where they apply
  (`crombolo-approved-workspace`, `workspace-approved.js`). *Publish* publishes it and says what is in
  the way if it cannot; *Change it* asks first. In the list of workspaces, one sent has its owner,
  its number of changes and the tag *Approved* or *Waiting for approval*.
- **Read only while it waits:** every item a workspace holds (`LOCKED_WORKSPACES`: pages,
  media, the Library, the dictionary, languages, blueprints) opens read only through the
  workspace's read-only guard (`workspace-sent-guard.js`, as `content-locked-guard.js` is for a
  site that takes its content by change), kept as the marks change. Above the "Changed in Main"
  line each item's screen shows a status line, "Waiting for approval, so it can't be
  changed.", with *View request* (`workspace-sent-banner.js`, in `crombolo-screen-banner`); the
  Changes panel shows it under its heading, and disables *Update from Main* and *Undo change*.
  The site refuses every write anyway (story 664). An approver of a current stage has the
  review bar in its place (story 667, below).
- **No new command:** `crombolo workspace send`, `withdraw` and `status` do each of these.

### Request to publish (story 1138)

Someone who may not publish all a workspace holds asks the people who may, where no workflow covers it. It is `packages/server/src/publish-requests.ts`, and a row of
`workspace_request` with `asks` `publish` and the groups `told` (migration 185, `AddPublishRequests`).

- ***Notifications*** stands below *Scheduling* on the workspace's page, and on the page of a change with no workspace (`workspace-notifications.js`). *Groups* has a tick box for every user group that may publish all of it, by itself:
  Someone who may only by two groups together isn't found by it, and may still publish it. Where no group may, it says so and there is no button. *Note* is optional, and at least one group stays ticked.
- **The button beside the workspace's name** reads *Request to publish* for whoever may only ask, and leads there.
  So do *Publish (n)* in the switch's menu, *Publish…* in the message after a save and *Publish* in Main's list of workspaces (story 1211). A workspace says `mayAsk` only when it is read alone (`readAlone`), so each of these reads it.
- **A change that only takes pages down** is asked for with *Request to unpublish* (`requestLabel`).
- **The groups a person takes out** are remembered for that person (`publish_request_choice`), and are unticked the next time. A group made since is ticked.
- **Asking shares it.** From the request on, the workspace is shared with each group told, as its owner shares it with a group (story `451`): the same rows, audited as *Share* with the group's name, and shown wherever *shared with* is.
  A group it was shared with already is left as it is, and one taken out isn't shared with. It stays shared however the request ends, and the owner may unshare it as any other, while the request waits too. So whoever set a time may
  change it or take it off, and it is published as them. Anybody in the workspace may ask, and so share it this way.
- **A change with no workspace is shared with nobody** (decided by the maintainer, 2026-12-31). The people told may open it while the request waits, and no longer by it: afterwards it is opened by the rule in
  [permissions](permissions.md#a-change-with-no-workspace-story-1148). A change from another site is applied or rejected, and can't be requested.
- **While it waits** it is read only for everyone and says *Requested*, with who was told, when, and the note. Whoever asked may *Withdraw*. Sent back or withdrawn, its members may change it again.
- **Who is told:** everyone in a group told has it in their Inbox, as *Request to publish*. Someone in two of them has it once, someone who joins one meanwhile has it too, and one who leaves loses it. *Notifications* chooses who is told, not who may publish.
- **Published** by anyone who may publish all of it, as them and with their rights as they press *Publish*. It goes at the times asked for, unless they change them. Someone told who no longer may reads why in place of the button. ***Send back*** takes a note.
- **Whoever asked is told** in their Inbox, and by e-mail where the site sends any, that it was published, scheduled or sent back, by whom and with what note.
- **Two at once:** publishing, sending back and withdrawing wait for one another on the request's row, and the second is refused. A second request while one waits is refused.
- **Several published together** can't have a requested one among them. One requested can't join a release until it is answered.
- **Over HTTP:** `GET /{key}/request-publish` answers the groups, `chosen` being those that would be told. `POST /{key}/request-publish` `{ groups?, note?, at?, until?, check? }` asks. `POST /{key}/withdraw` takes it back, `POST /{key}/decline` `{ note? }` sends it back, and
  `POST /{key}/publish` publishes it: with no `at` it keeps to the time asked for, and `at: null` is now. The workspace answers `mayAsk`, `requested`, and `asks` while it waits.
- **From the command line:** `crombolo workspace request <name>`, with `--notify <group>` for each group, `--note`, `--at`, `--until` and `--dry-run`, `workspace withdraw`, `workspace send-back <name> --note`, and `workspace publish`, where `--at now` publishes one requested for a time.
  `crombolo inbox --kind request` lists them. A site on an earlier release is refused before anything is sent (`publish-requests`).
- **Beside a server of 0.117.0,** a request shows there as waiting for approval with nobody asked. That server neither publishes nor ends it, and whoever asked can withdraw it there. What they were told of its end shows there as published without approval.

### Where its approvals stand (story 697)

Its request view (above) shows, to whoever reads it, where each covering workflow has got to and
what each approver made of each item: artboard 33 on the design board, in place of the list of
workflows, while it waits and once it is sent back. Read when the view opens; nothing updates
it live.

- **`GET /{key}/request` answers `standing`** on the request it waits on, or its last one when
  that was sent back (`standingOf`, `packages/server/src/workspace-standing.ts`): for each
  workflow its stages in the graph's order (by `column`, the longest run of stages before it,
  then as declared), each with `state` (`approved`, `waiting`, `to-come`, or `sent-back` for the
  stage that sent it back), `next` and `after` (its arrows out and in), `approvals` and
  `needed`, `approvedBy` (who and when) and `sentBack` (who, when, the note); and the items it
  covers as the publish has them now, each with `where` and a cell per stage: its mark
  (`accepted` or `rejected`, with who, when and the note), else `passed` at a stage approved,
  `not-yet` at one waiting, `to-come` otherwise. Then `uncovered`: what no workflow asked
  covers, and `toAccept`: what it takes away, each with who accepted or rejected it (story 842).
  Reading it costs a publish preview; a publish that cannot be read leaves the items out.
- **Who reads it:** the route's own rule: whoever works in the workspace, an approver of its
  waiting request (story 666) and an administrator. Anyone else, an editor it is shown to
  included, is answered *There is no such workspace.*
- **The view** (`workspace-standing-model.js`, drawn in `workspace-request.js` with plain SVG
  and positioned boxes): a section for each workflow with its tag (*Waiting at <stages>*,
  *Approved*, *Sent back*…), its stages as boxes and arrows, each column centred on the
  tallest: green with "✓ <who>, <time>" approved, amber with "Now · n of m approved" waiting,
  dashed with "Waits for <stages>" to come (the stages with arrows into it), red with "Sent back
  · <who>, <time>" for the stage that sent it back; an arrow is green when the stage it leaves
  has approved. Below, a table of its items with a column per stage: "✓ Accepted" or
  "✕ Rejected" with who and when, "✓ Passed", "Not yet" or "–". An item with comments has a line under
  it with their count, a rejected one with none *Comment* (story 849), and, once sent back, *Undo change* on a rejected one (story 677; refused while it
  waits, so not offered then). An item's name opens it. Then *Under no workflow*. Above them all,
  *To accept*: what it takes away, its number opening the pages, with *Undo change* on a rejected one sent back.
- **From the command line:** `crombolo workspace status` adds the same, while it waits or once
  sent back: *Approvals* and the request's state, each workflow's stages in order with their
  state and approver (or "n of m approved", "waits for …", who sent it back and why), and each
  item with its mark at each stage; `-o json` has it as `approvals` (`state`, `workflows`,
  `uncovered`), null otherwise.

### What was accepted and rejected (story 667)

An approver's marks (story 666, [workflows](workflows.md)) are kept on the workspace, and shown
where the work is done, to the approver looking round and to whoever works in it.

- **`GET /{key}/marks` answers `review`** once the workspace was sent at least once (null
  before): each change it holds (`kind`, `key`, `name`), the workflows covering it now, and the
  mark standing on it (`mark`, `note`, `by`, `at`, `workflow`, `stage`, `changedSince`), or
  null. A rejection at any stage stands over an acceptance, the latest of each
  (`standingMark`); `changedSince` is the item's version (story 666) differing from the one
  marked. Reading it costs a publish preview, so it is asked only of a workspace with a request
  or a mark (`WorkspaceRequests.review`).
- **Marks carry to the next round.** Nothing is cleared when it is sent back or sent again: an
  accepted item nobody touched stays accepted, and refuses nothing; one edited since shows
  *Changed since* beside its old mark, to the approver too (the Inbox's row and the review bar
  show the old mark beside it, not pressed), and a rejection on it no longer refuses approval.
- **The trees carry the marks** (`item-marks.js`, `treeMarkOf` in `workspace-marked.js`):
  once it was sent, a change shows a tick in a green circle accepted, a cross in a red square
  rejected, and a ring changed and not marked, each with a label a screen reader says
  ("Rejected, changed since in Spring campaign"); *New*, *Moved* and *Deleted* still show
  beside them.
- **Looking round it:** *Look round its site* on the request opens the workspace in the same
  tab at the first item the approver decides. The workspace list answers a waiting workspace
  to whoever decides it, `reviewing: true`, which the switch accepts though they are not in it
  (`choiceFor`); the Management API's workspace scope lets them read it while it waits
  (`WorkspaceScopeOptions.approves`), never change it, and `marks` and `request` are among the
  reads an approver or an administrator may make of a workspace they are not in.
- **The review bar** (`crombolo-review-bar`, `workspace-review-bar.js`, in
  `crombolo-screen-banner` in place of the waiting line): on a page of the approver's
  workflow, its workflow and "N of M marked, K rejected", *Accept*, *Reject*, *Next ›* (the next
  item they decide) and its count of comments, *Reject* opening the panel to say why (story 849); on another workflow's page, that workflow and its
  state; *Back to the request* switches back to Main and opens the request in the Inbox. Its
  marks are the request's (`approvals/workspace/{key}/mark`), so marking there and in the
  request are the same marks.
- **A rejected page shows it above its fields** (`crombolo-rejected-line`), to everyone in the
  workspace but an approver with the bar: *Rejected*, who, in which workflow and when, its count of comments,
  *Changed since*, and *Undo change* (story 677), disabled while it waits. A rejected
  take-down is undone so, as any rejected item is; nothing keeps it published otherwise.
- **The Changes panel's filters:** once it was sent, *All*, *Rejected*, *Accepted* and *Not
  marked* above the list, each with its count; each row with where it is and its workflow, its
  mark and *Changed since*; the chosen item's box above its cards: *Rejected* with who, which
  workflow and when, and *Back to the request* (the request view for whoever works in
  it, the Inbox for an approver), *Accepted* with who, or *Not marked* with its workflow or
  *Under no workflow*. "None." when a filter matches nothing. A file is under no workflow.
- **The sent-back view** offers *Undo change* on each rejected page or media item (story 697:
  under the item's row in its workflow's table).
- **From the command line:** `crombolo workspace status <workspace>` lists each change with its
  mark, workflow, note and *(changed since)*; with `-o json` each change carries `workflows`,
  `mark`, `note`, `by`, `at` and `changedSince`.

### A publish asks no question of an extension's or the site's own (story 786)

Until 0.110.0 an extension or `crombolo.config.ts` could declare `mergeChoices`, a question asked at every
publish, whose answer was recorded on the change (stories 696, 702, 704). It is gone.

- **One left behind** stops nothing: it is ignored, and named in the start-up log, `crombolo status`
  (`warnings`) and `crombolo upgrade check` (`retiredSettings` for the config's, `mergeChoices` for each
  extension's). An installed extension's is found in its source (`bundlesWithMergeChoices`).
- **`choices` in a request** from a site of an earlier release is ignored.
- **Answers already recorded** stay in the database, in `content_transfer_run.choices` and
  `workspace_request.choices` (migration 150), for servers of the release before running beside this one.
  Nothing reads or writes them. A workspace sent with some is approved and published as any other.

## A new owner when rights are taken away (story 682)

A change that takes someone's rights away must not leave their open workspaces with an owner
who could no longer finish them. When an administrator saves a user's groups, a group's
permissions, sections, start pages or languages, removes people from a group, deletes a group
or disables someone, every open workspace each person it touches owns is checked:

- **Stranded:** a workspace is stranded when the change gives it a refusal it did not have
  (the 665 checks, `mergeRefusals` with what its workflows approve, and `fileRefusals`), or
  its owner can no longer sign in. When any of a person's are, all their open workspaces
  are listed.
- **Asked, not left:** the change is refused (409 `NeedsNewOwner`, each owner with their
  workspaces, each `open`, `waiting` or `sent-back`, and `candidates`) until a new owner is
  named for each stranded owner. There is no way to keep the workspaces with their owner;
  not naming one leaves the rights as they were.
- **Who may take them:** someone who can sign in and could make every change in all of that
  owner's workspaces, checked by the same refusals; an administrator always can. Not API
  users, nor another stranded owner.
- **Together:** the change is made in a transaction, the people's rights read inside it, and,
  with a new owner, each workspace is handed over in the same transaction. Sign-outs, the
  page-permission cache and a declared group's file wait until it commits.
- **A waiting workspace:** its request's sender becomes the new owner too, so its last
  approval checks and publishes as them. The old owner is not kept as a member.
- **Told and audited:** each handover is written to the audit log (`Reassign` on the
  workspace, "Reassigned from … to …") and to `workspace_handover` (migration 144), which the
  new owner's Inbox lists as a *Workspaces* item until they mark it read.
- **From outside:** sign-in sync and a directory (`users.managedBy`, `groups.managedBy`) are
  not asked; the last approval's check (story 665) still sends back a request its sender can
  no longer make.
- **Over HTTP:** the Management API takes `Crombolo-New-Owner`, either one person (key,
  e-mail address or username) for everyone, or `owner=person` pairs separated by commas;
  a person refused answers 409 `NewOwnerRefused`. The remote protocol's `PATCH users/{key}`
  and `PATCH user-groups/{alias}` take `newOwner` in the body and answer 409
  `needs-new-owner` or `new-owner-refused`. `packages/server/src/workspace-handover.ts`
  does the checking and handing over; `createUserPorts` (`adapters/users.ts`) wraps each
  change in it.
- **In the back office** (design board artboard 21): the save is refused and a dialog asks,
  for each owner, *<owner>'s workspaces need a new owner*, listing each workspace and its
  state, with *New owner* (*Search people*, matching name or e-mail address among those who
  could take them), *Cancel* and *Reassign workspaces*, which sends the same save again
  naming them (`handover-prompt.js`, a response interceptor as 669's).
- **From the command line:** `crombolo users update`, `users disable`, `users groups update`
  and `users groups remove` refuse, listing the workspaces and who could take them, unless
  given `--new-owner <user>`, who takes all of them.

## Upgrading from an own workspace (story 670)

A person's own unnamed workspace, which `CROMBOLO_WORKSPACES_REQUIRED` once put every edit
in, is gone, and with it the setting, the one-page publish from it and the `mine` header
value (now an unknown workspace). Migration 147 (`NameOwnWorkspaces`) makes each one
holding changes a named workspace of its person's, "<Name>'s changes, <date>", the date of
the upgrade (e.g. "Priya Nair's changes, 19 Dec 2026"), still theirs and open, so it is
published or discarded as any other; an empty one is removed. Holding changes means a page,
media or Library item, a pending trash or schedule, a translation job or approval request,
or a file changed from the copy it took. A site still setting `CROMBOLO_WORKSPACES_REQUIRED`
(or `workspacesRequired` in `crombolo.config.ts`) starts, warns at start-up, and `crombolo
upgrade check` names it. Comments written while
working in one were Main's and stay so.

## Drafts moved at the upgrade (story 1121)

A draft in Main is what was saved over an item that is live and not published: a name, a shared value or a language's own. From 0.118.0 work goes on in a workspace, so each
person's drafts are moved into one of their own, *Priya Nair's drafts, 5 Jan 2027*, and Main is left with what is live. `settleMain` (`packages/server/src/main-settled.ts`) does it.

- **When.** At the end of `crombolo upgrade`, and each minute on a server that runs the jobs, until a run finds none left. While a server on an older release is seen it waits, since that one can still save a draft in Main. A new site made from a file of an earlier release has its
  drafts moved as it is made.
- **Whose.** Whoever last saved the item has the whole of its draft, though others wrote in it before. Those of someone deleted or disabled, of an API client and of the site itself go into *Drafts of people who have left*, which the longest-standing administrator owns and
  *Administrators* share. Its list of changes says whose each was. `workspace.moved_from_main` keeps this, with who has been told (migration 184, `AddMovedFromMain`).
- **One item at a time,** each in a transaction under the content lock, where it is looked at again. So a move stopped halfway goes on at the next run, and two servers move each draft once. Before it commits, what is live is compared with what was, and the workspace's copy with the draft.
  An item where either differs is left as it was, is named with the reason, and is tried again.
- **What Main gets** is a new version with what is live, dated as the live one was. No webhook, no redirect and no check of its fields: nothing live changes. The saves stay in its history. A language that was never live keeps what it has.
- **A workspace open over the draft** is moved onto that version, and has no conflict because of it. One scheduled or approved that had agreed to publish the draft with it is given the draft's values, and stays scheduled or approved.
- **Left in Main:** what is not live, as a page never published or taken down has one version; and what is in the recycle bin.
- **Told once,** at their next sign-in: *Your drafts have moved*, with *Open* beside each workspace (`GET` and `POST workspaces/moved`).

`crombolo upgrade check` and `crombolo upgrade --plan` say how many drafts move and into how many workspaces (`drafts` in their JSON), and `crombolo upgrade` says what it moved and what it left.

## Times moved at the upgrade (story 1122)

A page and a Library item had times of their own, to publish and to unpublish, in `content_schedule`. They have none since: a workspace or a change is what is scheduled. `settleMain`, beside the
drafts above and item by item in the same transactions, makes of each time waiting a change with no workspace, scheduled for it (`packages/server/src/times-settled.ts`).

- **To publish:** the change is named after the item and holds its draft, or brings it back where it is down. That draft goes with the time and into nobody's workspace.
- **To unpublish:** the change takes the item down. Its draft goes where drafts go.
- **Both:** on an item that is down, one change with a time to unpublish ([Until a time](#until-a-time-story-1117)). On one that is live, a second change, "Offers, until", takes it down.
- **Languages** with different times get a change each. A time that would do nothing, such as one to publish what is live with no draft, makes no change.
- **By whom:** whoever set the time, where the change that carried it or the audit log says, and otherwise whoever last saved the item. Where they have left, an administrator owns it and it says that it can't be published until somebody takes it over.
- **Asks nothing as it is made.** What is in its way, a person who may no longer publish or another scheduled workspace with the same page, is found by the timer's next look and told as for any other.
- **A workflow doesn't stop it** at that time, as it didn't stop the time it was. Given another time or made a workspace, it is sent as any other is.
- **Passed already:** the timer's rule. Up to an hour late it is published. After that it is *Not published*, and says so.
- **No change can be made** of an item in the recycle bin, or of one that lacks what it needs to go live. The time is taken off, and whoever set it, or the administrators, get a notice in their Inbox.
- **In an open workspace** a time set on a page before 0.111.0, or staged with a change, is taken off, and the workspace's owner is told the page and the time. One already approved or scheduled is asked about again. Nothing goes live by it.
- **Told once,** in the same dialog as the drafts, *Your scheduled pages have moved* where only times did.

`crombolo upgrade check` and `crombolo upgrade --plan` say how many times become scheduled changes, and name each that is taken off with its workspace. `content_schedule` and `workspace_schedule` stay,
empty, for a server of 0.117.0 beside this one. What it writes there is moved once it has gone.

### Main takes changes only from a workspace

Main changes when a workspace, or a [change with no workspace](changes.md#a-change-with-no-workspace-story-1148), is published. Every direct write to
Main of a page, a blueprint, media, a Library item, a file of types and code or a settings value is refused, administrators included, from the back
office, the Management API, the plugin's routes, the remote protocol, API clients and the command line: *Main takes changes only from a workspace: make
this change in one.* The command line takes `--workspace <name>` and an API client the `Crombolo-Workspace` header. A workspace is published by whoever
holds each change's permissions (story 650): directly where no workflow covers it, by approval where one does. How it is enforced is in
[`workflows.md`](workflows.md#main-takes-changes-only-from-a-workspace).

This was a setting, `CROMBOLO_MAIN_WORKSPACE_ONLY` (`mainWorkspaceOnly`), off by default, until 0.118.0 (story 1119). A site that still has it starts, and is told
once that it is no longer read.

#### What may write to Main

| What | | |
| --- | --- | --- |
| A workspace or a change published | Yes | The one way |
| A page, media, a Library item, a type, a template, a stylesheet, a script, a settings value | No | By anyone, by any route |
| A blueprint made, changed or deleted | No | |
| The folders of the Library and of blueprints, of types and of files; a type moved in its tree | Yes | No workspace holds them. A Library folder deleted with items in it is a change (story `1273`) |
| Member types, and *Settings → Schema*, *Import* | Yes | With a reason where a workflow covers them |
| Languages | Yes | Until story `946`, 0.120.0 |
| The dictionary | Yes | Until story `918`, 0.120.0 |
| Hostnames, notifications, webhooks, workflows, users and groups | Yes | The site's own |
| A redirect the site recorded as a page moved, deleted | Yes | The site's own. One added by hand is a settings value |
| *Restore* in the recycle bin | No | A change with no workspace, published ([changes.md](changes.md#restoring-is-a-change-story-1151)) |
| *Delete permanently* and *Empty* in the recycle bin | Yes | At once |
| A new site's first content; the site's own files, read from disk or pushed as code | Yes | |
| Everything on a site replaced: `crombolo push`, and an import or a deploy that replaces | Yes | Until story `1222` |
| Any other import, `site apply`, `site deploy` and `start --bundle` on a site that has content | No | Staged as a change. A deploy publishes its own |
| A change applied on a site whose content is locked | Yes | Applying it is the publish |
| An extension installed, upgraded or removed | Yes | What it makes |
| The site's own code, by `site().content` with no workspace | Yes | But for `update` of a live page, which is refused ([rendering.md](rendering.md)) |
| An extension acting by itself, in a job, an event or a visitor's request | Yes | Pages it makes, publishes, takes down and deletes, and media it adds and deletes ([extensions.md](extensions.md)) |
| The site by itself: jobs, a shop's pages, translations, what leaves the recycle bin after a time | Yes | Nobody asks |
| `crombolo site revert` of an import | Yes | |
| The revert of a change | No | A change with no workspace ([changes.md](changes.md#reverting)) |
| The revert of a change with something no workspace holds, such as a member type | Yes | At once, all of it, by an administrator |

`tests/writers-to-main.test.ts` holds each route to this. `writtenToMain` (`import-to-main.ts`) decides it for an import.

### One request for each publishing action (story 785)

`POST <backoffice>/crombolo/api/publishing/{action}`, and `publishing/{action}` on the remote
protocol, with `save-draft`, `publish`, `unpublish`, `bring-back` or `workspace` (`publishing.ts`, beside
the workspace routes). `@crombolo/crombolo/publishing` uses it. On the remote
protocol CI is refused each but `workspace` (story `831`).

- **The work goes into a workspace:** the caller's (`Crombolo-Workspace`), or `into` on a draft, by
  `key` or a new one by `name`. A page is not published there (story `793`): `workspace` publishes
  all of it. With no workspace named each is refused, *Main takes changes only from a workspace:
  make this change in one.* (story `1119`). What a workflow covers is sent for approval by
  `workspace`, with `note`, unless `send` is false; `withoutApproval` is an administrator's reason,
  checked as story 672's is, and refused for anyone else, without a reason, or where the site has it
  off.
- **The body:** `page` (none for a new one, whose `values.id` is its key), `values` (the
  Management API's model of a page, languages and uploads included, and for a new page started from one, `blueprint: { id }`, whose rule on who may see it the page keeps), `cultures`, `below`,
  `into`, `workspace` for `publish`, `send`, `note`,
  `withoutApproval`, `dryRun` and `asChange` ([Main in the back office](#main-in-the-back-office-story-1114)).
- **A time for a page** (`publishAt`, `unpublishAt` or `schedules`, or the action `schedule` there was before 0.118.0) is refused with a `409`, *A page has no time of its own.
  Schedule the workspace.*, and nothing is published (story `1122`). `workspace` takes `publishAt`
  (story `788`) and answers `scheduled` with `at`; a site before 0.111.0 refuses it, publishing nothing.
- **The answer is `200`** for every outcome: `done` (`route`, `pages`, `workspace`, `changeId`,
  `takes`, `warnings`), `sent` and `needs-approval` (`workflow`, `workspace`), or `refused`
  (`reasons`, `stage`, `kind`, `blocked`, `keptIn`). A refusal before anything was saved discards
  the workspace it opened; one at the publish keeps it and names it in `keptIn`. A workspace left
  holding nothing is always discarded, a request cut off halfway included.
- **A dry run** checks each rule and says what would be done and taken, opening, writing and
  auditing nothing.
- **Audited as the buttons are:** the workspace opened, each write in it, the publish and
  `Crombolo.WorkspacePublished`; the request itself writes no entry of its own. From the back office
  each carries the source `request` and the person's address, as the Management API's writes do.
  Through the remote protocol, which a command line before 0.118.0 asks, the workspace opened and
  each write carry the source `cli`, and the publish and a discard `request`.
- **Nothing gets round a rule:** `tests/publishing.test.ts` holds each, a person without the
  permission, a page a workflow covers, a conflict, a page asked of Main, content
  locked, and an administrator's and an editor's rights.

An extension's routes and screens (story 459) are sent the tab's workspace too, and what
they write through `api` lands there, in the person's rights; one naming none lands in
Main. What an extension's install, upgrade or
remove makes (its root, the pages and types it ships) is written in Main, as the one
exception to a locked site ([`bundles.md`](bundles.md), "An extension's root").

## Its life as events (story 400)

A workspace raises a webhook event as it is opened, published, discarded, or comes into
conflict with Main ([`webhooks.md`](webhooks.md)), each written to the outbox in the
transaction that does it, so a host follows workspaces without polling the list.

- **Every workspace raises them.**
  A dry run of a change, staged and set aside again, raises nothing.
- **A conflict is found as Main is written.** A write of a page, media or Library item
  asks each open workspace holding it how its publish would go for that item now; a write
  of a definition or another of the site's files is checked once the request that wrote
  it ends, when the file is in place, and a publish's files once they land. A conflict not
  raised before raises `Crombolo.WorkspaceConflicted`, naming the item.
- **Once until settled:** the items raised are kept (`workspace_conflict_raised`,
  migration 093). Answering a page's conflict, resolving a file, updating from Main, or
  a later write that publishes cleanly lets it be raised again; publishing or discarding the
  workspace drops them.
- **What it costs:** a write no open workspace holds costs a query; one a workspace holds
  costs that workspace's publish plan.
- **What writes Main directly,** as `push` and a sync of files on disk do, raises no conflicts: it is checked at the
  next write through the server.

## Known gaps

- Finding pages by their facts, and the list view, read Main's. Search in the back office leaves out what the workspace deleted and finds what it made
  (story `1011`), but looks for a changed page by the name it has in Main.
- A workspace's own version older than an *Update from Main* (story 679) is read over the
  workspace's current base, so what it rolls back to carries Main's changes the update took in.
- Site search on a workspace's site reads Main's index.
- A preview window already open for the page is brought forward by Umbraco's client rather than
  asked for again (story 721), so it keeps the workspace, or Main, it was opened for until it is
  closed. Preview in the site's app (story 053) reads Main's drafts.

## Linked to its copy on another site (story 730)

A workspace pushed to another site, or pulled from one, is linked to its copy there. Every
push and pull after the first updates the one workspace at the other end, so work goes back
and forth as one piece and publishes once. Nothing a push or a pull does publishes.

- **One link.** A workspace is linked to one workspace on one other site. Each end keeps a
  `linked_workspace` row (migration 157): the other site's name, the address and environment a
  profile reaches it by, the workspace's key and name there, what the two last agreed, what is
  left to settle, and how many changes the other end had that this one lacked. It is held by
  key, so either end is renamed freely. A site in a folder tells a hosted one its name and never
  its path, so from the hosted end the link is shown and cannot be followed without naming the
  site.
- **What the two last agreed** (`agreed`) is each file and each page's field as the two ends
  last exchanged it, beside each one's own base with Main. `linked-state.ts` reads each end's
  changes as such a state and compares three ways (`threeWay`'s rules, a file by `mergeFile`, a
  type as a type, blocks by language): what only the sender changed is taken; what both changed
  alike is agreed; what only the receiver changed waits for the next trip the other way; what
  both changed differently is a conflict. A change undone at one end is undone at the other, and a
  page made, moved, deleted, published or given a rule of who may see it is compared as a field is.
- **Who may see a page that is deleted** is agreed beside its deletion (story `1375`), so it goes along
  whichever was pushed first. Changed at both ends, each keeps its own, and every exchange says so until they are
  the same. Where the deletion waits for an answer, so does this.
- **Taking it is staging it.** What is taken is staged into the linked workspace by the same
  staging as any change ([changes](changes.md#between-sites)), so an item new to it still goes
  three ways against Main there, its types and extensions are checked, and its media is held
  with the workspace until its publish (story `659`). It is taken whether the workspace is still
  locked or has been opened to work in, and stays as it was.
- **Nothing is saved between** (story `999`). What this end holds is read, compared and written under the locks a
  publish takes, so a file or page saved as a push arrives is either among what it is compared with, or is
  saved over what came. Of two exchanges at once the later finds the link moved and is refused, to be tried again;
  of two first pushes, the later is refused for the workspace's name. Of two that crossed, each end keeps what it
  agreed itself, and the next exchange brings them level. Settling a conflict with the other end holds the same locks.
- **Whoever pushes or pulls may open all of it** (story 902), at both ends: a workspace is never sent in part.
- **A conflict is settled where it arrived,** in the workspace's own conflicts, beside those with
  Main and named for the other site: `GET /{key}/publish` lists it under `linked`, the publish view
  asks which to keep, and `workspace conflicts` names it `linked:<item>` for `workspace resolve`.
  A file may be settled by a text too. Until then the workspace does not publish, and that item is
  neither sent nor brought. This end's kept is what the other takes next.
- **Waiting for approval, it takes nothing.** The push is refused (409) naming who sent it. The
  sender withdraws it (`crombolo workspace withdraw`); for anyone else it is taken once it is
  withdrawn or decided. It can still be pulled from.
- **Once either end is published or discarded the link ends.** That end's row stays, marked `ended`
  and without its content, until the next push or pull from the other says so and removes both.
  The other end keeps its work. What was published there comes into Main here with `workspace pull
  --from`: a linked workspace publishes under its own key and records nothing of the other's as
  held, so neither is ever skipped as held. Pushed again with `--to`, it opens a new one.
- **An exchange cut short is caught up with.** The two ends count their exchanges (`revision`);
  the next push or pull first brings the one behind level with the other.
- **What each side lacks.** `GET /{key}/link` counts what this end changed since the two agreed
  (`toSend`) as it is now, and what the other end has that this one lacks (`toBring`) as the last
  push or pull left it, since a site has no sign-in to the other to ask with. The back office's
  "Linked to" shows these. `workspace list` and `workspace status` ask the other end too, where a
  profile here reaches it.
- **A push to another site** (`--to` naming one it is not linked to) sends a copy as story `729`'s
  push does, with its refusals: under the workspace's own name, with its own text of anything
  unsettled, and not linked. The link and what the two agreed stay as they were, whatever the
  workspace at the linked end waits for, and the next push with no `--to` goes to the link. The
  command says so with and without `--yes`. A pull from another site is refused.
- **Rights are staging's:** *Apply changes* there (and *Install code* for code), and a member of
  that workspace; a site whose Main takes only publishes is no different.
- **Not carried,** as a push never has: a reorder of pages Main holds. A move of a page Main holds is, since this story.
- **A workspace there linked elsewhere already** is still pulled, as a copy of its own that is
  not linked, and the command says so.

### Started from another site's Main (story 732)

`crombolo workspace open <name> --from <site>` starts a piece of work from what the team has, in
one command. With `--yes`, in this order:

1. **It asks first.** A name an open workspace has at either site, whatever its case, no right to
   stage changes there (*Apply changes*, `CROMBOLO_REMOTE_ACCESS` at `content`), or a site there
   that links no workspaces (`workspace-links`) refuses it, with nothing brought or opened. The
   site there is asked with `PUT changes?check=true` and an empty change of that name.
2. **It brings this site level,** as `workspace pull --from` does: the changes published there that
   this site lacks, in order (`support/bring-changes.ts`, which both use). A conflict stops it
   with exit code 22: the change is left in a workspace here to settle, named in the answer, and
   nothing is opened. What came before it stays.
3. **It opens the two:** the workspace here, and an empty one of the same name there, open to
   work in, linked by the first exchange a push makes (`support/open-from.ts`). `push` and `pull`
   then need no `--to` or `--from`.

Should the last step fail, whichever of the two was made is discarded with its link, and the
command says how many changes were brought and that the workspace was not opened. What it cannot
discard, as when the other site has gone away, it names, with the command to finish. A copy left
there is linked to a workspace that is gone, so its next push or pull ends the link.

Without `--yes` it asks the same, lists what would be brought, and changes nothing. `open` without
`--from` opens a workspace here and asks no other site.

## Which workspace a command works in (story 1120)

A command that changes something a workspace can hold makes the change in a workspace, and `crombolo workspace publish` publishes it.
`packages/cli/src/support/workspace-name.ts` answers which, for every command:

| It names | A change | A read |
| --- | --- | --- |
| `--workspace <name>` | goes there | reads there |
| nothing, and `CROMBOLO_WORKSPACE` is set | goes there | reads there |
| neither | is refused, with the line to write instead | reads Main |
| `main` | is refused | reads Main, whatever `CROMBOLO_WORKSPACE` says |

- **It says where.** The output names the workspace, and where the name came from when that is `CROMBOLO_WORKSPACE`: on the error
  stream with `-o json`. Only the command line reads that variable. The server never does.
- **A Library folder needs none** (story `1273`): `crombolo content delete library:/<folder>`, with no workspace named, deletes it
  with what is in it, as a change of its own ([Deleting a Library folder is a change](changes.md#deleting-a-library-folder-is-a-change-story-1273)).
  With anything but folders among what it names, it is refused as above.
- **`--new`** opens the workspace where no open one has that name, owned by whoever is signed in or else the site's
  administrator. Without it an unknown name is refused, naming the open ones. With it a name there already is used.
- **A change with no workspace** named is refused with `crombolo changes edit <id>`, which makes it a workspace.
- **`content publish`** brings a page back, as `content bring-back` does, and **`content unpublish`** takes one down. Both are live as the
  workspace is published. A page made in the workspace goes live with it, and `content publish` says so.
- **`workspace` commands that take one name** use `CROMBOLO_WORKSPACE` where none is given, but for `discard`. Those that take a page or a
  second workspace too (`comment`, `copy`, `render`, `rename`, `resolve`, `share`, `undo`, `unshare`, `update`) need it written, and
  `changes` commands always need the change.
- **An import** with no workspace named is a change with no workspace ([content transfer](content-transfer.md#what-a-workflow-covers-story-695)).
- **What takes no workspace** changes what no workspace holds, or was left as it was: the dictionary (story `918`), languages, domains,
  members, users, workflows, member types, extensions, `types sync`, the recycle bin (story `1151`), `push` and `pull` (story `1119`).
- **Lists and searches** (`content find`, `media list`, `media find`, `components list`, `assets list`, `types list`, `synonyms list`) go
  by the rule for a read. Each finds what it would find in Main once the workspace was published, in the same order, and `content find`
  gives a page's state as the workspace has it. `heldIn` (`packages/data/src/workspace-held.ts`) reads what the workspace has otherwise
  than Main: what it changed, made, moved, sorted or deleted, and what is below what it moved. The statement leaves those out of Main's
  and the filters are asked of them apart, in the same words, then `pageTogether` puts both in the database's own order. The search
  index holds Main's words alone, so a workspace's own are read from their values.
- **`components list` and `assets list`** ask for no sign-in, but with a workspace named they need the one the site's other commands do.
- **`content comment` and `content history keep`** act in the workspace named, or in Main with none, as each acts on
  what is in Main already.
- **On a hosted site** each needs the capability `workspace-new` for `--new` and for what works in a workspace since 0.118.0. An older
  one is told apart before anything is sent.
- **What has gone:** a command that published by itself is refused with what to write instead (`support/gone-flags.ts`).
  `tests/old-publish-flags.test.ts` keeps them out of the guides, the templates and the scripts, and `tests/command-workspace.test.ts`
  holds the rule. `tests/every-change-names-a-workspace.test.ts` goes through every command, and lists each that takes none with why.
- **`types … --no-apply`** changes the folder alone, so it takes no workspace.

## From the command line (story 386)

The `workspace` commands work in a workspace on this folder's site, through the remote
protocol's own routes in the command's process, or with `--profile <site> --env <env>` on a
hosted site's environment: `open` (`--from <site>`, story `732`), `list`, `status`, `discard`, `share`/`unshare` (by email),
`diff` (`--against main|base|<env>`), `sync`, `conflicts`, `resolve`, `undo` (one page or
file put back as Main has it, story `677`), `copy` (story `678`), `update` (Main's changes
brought into one page or file, story `679`), `records` (the person's temporary records,
`--kind`, `--clear`, story `734`), `check` (`--all`),
`errors`, `pages`, `render`, `address`, `public set` and `public remove` (a public file, story `1221`), `code set` and `code remove` (a file of the site's code, story `1259`), `publish` (several names as one, `--dry-run`,
`--accept-lossy`), `send` (`--note`, `--at`, `--accept-lossy`, `--dry-run`) and `withdraw`
(for approval, stories `664`, `665`), `rename` (story `729`), `push --to` and `pull --from`; with `workspaces`, `changes` and `revert`. What is
published is checked together by `changes check --since <change>` (story `406`,
[`changes.md`](changes.md#main-checked-since-a-change-story-406)).

- **`main` names Main** wherever a command takes a workspace (story `447`): `render`,
  `pages`, `check`, `errors`, `diff` and `address` answer for it, and the rest are refused
  with the server's sentence. It says where it acts as `… (main)`.
- **Every command says where it acts** first, `<site> › <env> › workspace <name>` or `… (main)`,
  and its `-o json` carries it as `where`. Nothing asks: `--yes` does what a dry run shows.
- **What is to be accepted** (story `832`): `status` lists each, and `publish --dry-run` those already accepted,
  with the pages it takes something from, the first 20 of them. `toAccept` in `-o json` has the numbers, and the
  pages in `losing`, up to 1,000 (story `842`).
- **Exit codes say why:** 22 conflicts present, 20 a check failed, 23 a lossy change not
  accepted, beside the CLI's usual ones.
- **A profile names a site;** `--env` names the environment, required where it has more than
  one. A profile that still names an environment is refused, saying to add it again.
- **A page the workspace made** is found by its path there, with its types as the workspace has them; a page renamed or moved
  there keeps its Main path until the publish. Whoever is signed in has to be in the workspace, and nobody signed in may use any.
- **A time** (story `788`): `crombolo workspace publish <name> --at <time>`, tried first with `--dry-run`, given
  again for another time; `workspace unschedule <name> --yes`; `workspace list --scheduled`; and `workspace
  status`, which says the time, whose it is and why it can't be published (`goLive` in the JSON). A site on an earlier release
  is refused a time before anything is sent (`workspace-schedules`).
- **Releases** (story `790`): `crombolo release new <name> --add <workspaces>`, `list`, `show`, `rename`, `add`,
  `remove`, `settle`, `publish` (`--at`, `--dry-run`, `--accept scheduled`, `--settle`), `unschedule` and `delete`.
  `--take <workspace>` settles each conflict it is in with its value, or one with `<conflict>=<workspace>`. A release
  that is not ready is refused with exit 22. Without *Releases*, all but `list`, `show`, `add`, `remove` and `settle` are
  refused with exit 4, a dry run too. A site on an earlier release is refused before anything is sent
  (`releases`). `workspace status` and `workspace list` say which release a workspace is in.
- **What is scheduled** (story `791`): `release list` also has the workspaces scheduled on their own (`scheduled` in the
  JSON) and those published so (`publishedWorkspaces`), and is in the order of the *Releases* tab. `workspace list --scheduled` is in that order
  too, and has those the person may not open in `others`, by whose each is.
- **In the way of a scheduled workspace** (story `789`): a publish is refused, exit 8, saying what and
  when; `--accept scheduled` goes ahead. `workspace publish --dry-run` names what it is in the way of
  (`inTheWay`) and, with `--at`, each conflict to settle (`scheduledConflicts`), exit 22; `--settle <conflict>=mine|theirs`, or
  `--settle all=mine`, settles them. `workspace status` says what a scheduled one waits on.
- **`push` never publishes:** it stages the workspace's change on the other site, where it is
  looked at and published, and links the two (story `730`): from then on `push` and `pull` of that
  workspace need no `--to` or `--from`. `push --to` another site sends it a copy that is not
  linked, and `pull --from` another is refused. `pull` brings the changes published there that this site lacks, in
  order, or with a name one of its workspaces, to work on here.
- **A pushed workspace keeps its name** (story `729`): it opens there under the workspace's
  own name, locked until someone holding *Apply changes* opens it to work in, or open at once
  with `--editable`, for someone holding *Apply changes* (and *Install code* where it carries
  code); anyone else is refused, naming the right, and nothing is staged. A name an open
  workspace already has there is refused, nothing is sent, and the command points at
  `crombolo workspace rename <name> <new-name>`, to rename it here and push again. Without
  `--yes` it says the name it would have there and whether it would land open; `-o json`
  carries `name` and `editable`. A site there that cannot keep the name (no `changes-named`
  in its discovery) is refused before anything is sent, saying it needs upgrading. One that keeps
  it and has no `workspace-links` takes the push as before, and the two are not linked.
- **`rename <workspace> <new-name>`** does what its owner does in the back office: only its
  owner may, and Main's name and a name another open workspace has, whatever its case, are
  refused, in the back office too.
- **A plugin's verb** acts under an environment with `onSite` and `siteFlags` from
  `@crombolo/cli/plugin`.
- **The routes** are the remote protocol's `workspaces` (`workspaces`, `workspaces/{key}/…`,
  the back office's workspace routes for the person), `changes/{id}` and `changes/{id}/revert`
  (`GET` says what it would do, story 833),
  and `PUT changes?check=true`, which says what applying a change would do and changes nothing.

## Main in the back office (story 1114)

What a workspace can hold is read only in Main: pages, blueprints, media, Library items, content,
media and data types, templates, code files, forms, actions, routes, middleware, search and
sharing, synonyms and media permissions. Main is changed by publishing a workspace.

- **The screens.** `main-read-only-guard.js` puts a rule on the item's `readOnlyGuard` while the tab
  is in Main, before the site has answered anything, so nothing is open to typing meanwhile. Fields
  show as text. A type's *Template* and *Source* go by the same place (`filesInMain`, `type-tabs.js`),
  and the plugin's own screens ask `howMainStands()` (`main-read-only.js`).
- **By the keyboard.** The client lays a cover over an editor with no read-only state of its own, which stops the mouse
  alone. `covered-fields.js` stops what would change such a field: typing, pasting, dropping, the arrows. It is left
  readable, by a screen reader too, and passed with Tab (story `1167`).
- **The bar.** *Save* and *Save and preview* have the condition `Crombolo.Condition.InWorkspace`, and
  *Save and publish*, *Schedule* and *Publish* are gone from both places. *Edit in workspace*
  (`crombolo-edit-in-workspace`) makes a workspace named after the item in one click, whatever
  workspaces change the item already, and the tab goes there at the same address (story `1349`).
  Pressed again before it is done, it makes no second one.
- **The arrow beside it** is there once the person has a workspace to work in, and lists *New
  workspace*, which does the same, then under *Existing workspace* those that can still be
  changed: first those that change the item, the person's own before others', each with *Edited* and whose
  it is, as *In workspaces* on the item says it, then the rest
  ([workflows](workflows.md#the-workspaces-offered-for-an-item-stories-716-720-1114)). A long name is
  cut short, and is whole as its tooltip and read out.
- **A new workspace** is named after the item, or *New page* and its like for one being made, and
  renamed beside its name when its owner cares to ([below](#in-the-back-office-story-384)).
  `POST /` with `free: true` adds a number where an open workspace has the name (`freeName`); without
  it a name is taken as given, as before.
- ***Unpublish…* and *Publish…* (story 1118)** are left of it on a page: the first where the page is
  live, the second where it is down, both where some languages are live and some down. The page's menu
  in the tree has the same in place of Umbraco's *Unpublish* (`made-for-page.js`,
  `made-for-page-model.js`).
  - Each makes a change with no workspace, named after the page, by one request:
    `publishing/unpublish` or `publishing/bring-back` with `asChange: true`. It is done as in a
    workspace, with the same checks. Refused, nothing is left. The answer has `change`, its key and
    name, and Main is as it was until the change is published from its page, which opens.
  - A page in several languages asks which first, with Umbraco's dialogs.
  - `GET /in-main?page=<key>&page=<key>`, a hundred at most, says of each page the reader may open
    whether it is `live`, in which of the languages they work in, what they `may` do, by their own
    right to it, and what it `asks` of them: true of an act for whoever may change the page and lacks
    the right. A tree's rows are asked for together (`main-standing.js`).
  - **Someone who may change the page and not publish it (story 1211)** has *Request to unpublish…* and
    *Request to publish…* in their place, with a workflow or without. A press makes the same change,
    which they request ([above](#request-to-publish-story-1138)) or, where a workflow covers it, send
    for approval. With `asChange` alone, taking the page down or bringing it back needs *Update* and
    not *Unpublish* or *Publish*; publishing the change needs them as before. In a workspace
    and in Main the act is refused as it was. Someone who may not change the page has neither.
- **The trees and lists.** Copying, moving, sorting, deleting, unpublishing several, renaming a file, putting
  back a version, and setting who may see a page ask the same before anything is sent
  (`main-ask.js`), and the request goes to the workspace chosen. What is asked for together is asked
  once. The tab follows once the last is answered; *Cancel* sends nothing, and a workspace made for
  a change that was refused is discarded. Making an item asks before its screen opens. Which requests
  these are is held to `WORKSPACE_OPERATIONS` by `tests/main-ask.test.ts`.
- **Somebody who may not work in a workspace** sees the item with no button, and is told so where a
  tree's own menu is used.
- **Changed in Main as before:** what [Which place takes what](#which-place-takes-what-story-906)
  gives Main alone, languages, the dictionary's own screens until story 918, turning middleware off
  and on, and restoring, deleting for good and emptying in the recycle bin.
- **A site that takes its content by change** keeps its own line, has no *Edit in workspace*, and
  changes its settings in Main as it did.
- **An extension's own screen** isn't closed by the rule. A write it sends through the back office's
  client is asked about as the trees' are.

## In the back office (story 384)

- **The strip under Content is what a workspace holds** (story 419): Pages, Components, Media,
  Library and Translation, in the workspace's colour while one is open. The Inbox,
  Members, Users and Settings are outside it, and show no workspace. Nor does the live side
  (story 545), where no request carries a workspace.
- **The switch at the head of Content** (`workspace-switch.js`, first in the strip of
  `content-strip.js`): where this tab is, Main or a workspace in its colour (from its key,
  `colourOf`), and from there: switch (in place, story 553: the open section opens again in
  that workspace, with no reload, after an editor with unsaved changes asks), New
  workspace, Changes, Publish (for who may publish, with the count), Share, Open at
  its address, and All workspaces, open and published. The choice is kept per tab in
  `sessionStorage` and sent as `Crombolo-Workspace` with every Management API call
  (`workspaces.js`). Outside Content nothing
  is in a workspace; someone who may not work in one sees none of this.
- **Who sees a workspace, its owner's choice** (migration 090): its members and
  administrators, or everyone who may edit as well (listed, read, checked and opened, changed
  only by its members). The back office words the two "Admins" and "Admins and Editors". It
  is chosen as the workspace opens and later, by `POST /` and `PATCH /{key}`
  `{ visibility }`.
- **Shared with user groups (story 451).** A workspace is shared with one or more user
  groups as well as people. The group is stored, not its people, so access follows its
  membership: someone added to the group later is in the workspace, and someone removed
  from it is not. Everyone in a group it is shared with is a member, as a person it is
  shared with is: it is in their list, the switch and its tree marks, and they enter and
  change it. Only its owner shares and unshares; each is audited as `Share` and `Unshare`,
  naming the group. Discarding the workspace, or deleting the group, removes its rows.
  `GET /share-options` answers who may be chosen to anyone who may use workspaces, so an
  owner without the Users section can still choose.
- **An item lists what changes it (stories 384, 784, 1118).** A page, media item or Library item has
  *In workspaces* at the top of its screen (`in-workspaces.js`, drawn by `screen-banner.js`): each
  workspace, and each change with no workspace, that changes it, however long ago. A row has its
  name, what it does to the item and who has it, a tag for how it stands, its time where it has one,
  and *Open*, which puts the tab in the workspace or shows the change's page. The person's own are
  first. In a workspace, the one the tab is in is left out. With nothing to list it isn't there.
  - **One read.** `GET /touched/{item}` answers `mine`, the workspaces the person is in, `items`,
    other people's, and `changes`, those with no workspace. Each has `owner`, `does` (one of
    `change-does.ts`'s: edited, brought back, moved, unpublished, deleted), `state`, `stands`,
    `goLive` where it has a time, and `at`. `mine` has `owned` and `workspace`; `items` has
    `workspace` only where the reader may open it; `changes` has `mine`, and `change` only for who
    may act on it. `at` is when it last changed the item, or for one only taken down or brought back
    there, when the workspace was opened. *Info* and the list share one request
    (`draftsOf`, kept five seconds or until something is changed).
  - **Who is told what.** Someone else's workspace is named, and linked, only where the reader may
    open it: shown to every editor, or to an administrator. Any other says whose it is, what it does
    and its time, in the back office, the API and the command line alike. Only open ones are read.
  - **Several drafts are allowed.** Two drafts of a page publish as any two workspaces do, the
    second shown the conflict.
  - **From the command line**, `crombolo workspace list --page <page>`, by key or path, says the
    same, here and with `--profile`, as `mine`, `others` and `changes` with `-o json`. A path is
    resolved by the route itself (`GET /touched/Home/Visit`).
- **What a workspace is for** (migration 099): a description beside its name, said as it
  opens (`POST /` `{ name, description }`) and changed by its owner (`PATCH /{key}`
  `{ description }`, empty to clear it), answered with it.
- **At the end of the Content menu** (stories 428 and 1115), on Pages, Components, Media, Library and
  Translation: the switch, with the workspace's colour as a dot beside its name, then *Rename this
  workspace* for its owner, then how many changes it holds, or *No changes yet*, and its one button, then icons with their words as tooltips: New workspace, Share and
  Delete, the last two off in Main and saying why. The strip itself keeps the back office's own
  colour. The switch's list holds Main in a section of its own, then the workspaces, then what to do
  with the one the tab is in; a press outside it closes it.
  - **Renaming** (`crombolo-workspace-rename`, story `1349`) puts a field where all of this is. Enter or *Rename* renames
    the workspace, Escape or *Cancel* leaves it. A name that is taken or empty is refused below the
    field, in the server's words. Nobody but the owner has the button. The workspace's own page has its title to type over as before.
  - **The button** (`besideName`, `workspace-request-model.js`) is *Publish*, with *Publish…* and
    *Schedule…* beneath it, or *Send for approval* where a workflow covers the workspace. Each leads
    to its *Scheduling*, *Schedule…* with *At a time* chosen (`&when=time`). It is off, saying why,
    for someone who may not publish the workspace. Main and an empty workspace have none.
  - **While it waits** the name is followed by *Scheduled* and its time, or *Waiting for approval*,
    and there is no button. Its time is changed or taken away in *Scheduling*. One not published at
    its time has *Publish* again.
- **The message after a save** in a workspace, of any kind, is one: "Saved to <workspace>", with
  *Publish…*, or *Send for approval* where a workflow covers the workspace, which leads to its
  *Scheduling* (`saved-in.js`). A save that fails says why, and nothing
  else.
- **Workspaces, the last place in the menu** (`section/content/workspaces`): the
  sidebar lists Main and every workspace the person can see, the one the tab is in marked
  (`workspaces-list.js`), and beside it the one chosen (`workspaces-page.js`): its name,
  what it is for, who sees it, all three changed there by its owner, who made it and when,
  who it is shared with, what it is linked to on another site (story 730), and its conflicts; below, as tabs, its changes and the person's
  temporary records (story 734, above); and it is entered, published, shared and deleted from
  there. Choosing a row only shows it. It is a
  section with a layout of its own (`workspaces-section.js`), open to whoever holds Content.
- **A page's bar in a workspace** (story `793`, `workspace-bar.js`): *Save and preview*, then *Save*,
  the main button. A menu before them holds *Unpublish* on a page that will be live, *Bring back* on
  one that will not; a page made there has none. Nothing publishes one page alone (story `1114`). The top of
  the screen says *Not live*, and "Comes down when <workspace> is published" or "Goes live when
  <workspace> is published" (`workspace-live-line.js`).
- **Scheduling** (story `1116`) is the one place a workspace or a release is published or given a time: a section of its own page,
  `crombolo-scheduling` (`workspace-scheduling.js`, its words and states in `workspace-scheduling-model.js`), with no dialog.
  `?workspace=<key>&view=publish` and `view=send` are the page brought to it, and the bar's *Publish*, the lists and an approved
  request lead there. It is given `workspace`, `release` or `published` and takes nothing else from the page it stands on; `done`
  is told what was done.
  - *Publish* says what it does (`publishingDoes`): "3 pages go live, 1 comes down", then which pages come down, stay down or
    wait for their own time, and what else is changed. One that only takes pages down has *Unpublish* there instead.
  - *Now* or *At a time*, with a date, a time and its zone. The button is *Publish*, *Unpublish*, *Schedule* or *Send for approval*.
  - What is in the way is there to be settled: conflicts with Main or with its copy on another site, what must be accepted, each
    ticked, an address nothing will answer among them, what waits for an extension, and what is to know. The button is off until
    it is.
  - Scheduled, it says when and who set it, with *Change times* (*Change time* for a release) and *Unschedule*. One that was
    missed says *Not published* with *Publish now* and *New time*. One whose setter may no longer publish says so, and *Make it
    mine* gives it the same time again as whoever presses it. One published late says when it was due, on the change's page.
  - A workspace in a release says which, as it is published with it. A change from another site has *Apply*, *Reject*, *Reject
    and send back*, on the change's page, which has *Edit in workspace* too.
  - Afterwards the tab shows the change's page, which says what it changed ([changes](changes.md#in-the-back-office-story-1149)).
- **In the way** (story `789`, artboard 44): a change in Main the server refuses for a scheduled workspace is asked about
  and sent again with the answer (`scheduled-prompt.js`, on `fetch` itself, so every screen and
  extension has it): *Publish anyway* or *Save anyway*, asked once for one save. Publishing or scheduling a workspace or a
  release is left to *Scheduling*, which asks *Publish anyway* or *Schedule anyway* there, and settles its conflicts with one
  scheduled before it there, its own value chosen first; *Resolve* on one that can't be published asks again.
- **View all changes** (`view=changes`) has a box for each page, move, delete and file, opened to see each field before, in
  Main, and after, from the workspace, or said in words where a value is more than a line can show.
- **Every tree marks what the workspace holds** (`item-marks.js`, one element in all of
  them): after an item's name, a dot in the workspace's colour where the workspace
  changed it, with a word where more is to be said (New, Moved, Deleted), and a fainter dot
  on an item that only holds a changed one below it. Everything unmarked is as Main has
  it; in Main nothing is marked. The site answers what a
  workspace holds, by the name each tree knows an item by, at `GET /{key}/marks`
  (`workspace-marks.ts`): pages, media and Library items by key, types, forms
  and dictionary items by key, templates by key and files by their path, and in `below`
  the pages above a marked page and the folders above a marked file (`/actions/shop`,
  story 722); `undo` names, for
  each marked page or file, what *Undo change* puts back and the name it asks by (story 677;
  a dictionary item has none, being one line of the dictionary's file). The trees get
  the element from the fork's tree row (`docs/backoffice-hosting.md`), which gives it each
  item's `unique`; the trees of forms and of actions, which the plugin draws, use the same,
  and offer *Undo change* and *Copy to workspace…* in a marked item's menu (story 722 for
  actions, by the module's path, `/actions/cart.ts`).
- **The strip and the switch keep up:** a save through the Management API, or a workspace
  opened, renamed or deleted, is told on `window` (`crombolo:workspaces-changed`), and the
  switch's name, the count and the buttons' state are read again.
- **Back-office code follows it** (story 553): `@crombolo/crombolo/workspace` reads the tab's
  workspace and chooses another through the same switch, and `crombolo:workspace-chosen`
  says each switch ([`extensions.md`](extensions.md), "The person's workspace").
- **What an editor reads of one shown to editors** (story 416): everyone with the Content
  section reads it, its `changes`, `diff`, `publish` preview, `conflicts`, `members`,
  `pages`, `errors` and `files`, runs its `check`, `render`s a page and `open`s its site:
  the same list an administrator who asks is given (`401`). Each is held to their own
  access: a page they may not read in Main is left out, and refused by `render` and
  `open`; a type or code file is shown only to someone with its section. Nothing that
  changes it is theirs. Someone without the Content section is answered as for any
  workspace they are not in.
- **A staged change shown to editors** (story 416): staged with
  `PUT changes?stage=true&visibility=editors`, or set so later by its members, it is read
  by the serving site's editors before it is applied, and stays read-only for everyone.
  Each workspace answers `staged`: whether it holds a change staged from another site.
- **In the trees,** an item the workspace changed carries the `Crombolo.Workspace.Changed`
  flag, drawn as a sign.
- **The Changes panel** lists each page and file the workspace changed, where it is and
  whether it was changed, made here or removed, each with *Undo change* (story 677); a page's
  Info sets its fields against Main's.
- **The publish screen:** what it brings, each conflict with Keep mine and Keep theirs, the
  lossy changes to accept, each number opening the pages it counts (stories `832`, `842`), and where a workflow covers it, that it is sent for approval
  rather than published.

