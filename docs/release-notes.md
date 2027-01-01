# Release notes

What each release changed, newest first, for the people running a site. Each
release's upgrade notes say what an operator must check or do. Story numbers
point at `docs/stories/`.

## Unreleased

### Security

- **A command-line token that was revoked is revoked (1263).** On SQLite, what one person did could be undone without a word when it met another person's trial of a publish, or a publish that was refused. The first had been told it was done. Three of these matter most:
  - a command-line token that was revoked went on working;
  - somebody who had signed out was still signed in, in that browser;
  - an account that was disabled was active again, and its sessions went on.

  What one person asks now waits until the other's work has ended. Both have to happen in the same moment, so a site with few people would seldom meet it; it is likelier where changes are large.
  **Affected:** sites on SQLite, from 0.113.0 to 0.117.1. Sites on Postgres were never affected. No migration and no new command. `docs/architecture.md`, "One queue for SQLite".

  *Upgrading:* on SQLite, look for what should be gone: `crombolo tokens list --user <who>` for command-line tokens, `crombolo users list` for accounts that should be disabled, and `crombolo users sessions <who>` for browsers that should be signed out. Revoke, disable or end them again.
- **A command given another site's folder asks for that site's sign-in, and uses its secret key (1264).** With `--profile`, `--to` or `--from` naming a site folder, `crombolo` read the settings of the folder it was run in. So from a development folder it didn't ask for the sign-in that the other site asks for, and what it kept sealed there was sealed under the wrong `CROMBOLO_SECRET_KEY`. The first is a safeguard that was skipped without a word, for somebody who can already read and write that folder, and not a new power.
  **Affected:** people with more than one site folder on a machine, from 0.66.0 to 0.117.1. No migration and no new command.

  *Upgrading:* such a command may now say that the site needs you signed in: `crombolo login` in that folder. A site that such a command left with a signing key it can't open says so now, with what to run (1267, under *Hosting and upgrades*).

- **A page is deleted only by somebody who may delete every page below it (1250).** Moving a page to the recycle bin, or deleting it, asked *Delete* of that page alone, and the pages below went with it. So an editor could delete pages that they may not delete, or not even open, by deleting the page they are in. *Empty*, a delete from the recycle bin and `crombolo recycle-bin empty` did the same with what was already there. It has been so since 0.3.0. Now:
  - Where a page below isn't theirs to delete, nothing goes, and the refusal says how many there are and names none. It is asked in Main and in a workspace, in the back office, both APIs and `crombolo`, and again when a workspace that deletes a page is published.
  - *Empty* and `recycle-bin empty` leave a page with one below it that the person may not open or delete, and count it as staying (`hidden` with `-o json`).

  **Affected:** sites where a group has permissions set on pages themselves that take *Delete* or *Read* away. Pages deleted so are brought back by an administrator who undoes the change that deleted them. No migration and no new command. `docs/permissions.md`.

  *Upgrading:* an editor may be refused a deletion that went through before. Somebody who may delete every page below it can do it, or the page can be left where it is and the others deleted one by one.

- **Deleting a Library folder with a workspace named no longer deletes it in Main (1120).** `crombolo content delete library:/<folder> --workspace <name>` didn't keep the deletion in the workspace. It moved the folder and everything in it to Main's recycle bin at once, and visitors stopped getting those items soon after, though nothing had been published. Discarding the workspace didn't bring them back. So somebody who may delete in the Library could do it where a workflow covers the Library, or where Main takes changes only from workspaces, though both refuse the same deletion in Main. It has been so since 0.115.0 (tried on 0.117.1, and read from the code before it). A folder with items in it is now refused there.
  **Affected:** sites with Library folders, from 0.115.0 to 0.117.1. The back office and the Management API always refused it. Folders deleted so are in the recycle bin. No migration and no new command.

  *Upgrading:* nothing to do.

- **A page moved in a workspace stays closed to whom it was closed to there, whatever is deleted in Main (1247).** A group can be refused *Read* on a page and so on all below it. Where a workspace had moved another page in below there, and the page it was moved into was then moved to the recycle bin in Main, members of the workspace in that group could open the moved page in the workspace, with its unpublished changes. It has been so since 0.116.0. The refusal now goes on counting.

  **Affected:** sites that use workspaces and have permissions set on pages themselves that take *Read* away. Nothing to do on upgrading.

- **A page copied in a workspace doesn't bring what the workspace had moved out of it (1265).** In a workspace, a page that was moved is open to those who may open it where it was moved to. Copying the page it had been moved out of, with the pages below it, still copied the moved page too, with those below it and their unpublished changes. So a member of the workspace could read in the copy what was closed to them where it is: somebody whose start page doesn't hold the place it was moved to, or whose group is refused *Read* there. It has been so since 0.116.0. The copy now takes the pages the workspace has below, in the workspace's order, and one moved in there comes too: until now it was left out. The same goes for a page the workspace had moved and Main has put in the recycle bin since: what is below it was copied without asking whether the person may open it, and is asked about now.
  **Affected:** sites that use workspaces and have editors with a start page, or permissions set on pages themselves that take *Read* away, in 0.116.0 to 0.117.1. No migration and no new command.

  *Upgrading:* copies made before are not changed. If a workspace held pages that some of its members may not open, look at the copies those members made in it, and those published from it.

- **What a workspace moved or made under a page keeps that page's access once the page is deleted (1272).** A group can be refused *Read* on a page and so on all below it. Where a workspace had moved another page in below there, and Main then deleted the page it was moved into for good, members of the workspace in that group could open the moved page in the workspace, with its unpublished changes. It has been so since 0.116.0. And a page *made* in the workspace under such a page could be opened by them as soon as Main moved that page to the recycle bin; seen on 0.117.1. The refusal now holds until the page is moved again, or its move is undone.

  **Affected:** sites that use workspaces and have permissions set on pages themselves that take *Read* away. Migration `AddKeptPlaces` adds one column. `docs/workspaces.md`.

  *Upgrading:* a page deleted for good before the upgrade kept nothing, so what was moved or made under it stays open as it is now. `crombolo workspace publish <workspace> --dry-run` names each such page: “where it was moved to is no longer in Main”. A page made under one is named as having lost its place. Move each to where it should be, or undo its move.

- **Publishing or unpublishing with the pages below doesn't name a page the person may not open (1272).** Somebody allowed to publish or unpublish a page, and refused *Read* on it, was given its name when they did so to a page above it. So it was in the back office since 0.111.0, and with `crombolo content unpublish --descendants` since 0.115.0. It is done as before, and the answer says *A page you may not open*. No migration.

  **Affected:** sites with permissions set on pages themselves that take *Read* away and leave *Publish* or *Unpublish*. Nothing has to be done when upgrading.

- **A picker doesn't name what is outside a person's start folders (1274).** Somebody signed in to the back office who asked for a page, a media item or a Library item by its id was told its name and type, what it is under, its address, and the address of a media item's file and picture, whatever their start folders. So a link in a page they edit told them of what they may not open. Nothing else of what is on an item was given, and nobody could change one. It has been so since 0.3.0, the first release, by the code, and was seen on 0.117.1. The picker now says *A page you may not open*, or *An item you may not open* for media and the Library, and the link is kept.
  A file set to be seen in the back office only was not opened by this: its address was given, and asking for it was refused.

  **Affected:** sites that give editors start folders. No migration and no new command. `docs/permissions.md`.

  *Upgrading:* where a picker is set to *Ignore user start nodes*, the names of the kind it picks are still given to everybody signed in, as the picker shows them already. Turn the setting off to end that. A script that signs in as a user with start folders gets the same words in place of a name.

- **What a published change says it touched is only what its reader may open (1147).** The summary of a change gave the names and ids of all the pages, media and Library items it touched to anyone with the *Content* section, those outside their start folder or closed to them included. So did
  `GET changes/{id}` of the remote protocol, for a client with *Pull*, and the reasons given to somebody who may not undo a change. Nothing of what is on an item was shown, and nobody could change one. Items the reader may not open are now left out, and only the count has them.
  **Affected:** sites where some editors may open only part of the content. No migration and no new command. `docs/permissions.md`.

  *Upgrading:* nothing to do.

- **Who may see a media item is kept when a site file is staged as a change (1222).** Since 0.74.0, a site file made into a change left out who may see each media item, so a new one could go live as open as its folder. That is staging a site (`changes/from-site`) and, since 0.106.0, an import that became a change because a workflow covered it or Main takes changes only from a workspace. From 0.101.0 the answer named it among what was left out; before that nothing said so. An item already on the site kept what it had. It is now in the change, goes live with it and is undone with it.
  **Affected:** sites that staged a site file holding media with permissions of its own. `crombolo push`, and an import written straight to Main, always kept them. No migration and no new command. `docs/changes.md`.

  *Upgrading:* what was published before the upgrade is not changed. Look at media that came with a staged site file and is in a folder anyone can see. No command lists it: `crombolo changes` lists the changes, `crombolo changes <id> -o json` what one holds, and `crombolo media access show <item>` who may see an item. `crombolo media access set <item> --back-office-only` closes one.

- **Media a workspace publishes is for who its folder says (1225).** A media folder can say who may see and change new files in it. A file uploaded straight into the folder got that setting; a file made in a workspace and published into it did not, and was open to whoever the folder itself is open to, which can be more people, visitors among them. It gets the setting now, as it is published. Two things beside it: somebody with only a workspace's share link is no longer served a file not yet published that its folder would close to the public; and media in a change from another site has the setting it had there, where it took the receiving folder's.
  **Affected:** sites with a media folder that has a setting for new files, where files were published into it from a workspace, in 0.117.0 and before. No migration and no new command. A change from a 0.117.x site says no setting for its media, which is taken as an upload here. Who made a file isn't carried between sites: "only who made it" means nobody there until someone is set. `docs/rendering.md`, "Protected media".

  *Upgrading:* files published before the upgrade are not changed. For each folder with a setting for new files, `crombolo media access show <folder>` and the files' own *Permissions* say who may see them; `crombolo media access set <file> --back-office-only` closes one.

- **The recycle bin names and restores only what its reader may open (1223).** `crombolo recycle-bin list`, and `GET recycle-bin` of the remote protocol, named every deleted item, where it was and the deleted items it uses, to somebody who may open only part of the content; and such a person, with the right to restore, could restore one of them by its key. What the reader may not open is now left out and counted ("1 item you may not open"), a name in a path they may not open is `…`, and restoring one answers as if it weren't in the bin. The back office's own routes had the same gap: such a person could restore or delete for good an item they may not open by its key, and the older lists of the bin named them all. `crombolo recycle-bin empty` named media and Library items they may not open, and could delete an item its own plan said would stay. *Empty* in the back office deleted everything of its kind, what such a person may not open included: it now deletes what they may open, and says how many stay. All are closed the same way.
  **Affected:** sites where some editors may open only part of the content. Somebody who could restore or delete an item by its key without being able to open it no longer can. No migration. An older `crombolo` ignores the count, and can call a bin empty when all in it is hidden: use the command of this release.

  *Upgrading:* nothing to do.

- **A place that somebody may not open isn't named to them when something can't go there (1292).** Making or restoring a media item with a page's id as the place, or making or copying a page with a media item's id, was refused with the name of what has that id, also to somebody who may not open it. A page that a person may make pages in and not open was named where the new page's type isn't allowed. And restoring a page to one closed to the person was refused in other words than to an id of nothing, which told that a page of that id exists. Each is now answered without a name, and as for an id of nothing.
  **Affected:** sites where some editors may open only part of the content. The person had to have the item's id and the right to create or restore, and learnt its name or that it exists, no more. The name since 0.27.0 and the restore of a page since 0.117.0, both by the code; seen on 0.117.1. No migration and no new command.

  *Upgrading:* nothing to do.

- **A page restored from the recycle bin asks *Create* on the page it goes under (1151).** Restoring a page to where it was asked nothing of the page it went back under, so somebody who could restore, and could only read a page, could put another back beneath it, from the back office, the Management API and the command line. The page came back unpublished, and nothing on it could be read or changed by this. A restore now asks *Create* there, as it does where a place is chosen. Media and the Library have no rights of an item's own and are as they were.
  **Affected:** sites that set permissions on pages themselves. A group with *Move* and without *Create* on a page can no longer restore beneath it. `docs/permissions.md`.

  *Upgrading:* nothing to do, unless a group restores with *Move* alone: give it *Create* where it should.

### Member types, workflows and languages

- **A switch pressed twice quickly ends as you pressed it last (1300).** In *Settings → Workflows*, a workflow turned off and pressed again before the site had answered stayed off, since 0.106.0. Meanwhile the switch looked off, and a screen reader was told that it was on. In *Components → Middleware* the second press was ignored, since 0.110.0. The last press now counts, and the switch says one thing. The switch that lets an import go on without its missing media files also goes back now if the site refuses it. No migration.
- **A hosted site's workflows and member types are set from the command line (1256).** `crombolo workflows` (`list`, `show`, `check`, `new`, `update`, `remove`, `stage …`) and `crombolo types … --kind member` take `--profile <name>`. They change the hosted site alone, at once, for an administrator, with no folder of the site here. `--to` changes both, as before.
- **A member type's field that members have filled in is removed only once that is accepted (1256).** The refusal names the field and how many members have an answer in it, and `--accept <id>` goes ahead. More answers by then are refused again.
- **For people who host Crombolo (1256, 946):** `setDefinitions`, `setLanguage` and `removeLanguage` from `@crombolo/crombolo/host` set member types and languages on a site in use, from a process beside its servers, with no restart. `contentCheck()` answers `missingLanguages`. `docs/api.md`, "Setting member types and languages".

  No migration. An older site can't be changed with `--profile`, and the command says so.

  *Upgrading:* a script that removes a member type's field with `crombolo types property remove` or `--to` has to pass `--accept` where members have filled it in.

### Changes and workspaces

- **Four answers say what you can use (1309).** A change made in one step, when edited, names the button: *Edit in workspace*. A package with templates or the site's own code names the permission it needs as the group's screen does, and who gives it. A refusal whose detail repeats its title is said once. `crombolo site deploy -o json` has `findings` and `problems`, so a deploy stopped at its check says why there too. Exit codes are as before. No migration.
- **A server no longer says it has types whose publish isn’t made (1260).** While a workspace or an undo that changes types was published, `/health` named the new version of the types before the database had it. If the publish then failed, `/health` could go on saying that the server was catching up until the next change. It names the version the database has. No migration and no new command.
- **A long publish, undo or staging says how it ended (1257).** A proxy in front of a site often closes a connection that is silent for a minute. The site went on, the back office said that it had failed, and the command couldn't say. Both now ask the site for a job and then how it went.
  - In the back office a line says that it goes on, after ten seconds, and the page may be left. Coming back to it shows how it stands.
  - `crombolo workspace publish`, `workspace send`, `workspace push`, `changes stage`, `changes send`, `approvals approve`, `release publish` and `revert` ask on through a lost connection and a restart, for 30 minutes. All but `workspace push` take `--timeout`. `crombolo jobs list` and `jobs show <id>` show yours on a hosted site.
  - A server that stops first finishes the changes it has in hand.
  - On SQLite, pages already drawn are still served while a publish or an undo that is a job runs. Anything that needs the database waits until it is done, as before.
  - Other clients ask with `Prefer: respond-async`. Without it nothing changes.

  Put right with it:
  - **A staging or an undo whose server stopped part of the way left an open workspace that held only a part.** Nothing said so, and it could have been published. It is now taken away within a minute of a server running.
  - **A *Publish without approval* whose server stopped before it was made left a request that nobody could approve or withdraw.** It now waits for approval as it did.
  - A push with one step longer than ten minutes was shown as failed while it ran.
  - An undo of a site before this release that is cut off says that it may still be going on.

  Migration 189, `AddChangeJobs`, adds columns to `remote_job` and rewrites nothing. `docs/remote-protocol.md`, "Jobs for changes", and `docs/operations.md`.

  *Upgrading:* a proxy that filters headers has to let `Prefer` and `Crombolo-Job` through. An open workspace left part filled by a server stopped before the upgrade isn't found by this: discard it by hand.
- **A workspace approved is published though the server stops in between (1262).** The last approval publishes a workspace, and so does sending it with every workflow skipped. A server stopped between the two left it approved, unpublished and closed to everybody, and nothing took it up again. The next server now publishes it within minutes. Where that can no longer be done, because Main has changed or whoever sent it may no longer publish it, it goes back to them with the reason. No migration.

  *Upgrading:* releases before this one have the fault too. There, approving such a workspace again, sending it again and withdrawing it are all refused. An administrator can publish it with *Publish without approval*. One left by a server before the upgrade is published by the first server of this release, unless an administrator asked for *Publish without approval* on it and that didn’t finish: ask for it again.
- **Two changes of types one straight after the other are both taken (1297).** Now and then the second was refused with "This site is being updated, so nothing was changed. Try again shortly.", as the server took its own first change for another server's. Nothing was lost, and trying again worked. In 0.117.0 and 0.117.1.

- **A command given another site's folder acts on that site (1264).** Where a site named its database in its `.env`, by a Postgres address or a full SQLite path, a command given its folder read and wrote the database of the site it was run from, and said it had changed the other. `site import --replace --profile` replaced the wrong site, and `push` and `pull` between two such folders copied nothing across. Media, links, e-mail and locks were the wrong site's too. Each command now uses the settings in the named folder. `push`, `pull` and the commands that send a workspace between sites refuse two folders that keep their content in one database.
  *Upgrading:* if you ran such a command on 0.66.0 to 0.117.1, look in the site you ran it from for what was meant for the other, and don't restore a backup in the other's `backups/` folder without looking at it. Known limit: during `workspace push`, `workspace pull` and `workspace open --from` between two folders, a webhook's `env:` header or a site's own action that runs on after its answer may read the other site's variable (1266). A script that exports a database's address or `CROMBOLO_SECRET_KEY` and names a site folder is refused now, as nobody can say which site it is for: put it in each folder's `.env`, unset it for that command, or run the command in the other folder.
- **A publish that is stopped has happened or not (1098).** The files of a publish, and of undoing a change, are written under other names first and put in place once the database has it. A server stopped in between leaves nothing to put back: before, the publish wasn't made; after, it stands, and its files are in place within a minute of a server running.
  - A file that can't be written refuses the publish as before, and now no file of the site has been touched.
  - If a file can't be put in place after that, the publish stands and says some of it isn't finished. The site tries again every minute, `crombolo health` names the file, and until then nothing else that changes files is published or undone.

  No migration and no new command. `docs/workspaces.md`, “Stopped halfway”.

  *Upgrading:*
  - **Finish the upgrade on every server before you publish templates, types or stylesheets.** A server of 0.117 that shares the site's folder can't finish a publish that one of 0.118 was stopped in, and as it starts it may record the old files as a change made outside the back office.
  - What a server of 0.117 was stopped in is finished after the upgrade.

- **A change holds public files (1221).** What is in a site's `public/` folder is added, replaced and removed in a workspace, goes live with its pages and comes out with them.
  - `crombolo site import`, `site apply` and `site deploy` put a package's public files in the change. Before, an import left them out and a deploy wrote them beside its change, which an undo didn't put back.
  - `crombolo workspace public set <workspace> <file>` adds or replaces one, and `crombolo workspace public remove <workspace> <path>` removes one. The back office shows them among a workspace's changes.
  - `crombolo workspace push` and `pull` send only the files the other site hasn't got, each checked by its hash.
  - Whoever may publish a stylesheet or a script may publish one, and a workflow that covers code covers them.
  - **What a public file replaces is kept in the media store for good,** so that the undo can put it back. A site that replaces large files often needs room for them.
  - A hidden file in a package made by hand (`public/.env`, say) is left out, by name. A deploy wrote it to the folder before, where the site never served it.
  - An import that deletes files it names can name them in `public/` too.
  - For those who move changes between sites themselves: three routes under `changes/files/`, `?files=true` for a file with the bytes in it, the capability `change-public-files`, and the codes `files-missing` and `change-format-newer`. `docs/remote-protocol.md`, "A change's public files".

  Migration 188, `AddPublicBlobs`, adds a table and rewrites nothing. `docs/workspaces.md`, "Public files".

  *Upgrading:*
  - **`CROMBOLO_REMOTE_MAX_UPLOAD_GB` is 8 unless you set it. It was 50.** A push, a media file or a change over 8 GB is refused, naming the setting. A change's public files count together. Set it higher where you send more; it takes a fraction, such as `0.5`.
  - **Finish the upgrade on every server before you publish a public file.** A server of 0.117 on the same database can't publish or undo such a change. It says that the text of `public/…` is lost and changes nothing. Nothing is lost: do it again from a server of this release.
  - Upgrade both sites before you send a change with a public file from one to the other. Any other change goes between this release and 0.117 as before.

- **A site's config, packages and server code go in the change an import makes (1220).** `crombolo site import`, `site apply` and `site deploy` put all the code a package of the site carries in the change, with the pages: `crombolo.config.ts`, `package.json` and the lockfile, those of each extension's folder, `routes/`, `jobs/`, `middleware/` and `handlers/`, and what `package.json` names in `crombolo.code`. Publishing it puts them in place, and undoing it takes them back.
  - **Files that aren't text are in it too (1259):** a package kept in `bundles/`, for one, so a deploy of an extension installed from a file goes live and comes out as one change. Their bytes are kept and sent as those of public files are, count towards the same limit, and are kept in the media store for good once published.
  - `crombolo workspace code set <workspace> <file>` puts a file of the site's own code in a workspace, text or not, and `crombolo workspace code remove <workspace> <path>` takes one away.
  - A package in `bundles/` that isn't the one the lockfile was made with is refused as it is published.
  - **A publish and an undo install the packages they change,** from the lockfile, in the site's folder and in each extension's. Before, they wrote `package.json` and installed nothing. If an install fails, the change stays published and the site tries again every minute: `crombolo status` and `crombolo health` say not to restart until it has worked, and `crombolo revert` takes the change back. A server that stopped halfway installs them as it is next started with `crombolo start`.
  - **A deploy whose packages can't be installed publishes nothing.** Its change waits, with the reason. If they can't be installed after it is live, the site isn't restarted and the command ends as `refused` (8).
  - A publish or an undo of these files says that the code takes effect once the site restarts, and `crombolo status` and `crombolo health` say so until it has. This is so for a file put into a workspace too.
  - **More people may change a site's own code.** It was an administrator's alone in a workspace. Now whoever has *Install code on this site* can also put such a file into a workspace, publish it with the rights the publish itself asks, and undo it. An administrator can as before, without that permission. `docs/permissions.md`.
  - On a site that installs nothing while it runs (`CROMBOLO_RUNTIME_INSTALLS=false`), publishing or undoing a change to its packages is refused, with nothing written. It wrote the files before, and installed nothing. An import that goes into a workspace or a change is no longer refused there for the code it brings.
  - **Packages are tried before they are published.** A publish that changes `package.json` or the lockfile installs the packages in a temporary folder first, for ten minutes at most, and is refused with the reason, and nothing written, where they can't be installed. In 0.117.0 the files were written whatever they said. Given a time, a publish is tried as the time is set, in the hour before and at the time, so it can go live some minutes late. Others due then go live meanwhile, unless they change packages or the same things. An undo is not tried. The site needs to reach its package registry.
  - `codeFromHost: true` in `crombolo.config.ts` is for a site whose host delivers its config, packages and server code. They stay out of every change there: an import and a deploy name what they leave out. `docs/bundles.md`, "Where the host delivers the code".

  - **On several servers that don't share a folder, `crombolo site import`, `site apply` and `site deploy` leave the site's code out and publish the rest.** Each file left out is named with the reason, in the output and in `-o json` (`notStaged` and `notes`), and the command still ends with success. Code that is already the same on the server taking it is not named. Put the code on each server the way you deploy it.
  - **There, publishing or undoing any other change that holds these files is refused**, saying why, and nothing of it is published, its pages included: a file put into a workspace, or a change sent from another copy of the site. In 0.117.0 publishing a config or a route there worked, and put it on one server only. Undo the change to those files in the workspace and publish the rest. Pages, templates and components are published as before.
  - A deploy that publishes says which of the site's code it left out where `codeFromHost` is set, too.
  - `crombolo workspace push` without `--yes`, to a workspace it is linked to, says so when the other site would refuse the push for user groups or code that are held outside it. It said nothing before, and the push was then refused.

  Migration 187, `AddServerPlace`, adds a column to `server` and rewrites nothing. No new command. `docs/workspaces.md`, `docs/content-transfer.md`.

  *Upgrading:*
  - Until every server is on this release, and for a minute after the last one of the earlier release has stopped, publishing the site's own code is refused, and so is a deploy that changes any of it.
  - **Don't run `bun install` after publishing a change to the packages:** the publish has. Where a script does, it does no harm.
  - Look at which groups have *Install code on this site*: their people can now change the site's own code from a workspace.
  - With `codeFromHost` turned on, a workspace that already holds one of these files can't be published until its change to them is undone there; the refusal names them. A change sent from another site, or a workspace pushed from one, that holds one is refused before it is staged, naming them: undo them in the workspace it comes from, and send it again.

- **Undoing an import puts an extension's packages back too (1220).** `crombolo site revert` put back the `package.json` and lockfile of an extension's own folder and left the packages the import had installed there, so the extension went on with those. It installs the earlier ones again now. This was so in releases from 0.61.0.

  No migration and no new command.

  *Upgrading:* where an import that changed an extension was undone in an earlier release, run `bun install --frozen-lockfile` in `extensions/<id>/` and restart the site.
- **A type changed in a workspace from the command line is in the audit log (1252).** `crombolo types new`, `types update`, `types rename`, `types remove`, `types property …`, `types tab …` and `forms remove` with a workspace left no entry. Each file they change there has one now, in the person's name.
- **The audit log names what is changed in a workspace (1276).** Since 0.70.0, a type, data type, language or dictionary item made in a workspace was in the log by its key alone, and one renamed there by the name it had in Main, as a page, media, a Library item or a blueprint was too. Each has the name it had there now, and a language made is named wherever it was made. A template, which was never named, has its page type's. A blueprint is logged as a blueprint, where it was logged as a page, and a Library folder deleted for good as a folder, where it was logged as an item. Since 0.81.0, by the code, an item that two workspaces had each made under one id, as a change brought into both does, could be in the log by the name the other workspace gave it. It has its own now. Entries already written stay as they are.
  **Affected:** nothing to do. No migration and no new command.

- **A component or an asset made in a workspace says who made it (1227).** `crombolo components new` and `crombolo assets new` need the sign-in and the Code section that `crombolo forms new` does, where the site's commands need a sign-in. A file any of the three makes in a workspace is in the audit log, in the person's name.
  **Affected:** scripts that run either command with nobody signed in, where `CROMBOLO_CLI_ACCESS` is `sign-in`: sign in first with `crombolo login`. No migration and no new command.

- **A first push that the other site would refuse says only that (1238).** `crombolo workspace push` without `--yes` printed why the site would refuse the workspace, then what it would open there and to add `--yes`, and ended with success. It now prints the reasons and that nothing was sent, and ends as `refused` (8), as a later push does. With `-o json` the reasons are in the error's `details.conflicts`.
  **Affected:** scripts that push without `--yes` first and go by its exit code. No migration and no new command.

- **A type saved in Main no longer stops the other servers (1229).** On a site with several servers, a page, media or member type was saved in Main, and later one server started again. Every other then refused each change with *This server has to be restarted to take the types that were published*, until it was. Nothing was lost. They now go on.
  **Affected:** sites on more than one server, 0.117.0 included. No migration and no new command. `docs/schema-as-code.md`, “Raised by a server”.

  *Upgrading:* nothing to do. While servers of 0.117 and 0.118 run together, one of 0.117 that starts again can still stop the others; upgrade them all.
- **A workspace whose losses have long titles can be approved (1214).** On Postgres, approving one failed where the title of something it loses was over 255 characters, as for a deleted page with a very long name. The approver's mark now keeps the first 255 characters of the title. No migration and no new command.

  *Upgrading:* nothing to do. Approve such a workspace again.

- **The recycle bin is a list of what was deleted (1154).** In Content, Media and the Library, *Recycle bin* opens a list, newest first: what each item is, where it was, who deleted it and when, how many went with it and how many days are left. It can be searched by name.
  - An item opens read only, with what was deleted with it. *Restore* puts it back where it was or in another place, and says first that it comes back unpublished and who will see it. *Delete* and *Empty* say what goes.
  - Media has no draft, so it comes back live, and *Restore* says so.
  - Items you may not open are counted, not named.
  - A deleted item in a change's page links to the item in the recycle bin.

  No migration and no new command: `crombolo recycle-bin` does the same. `docs/workspaces.md`, "The recycle bin in the back office".

  *Upgrading:*
  - An address of an item in the recycle bin still opens it.
  - Umbraco's own tree, list and actions for the recycle bin are gone from the back office. **An extension that adds to them has nothing to add to.**

- **What is in the recycle bin goes by itself after 30 days (1152).** Pages, media, Library items and Library folders are deleted once they have been there that long, with what went there with them. What an open workspace has edited stays until that is published or discarded (1329). Undoing the change that deleted them still brings them back, media with its files for 30 days more. `CROMBOLO_RECYCLE_BIN_DAYS` sets the number of days; `0` turns it off.
  - What an open or scheduled change restores stays, and so does what the site needs, such as a sign-in page.
  - The audit log says *Removed from the recycle bin after 30 days*, and webhooks are told of each item.
  - `crombolo recycle-bin list` says when each goes. *Delete* and *Empty* work as before.

  No migration and no new command. `docs/changes.md`, "What goes from the recycle bin by itself".

  *Upgrading:*
  - **What is in the recycle bin now goes 30 days after the upgrade**, however long it has been there. `crombolo upgrade check` says how many items there are. Restore what you want to keep, or set `CROMBOLO_RECYCLE_BIN_DAYS=0` before you upgrade to keep them all.
  - Another site counts its own days, from its own upgrade.

- **What used the recycle bin before goes on working (1155).** `crombolo recycle-bin`, its MCP tools, the Management API, the remote protocol, the webhooks and the rights answer as in 0.117.1, each with what it has gained. What is in the bin at the upgrade stays there, and is listed, restored and deleted as before, also where it was changed or put in order there.
  - `crombolo upgrade check` says how many items were changed in the recycle bin. They are restored with the newest text.

  No migration and no new command. `docs/api-contract.md` and `docs/remote-protocol.md` say what was added.

  *Upgrading:* a script, an integration or an extension can no longer do these with something in the recycle bin:
  - Edit, rename, move or sort it, put an earlier version back, or give it a hostname or a members-only rule. Restore it first (1150).
  - Restore or delete one item out of a branch that was deleted whole. Restore the branch, or delete all of it (1150).
  - Restore it through the Management API without saying where, once the place it was in is gone. It went to the top level; now the request is refused. Name a `target` (1151).

- **What a workspace can hold is read only in Main, with *Edit in workspace* (1114).** Pages, blueprints, media, Library items, types, templates and other code, and the settings a workspace holds open in Main with their values as text, on every site. *Save*, *Save and preview*, *Save and publish*, *Publish*, *Schedule* and *Publish to Main* are
  gone from Main. *Edit in workspace* lists the workspaces you may work in, those already changing the item first, and *New workspace*, which names one after the item.
  - Making, copying, moving, sorting, deleting, unpublishing and rolling back from Main's trees and lists ask the same first, and are done in the workspace chosen.
  - Changed in Main as before: users, members, languages, webhooks, workflows, folders and the rest that only Main holds, and restoring, deleting for good and emptying in the recycle bin. A site that takes its content by change keeps its settings in Main.
  - Somebody without the *Content* section can't work in a workspace, and sees the item with no button.
  - The Management API and API clients change Main as they did. The command line no longer does (1120, below).
  - `POST /workspaces` takes `free: true`, which adds a number to a name in use. `save-choices` lists the workspaces already changing the item first.

  No migration and no new command. `docs/workspaces.md`, "Main in the back office".

  *Upgrading:*
  - **Workspaces can't be turned off.** A site with `CROMBOLO_WORKSPACES=false`, or `workspaces: false` in `crombolo.config.ts`, doesn't start, and nothing is migrated, until that is taken out. `crombolo upgrade check` lists it first.
  - Workspaces need the *Content* section. Whoever changes media, types or settings and hasn't it can now only read them: give their user group *Content*.
  - A tab open through the upgrade keeps the old buttons until it is loaded again.
  - An extension's own screen isn't closed, and what it writes through the back office's client asks for a workspace.

- **A workspace's *Publish* is beside its name, on every screen (1115).** Under Pages, Components, Media, Library and Translation, the workspace's name is followed by how many changes it holds and *Publish*, with *Publish…* and *Schedule…* beneath it, or *Send for approval* where a workflow covers it.
  Each opens the workspace's *Scheduling*. The buttons at the bottom of a page are about that page alone.
  - After a save in a workspace, of a page, media, a type or anything else it holds, one message says *Saved to* and its name, with *Publish…*, or *Send for approval* where a workflow covers the workspace.
  - A scheduled workspace shows its time beside its name. *Change times*, *Unschedule* and *Settle* are in *Scheduling*, and no longer icons beside the name.

  No migration and no new command. `docs/workspaces.md`, "In the back office".

  *Upgrading:* nothing to do.

- **A change is there from when it is begun, and says how it stands (1147).** A change is what alters Main, and a workspace is where people work on one. A change was known only once it was published. It now has one id from when its workspace is opened to after it is undone,
  and is open, scheduled, not published, published or undone.
  - `crombolo changes --state open`, `scheduled` or `not-published` lists those not published yet, and `crombolo changes <id>` shows one in any state. `crombolo workspace status`, and `workspace list -o json`, give a workspace's change.
  - Only whoever may open its workspace sees one that isn't published.
  - `GET changes`, `GET changes/{id}` and the workspace routes say the same. Nothing there was is renamed or gone, and `crombolo changes` with no flag lists what it did.

  No migration. `docs/changes.md` and `docs/workspaces.md`.

  *Upgrading:* nothing to do. `--state` needs the site on this release too, and is refused for one on an earlier release.

- **What is done in one step makes a change with no workspace (1148).** Such a change is whole from the start, so it isn't among the workspaces: it is listed with the changes, open or scheduled. A change staged from another site is the first of these. Later stories add the rest.
  - It is published, scheduled, sent for approval and discarded as a workspace is, and can't be edited. *Edit in workspace* makes it a workspace, with a number after its name where a workspace has that name.
  - Besides whoever made it and administrators, anyone who may do everything it does may act on it. For one from another site that is *Apply changes* too, as now.
  - `crombolo changes publish`, `unschedule`, `send`, `withdraw`, `discard` and `edit` act on one, by its id or by a name only one has. Each is an MCP tool. `crombolo workspace publish <name>` still applies a staged change.
  - `GET workspaces` answers them after the workspaces, marked `changeOnly`.

  Migration 182, `AddChangesOnly`, adds a column to `workspace` and rewrites nothing. `docs/changes.md`, `docs/workspaces.md` and `docs/permissions.md`.

  *Upgrading:*
  - A staged change is no longer in the list of workspaces, the switcher or `crombolo workspace list`. `crombolo changes --state open` lists it, one that waited through the upgrade too, and `crombolo changes edit <id>` makes it a workspace.
  - A staged change can't be shared or given a colour until it is made a workspace. The same work staged twice is two changes, where the second was refused because the first had its name.
  - `--workspace` naming one is refused for a write, saying the command to use.
  - A server of 0.117.0 beside this one still shows them as workspaces, and lets their owner edit one that isn't scheduled. What it then holds is what is published.

- **Changes waiting, scheduled and published are in one list, and each has a page (1149).** *Changes* is beside *Workspaces* in the menu under Content, and lists every change to the site, made in a workspace or not, with what it does, whose it is and its time. *Published* shows the latest 20, and *Show more* the next 20.
  - A change with no workspace has a page with *Scheduling*, *Edit in workspace* and *Discard*. One from another site is applied or rejected there, and its conflicts are settled there without making it a workspace.
  - A published change's page says what it changed, and has *Undo*. *Published* is gone from the list of workspaces. *See the change* on an entry in the History of a page, a media item or a Library item opens the change that made it.
  - One you may not open says whose it is, what it does and its time, and nothing else.
  - *Changes* in Settings is now *Upgrades and imports*. Every address there was still works.
  - *Releases*, *Scheduled* and `crombolo release list` say what each does, "1 page unpublished", and list one waiting for approval with a time asked for. `crombolo changes` says it too, and takes `--skip`.
  - `GET changes` and `GET changes/{id}` say what each change does and how it stands. Nothing there was is renamed or gone.

  No migration and no new command. `docs/changes.md`, "In the back office".

  *Upgrading:* a tab open through the upgrade keeps the old list until it is loaded again. A script that reads the text of `crombolo release list` finds "1 page edited" where it said "1 change"; `-o json` keeps its count.

- **A workspace that puts pages up can be given a time to take them down (1117).** *Scheduling* has *Unpublish* beneath *Publish*, at *No time* unless you pick one. The pages the workspace put up come down then, each in the languages it put up. What it changed on pages that were live already stays.
  - Once the workspace is published, a change named after it, such as "Summer offer, until", is scheduled to take the pages down. It can be given another time, unscheduled or published early.
  - A page deleted or taken down before then is passed over, and the change says so.
  - Under a workflow both times are shown to its approvers, and one approval covers both.
  - *Scheduled* says until when, and lists the second change once the first is published.
  - `--until <time>` on `crombolo workspace publish`, `workspace send`, `changes publish` and `changes send` sets it, alone or with `--at`, and `--until none` takes it off. `crombolo workspace status` says both times.

  Migration 183, `AddWorkspaceUntil`, adds columns to `workspace` and rewrites nothing. `docs/workspaces.md`, "Until a time".

  *Upgrading:* set no time to unpublish until every server is on this release. A workspace that a server on an earlier release publishes keeps its pages up, and whoever set the time is told in their Inbox.

- **Someone who may not publish a workspace asks for it with *Request to publish* (1138).** They could only tell someone outside Crombolo. Below *Scheduling* the workspace's page now has *Notifications*, for whoever may not publish all it holds, where no workflow covers it: the user groups that may, each ticked,
  and a note. Those they take out stay unticked the next time.
  - The workspace says *Requested* and is read only until it is published, sent back or withdrawn. The people in the groups have it in their Inbox, and *Publish* it, with other times if they choose, or *Send back* with a note. Whoever asked is told in the Inbox and by e-mail.
  - **A request shares the workspace with each group told, from then on.** Its owner can unshare it as with any group.
  - A change with no workspace is requested the same way from its page, and is shared with nobody. One that only takes pages down has *Request to unpublish* (1211).
  - The workspace switch's menu, the message after a save and Main's list of workspaces say *Request to publish* too, for whoever may only ask (1211).
  - `crombolo workspace request`, with `--notify`, `--note`, `--at` and `--until`, `workspace send-back` and `changes request` are new, and MCP tools. `workspace withdraw` and `changes withdraw` take back a request too, `changes send-back` takes `--note` for one, and `crombolo inbox --kind request` lists them.
    `--at now` publishes at once what was requested for a time.
  - The product site has a walkthrough, *Request to publish in the back office*.

  Migration 185, `AddPublishRequests`, adds columns to `workspace_request`, a table of the groups each person left out, and rewrites nothing. `docs/workspaces.md`, "Request to publish", and `docs/permissions.md`.

  *Upgrading:* a server of 0.117.0 beside this one shows a request as waiting for approval with nobody asked. It neither publishes nor ends it.

- **A writer's Inbox and pages ask only for what they may see (1217).** Opening them asked for form entries and for a type's files too, and the browser's console showed each refused. Nothing on the screens changes.

  No migration and no new command. *Upgrading:* nothing to do.

- **A workspace that waits has no *Undo change* on its page (1218),** nor in the *Actions* and the tree menu of what it changed. Sent for approval, approved or scheduled, it still offered it, and pressing it was refused.

  No migration and no new command. *Upgrading:* nothing to do.

- **A change that holds a member type or a workflow reaches another site without it (1204).** Before, a page type moved in Main and a member type changed soon after went as one change, which the other site refused whole ("is a member type, which is the site's own setting…"), and later changes of the moved type with it. The member type or workflow is now left out and named, and the rest is taken. A site on this release takes such a change from one on 0.117.0 too. A change of nothing else is taken as done.

  No migration and no new command. *Upgrading:* where a site refused such a change, upgrade the site that refused it and take the change again: `crombolo workspace pull --from <site> --yes` brings what is missing, oldest first.

- **Drafts in Main move into a workspace of whoever saved them (1121).** What was saved over a live page or Library item and not published is moved at the upgrade into a workspace of its own person, such as *Priya Nair's drafts, 5 Jan 2027*. Nothing goes live, and what is live stays as it was.
  Each person publishes theirs, goes on with it or discards it.
  - Whoever saved an item last has the whole of its draft. Drafts of someone deleted or disabled, of an API client or of the site itself go into *Drafts of people who have left*, shared with *Administrators*, which says whose each was.
  - At their next sign-in each person is told once, with *Open* beside each workspace.
  - A workspace that was already open, approved or scheduled over a draft has no conflict because of the move. One that had agreed to publish the draft still does.
  - A page that isn't live stays in Main as it is.
  - `GET workspaces/moved` says where the caller's drafts went, and `POST` that they have been told. A workspace's changes say whose draft an item was, as `draftOf`.

  Migration 184, `AddMovedFromMain`, adds a column to `workspace` and rewrites nothing. No new command. `docs/workspaces.md`, "Drafts moved at the upgrade".

  *Upgrading:*
  - `crombolo upgrade check` and `crombolo upgrade --plan` say how many drafts move and into how many workspaces, and `crombolo upgrade` moves them as its last step.
  - A server of 0.117.0 still running can save a draft in Main. It is moved within a minute or two of the last such server stopping, so replace them all soon.
  - An item that can't be moved is named with the reason, keeps its draft in Main and is tried again each minute.

- **A page has no times of its own, and each one waiting becomes a scheduled change (1122).** A page or a Library item could be given a time to publish and a time to unpublish, beside the time of the workspace it was in. Now a workspace or a change is what is scheduled, and nothing else.
  The upgrade makes a change of each time waiting, named after its page and scheduled for the same time. It is listed under *Changes* and *Scheduled*, where it can be given another time, unscheduled or published early.
  - A time to publish takes the page's draft with it, or puts a page that is down back up. A time to unpublish takes the page down. A page with both gets one change that does both, or two where it is live already. Languages with different times get a change each.
  - Each is scheduled by whoever set the time where that was recorded, and otherwise by whoever saved the page last. Where they have left or may no longer publish it, the change says so and somebody else can take it over.
  - Each person who had times is told once, at their next sign-in, with their drafts.
  - A time in a file or in a change from a site on 0.117.0 is left out, whether it has passed or not, and the import says which, with its page: in the back office, on the command line and in `notes` of `-o json`.
    Before, a time that had passed was acted on: importing a file could put a page live, or take one down, that nobody had asked for.
  - Two faults between sites that pass changes to each other go with this: a time set on a page in the recycle bin never reached the other site, and a page brought back by an undo kept its time there.

  No migration and no new command. `docs/workspaces.md`, "Times moved at the upgrade".

  *Upgrading:*
  - `crombolo upgrade check` and `crombolo upgrade --plan` say how many times become scheduled changes, and `crombolo upgrade` makes them as its last step. One that passed while the site was down is published if it is up to an hour late. After that it isn't, and says so.
  - **A time set on a page in a workspace that nobody has published is taken off.** Only a time set before 0.111.0, or one that came with a change, can be there. The workspace's owner is told the page and the time in their Inbox, and nothing goes live by it. `crombolo upgrade check` lists each with its workspace. A workspace already approved or scheduled is asked about again.
  - The time of an item in the recycle bin, or of one that lacks what it needs to go live, is taken off too, and whoever set it is told.
  - **A site that passes changes to another** passes a scheduled change once it is published. Its pages go live on the other site when the change is applied there, and no longer at the same minute on both.
  - `crombolo content unschedule`, and `--at` and `--until` on `content publish` and `content unpublish`, are refused. Use `crombolo workspace publish <name> --at <time>` and `crombolo workspace unschedule <name>`.
  - The Management API answers 409 to a publish with a time, as do the remote protocol and `schedule()` of `@crombolo/crombolo/publishing`: *A page has no time of its own. Schedule the workspace.* `scheduledPublishDate` and `scheduledUnpublishDate` are always `null`.
  - A webhook hears no `Kind: schedule` or `Schedule` in `ChangePublished`, and no `Did: scheduled` in the pages of `WorkspacePublished`.
  - A server of 0.117.0 still running can set a time on a page. It becomes a scheduled change within a minute or two of the last such server stopping, so replace them all soon.

- **What a workspace moved can still be worked on after Main deletes what it was moved into (1247).** Where Main had since moved that page, media item or Library folder to the recycle bin, the workspace still showed the moved item, but refused to change, move or delete it or anything in it, as “deleted with” what it was moved into. The publish asked for it to be moved somewhere else, which was refused too. All of that is allowed now, and deleting the item ends its move, so the workspace can be published. Someone whose start folder or page is the moved item, or in it, can work on it again too.

  *Upgrading:* nothing to do. A workspace that is stuck so can be put right as soon as it is upgraded.

- **What is in the recycle bin stays as it was deleted (1150).** An item in the bin could still be edited, renamed, moved, put in order, given an earlier version, a hostname or a members-only rule, or taken down: through the Management API, with the commands,
  or from a workspace. So what came back was not always what went. Each is now refused, in Main and in a workspace, for pages, media, Library items and Library folders: *"About" is in the recycle bin. Restore it first.* `crombolo content`, `media` and `library` say the same, here and with `--profile`.
  One item can no longer be restored, or deleted for good, out of a branch that was deleted whole: *"Team" was deleted with "About".* Restore the branch, then move the item. What a workspace put in the bin itself is taken back by undoing that in the workspace.
  Reading, comparing versions and copying from the bin are as they were, and so is emptying it. No migration and no new command. `docs/workspaces.md`, "What is in the recycle bin".

  *Upgrading:* a script that changes something in the bin, or takes one item out of a deleted branch, gets a 409 that says what to restore. A workspace that had already changed something in the bin, or moved it out, is published as it stands.

- **From the command line a change names its workspace, and only publishing publishes (1120).** Every command that changes what a workspace can hold takes `--workspace <name>`, else the workspace in `CROMBOLO_WORKSPACE`, and is refused with neither. It says which it wrote to. `--new` makes the workspace first; a name no open workspace has is refused without it.
  - A command that reads goes by the same rule, and reads Main where neither names a workspace. `--workspace main` reads Main whatever the environment says.
  - `content find`, `media list`, `media find`, `components list` and `assets list` take `--workspace` too, and find what the workspace has.
  - `crombolo workspace publish` and the other `workspace` commands of one name take the one in the environment where none is written. `workspace discard` always wants it written.
  - `crombolo content publish` brings a page back that is down, as `content bring-back` does, when its workspace is published. `content unpublish` takes one down then.
  - `types new`, `components new`, `assets new` and `forms new` make their files in the workspace, and publishing it writes them into the site's folder.
  - `crombolo site import` and `site apply` go into the workspace named or, with none, make a change to publish with `crombolo changes publish <id>`. A page live in the file goes live; one that is down here stays down, and is named.
  - A media file the import brings with other bytes waits with the change too: the live file stays until it is published, and undoing the change brings it back.
  - `crombolo site deploy` makes a change, publishes it, restarts the site and says the change's id, which `crombolo revert` undoes. With a workspace named it stops there. Where it needs approval, or can't be published, nothing is live or restarted, and it ends with an error.
  - `crombolo start --bundle` on a site with content makes a change too, and needs `--owner`. A new site's first content is written, and live, as before.
  - With `--profile`, media, blueprints, menus, the forms, synonyms and settings a site keeps with its content now take `--workspace` too.

  No migration and no new command. `docs/workspaces.md`, "Which workspace a command works in".

  *Upgrading:* a script that used an old form stops before it changes anything, with exit code 2 and what to write instead.

  | Before | Now |
  |---|---|
  | `content update /Home --set title=Hi --publish` | `content update /Home --set title=Hi --workspace Hours --new`, then `workspace publish Hours --yes` |
  | `content update /Home … --workspace Hours`, where no workspace was called that | the same with `--new` |
  | `content publish /Home` of a page being worked on in Main | change it in a workspace, then `workspace publish <name> --yes` |
  | `content publish /Home --at <time>`, `--until <time>` | `workspace publish <name> --at <time> --yes`, `--until <time>` |
  | `content publish`, `unpublish`, `update … --to-main` | leave it out, then `workspace publish <name> --yes` |
  | `--without-approval --reason <text>`, `--skip-approval` on a content command | `workspace publish <name> --without-approval --reason <text> --yes` |
  | `site import <file> --publish`, `--to-main` | `site import <file>`, then `changes publish <id> --yes` |
  | `site import <file> --skip-workflows` | `site import <file>`, then `changes publish <id> --without-approval --reason <text> --yes` |
  | `site apply --publish` | `site apply`, then `changes publish <id> --yes` |
  | `site deploy --publish` | `site deploy` |
  | `start --bundle . --publish` | `start --bundle .`, with `--owner <user>` on a site that has content |
  | `types new product` | `types new product --workspace Shop --new`, then `workspace publish Shop --yes` |

  - **Look in start scripts and containers for `--publish`.** `crombolo start --bundle . --publish` doesn't start the site.
  - **A CI job that runs `site deploy` still goes live** by the rights its rule has: `push`, `push-protected`, `apply-types` and `install-code`. To publish any other change it needs *Apply changes*.
  - Several commands in a script: set `CROMBOLO_WORKSPACE` once, give the first `--new`, and end with `crombolo workspace publish --yes`.
  - **An import is undone with `crombolo revert <change>`.** `site revert` and `site runs` have only those an earlier release wrote, and a new site's first content. `site revert --last` would undo the last of those.
  - **The site's code and its public files are in the change** (1220, 1259 and 1221, above).
  - The JSON of the `content` commands no longer has `published`, `publishedToMain`, `cultures` or `scheduled`. It has `workspace`.
  - `types remove --retire` of a type that items are made of can't be done in a workspace: `types remove <type> --retire --no-apply`, then `types sync --force-retire-types`.
  - A CI job sets only the site's own fields with `seo set`. What travels with the content needs a workspace, which a job can't open.
  - An agent allowed the *content* tools changes things in a workspace and sends it for approval. Publishing it is among *all*.
  - Commands of 0.117.0 against a site of this release change Main as they did, but for `site import --to-main`, which is refused.
- **Restoring something is a change (1151).** An item taken out of the recycle bin came back last in its place, in whatever change was open. *Restore* now makes a change named after the item and publishes it at once, for pages, media, Library items and Library folders. It is listed with the changes, and undoing it deletes the item again. Taken by another site, it stands there where it does on the first, also with an order, another item restored or one made in the same workspace (1298). An order you make in a workspace counts what the workspace restores or moves there, and a publish no longer leaves two items at one place in the order (1301).
  - One item is restored out of several that were deleted together, with all that went with it, and the others stay in the bin.
  - It comes back where it was among its siblings, as a draft in every language, with its versions and comments. In another place it is last, and so is media deleted by hand in Main, as nothing keeps its place.
  - Who may see it is as it was when it was deleted: a rule taken off or widened while it was in the bin is put back, on it and on what is below it. Where it would still be open to more people than before, that is said.
  - It needs the right to restore and no right to publish, as before, and no approval.
  - `crombolo recycle-bin restore` names the change it made, here and with `--profile`, and `-o json` has it as `change`. The Management API and the remote protocol answer it too.

  No migration and no new command. `docs/changes.md`, "Restoring is a change", `docs/workspaces.md` and `docs/permissions.md`.

  *Upgrading:*
  - Where no place is named, an item whose place has gone is refused through the Management API, as it was from the command line. It went to the top level.
  - A webhook hears of a restore as its change is published.
  - A server on an earlier release beside this one still restores straight into Main.

- **A workspace is published, or given a time, on its own page (1116).** The page has a section named *Scheduling*, which says what publishing does, such as *3 pages go live, 1 comes down*, and offers *Now* or *At a time*. The dialog *Publish <name>?* is gone, for a release too.
  - Conflicts, what must be accepted and clashes with another scheduled workspace are answered in the section. An address nothing will answer any more is now ticked there; it was only said before.
  - It is sent for approval there as well, with its note, and *Hold once approved* where approval is needed.
  - A workspace that only takes pages down has *Unpublish* there. One that missed its time has *Publish now* and *New time*, and one whose scheduler may no longer publish it can be taken over with *Make it mine*.
  - *Releases* has three lists: *Releases*, *Scheduled*, with everything that has a time, soonest first, and *Published*.

  Links to the publish and send views lead to the section. The command line and the API are as they were. No migration and no new command. `docs/workspaces.md`, "Scheduling".

  *Upgrading:* nothing to do. A time already set is kept.

- **Undoing an edit leaves a page down that has come down since (1161).** A page was edited, then deleted with the page it was in and restored, which leaves both unpublished. Undoing the edit published it again, though nobody had asked for that. So did undoing it once the page's time to unpublish had passed.
  The undo now puts the fields back and leaves the page down, in each language by itself, for pages and Library items, in Main, in a workspace and with `crombolo revert`. Undoing a change that itself took a page down still publishes it again. No migration and no new command. `docs/changes.md`, "Reverting".

  *Upgrading:* nothing to do.

- **Undoing one item put in another order in a workspace puts it back in its place (1159).** The others kept the places the workspace gave them, so the publish could have another item first where the one undone was expected. It now goes where Main has it among the others, which stay in the workspace's order. Undoing the only item that was dragged leaves
  no order waiting for the others. Moving the item to another workspace, and copying over it there, do the same.
  A page made in a workspace inside something it had moved, which Main has put in the recycle bin since, is at the workspace's top level once a copy or a release takes that move or deletion back, as it is after an undo. It could be left inside what is in the bin. No migration and no new command. `docs/workspaces.md`, "Putting one change back".

  *Upgrading:* a workspace where this was already undone is published in the order it has. Look at the order first.

- **A language unpublished in Main comes down on the other site too (1216).** Edits since a time, taken by another site, left live there what had been unpublished here: one language of a page or a Library item, with an edit or without, and a whole Library item. It now comes down there, and the other languages stay.
  - The audit log doesn't say which language of a Library item was unpublished by hand. Where that can't be worked out, the item is named in `leftOut`, and in `notes` where the change is staged, to be done there by hand.

  No migration and no new command. `docs/changes.md`.

  *Upgrading:* what stayed live is not taken down by the upgrade. If a site took edits since a time (`changes/since`) from a site on 0.117 or before, look on it for pages and Library items live in a language that is unpublished on the site they came from, and unpublish them. The site that gives the edits is the one that needs this release.

- **A template deleted in a workspace is deleted where Main has moved it (1205).** Where a page type was moved to a folder in Main after a workspace was opened, and the workspace had changed no file yet, its template was left at the old place there. Deleting it was then published as *already gone from Main*, and the template stayed; changing it was asked about as a conflict. It now moves with its type, and the publish asks about the deletion and names the file where it is.
  **Affected:** sites whose types have moved to another folder while a workspace was open. No migration and no new command.

  *Upgrading:* a workspace that says a template is *already gone from Main* before the upgrade goes on saying so. Delete the template in a new workspace.

- **The order of a very large folder is recorded whole (1215).** A change recorded the order of only the first 10,000 items below a page or folder, so undoing it, or taking it to another site, put the rest in their places by guess. It records and puts back all of them now, and undoing a change to a very large order is faster.
  No migration and no new command.

  *Upgrading:* nothing to do. A change made before the upgrade still holds the first 10,000 alone.

### Content files and imports

- **Replacing a site leaves its member types, and what members filled in, as they are (1222).** Since 0.14.0, putting one site in place of another took each member type, and each field of one, that the other site didn't have, and said nothing of it. What members had filled in there was no longer shown. That was so for a push of a whole site, a copy into a folder that has a site, `site import --replace` written straight to Main, and a host's `contentImport()` with `replace`. A replace of a site that has a member or a page now leaves its member types, workflows and user groups, and the file's don't come in. `crombolo push`, `pull` and `site import` name those that differ before they start, and `contentImport()` in its answer, all as `left`. Where one it leaves uses something the other site doesn't have, such as a workflow for a page type, the replace is refused, naming both, and nothing is changed. A site before 0.118.0 doesn't name them, as a push still replaces them there.

  **Nothing members filled in was deleted.** Put the field, or the type, back under the same alias and the answers are shown again. `crombolo types purge` is what deletes them, so don't run it before you have looked.

  No migration and no new command. `docs/content-transfer.md`, "Replacing a site".

  *Upgrading:*
  - Look at the fields of your member types on each site that was replaced. Where one is missing, add it again under the alias it had.
  - A replace no longer brings member types, workflows or user groups to a site in use. Set them there.
  - A replace is refused where a workflow or a member type here uses a type or data type that the file lacks. Change or remove that workflow or field first.

- **An export of content files leaves one file for each item (1110).** `crombolo content export --all` after a page was moved wrote its file in the new folder and left the one in the old, and the next `crombolo site apply` stopped on the same page in two files. The same went for media, for the Library, and for what was renamed or deleted.
  - A file whose item is somewhere else now, or is gone, is removed, with a folder that is left empty. The command names each, and lists them as `removed` with `-o json`.
  - A file that names nothing on the site is left and named, as `left`. So is one that can't be read as a content file.
  - `--root` looks only at the files below the pages it names.

  *Upgrading:* an export into a folder that already has content files can now remove some of them. Commit that folder first if you want to compare. `docs/bundles.md`.

- **An undo of an import keeps what it is told to keep (1140).** `crombolo site revert <run> --resolve <media key>=skip` kept a media item's name and fields, and put the old file back under it. It now keeps the file too.
  - A file that was replaced since the import is asked about, as an edit is: *"Harbour" has another file since the import; reverting puts the earlier one back*. `--resolve <media key>=skip` or `=discard` answers it.
  - Words of the dictionary, or a media file, changed after the undo asked stay as they are. That is the case for one stopped partway and finished later. It names each, and lists them in `files` as `wordsKept` and `mediaKept` with `-o json`.
  - Uninstalling an extension with its content leaves a media file that was replaced since.

  No migration. `docs/content-transfer.md`, "Reverting".

  *Upgrading:* a script that undoes an import may be asked about a file where it wasn't before. An import made before 0.118.0 doesn't say what file it put there, so its undo asks nothing of one replaced since.

- **`crombolo content check` says where two items share a place in the order (1146).** Before 0.118.0 an undo of a change of order, and a publish of an order given in a workspace, could leave two pages, media items or Library items with one number, so that either could come first. The check said nothing of it.
  - It names what holds them and the items, as `same-place`, in Main and in a workspace. With `-o json` the items are in `sharing`.
  - `crombolo content check --repair order` gives each a place of its own, in the order they are shown now, with a backup first. Two in a workspace are put right by putting them in order there.

  No migration and no new command. `docs/diagnostics.md`, "Checking the content".

  *Upgrading:* run `crombolo content check` once. A script that goes by its exit code may now find something on a site it passed before.

- **An undo of an import puts back the files the import wrote, and no others (1139).** `crombolo site revert` put back whole folders. A template, type or style saved after the import went back to before it, and one made since was lost, with nothing said. The same went for code an import installed. Now:
  - Files the import didn't write stay as they are. A type made since stays, and so does one the import brought that an item made since uses.
  - A file the import wrote that was changed since is asked about by name. `--resolve <path>=skip` keeps it, and `--resolve <path>=discard` puts back the one from before the import. `package.json` and its `bun.lock` are one question.
  - `--resolve` and `--resolve-all` work on a hosted site too, with `--profile`. They were ignored there.
  - An undo that would leave types the site can't take is refused first, with nothing changed. One that can't bring them in line at the end says so, and is finished later. It said it was done before.
  - Removing an extension with its content leaves what was changed since, and names it.
  - `files` has the paths left as `filesKept`, with `-o json`.

  No migration and no new command. `docs/content-transfer.md`, "Files changed since".

  *Upgrading:*
  - A script that undoes an import may be asked about a file where it wasn't before. Answer with `--resolve` or `--resolve-all`.
  - An import made before the upgrade doesn't say how it left its public files and its code, so its undo asks about each of those.
  - A hosted site takes `--resolve` once it is upgraded itself. An older one ignores it.

### Users and groups

- **A hosted site's user groups are set from the command line (1255).** `crombolo users groups list`, `show`, `new`, `update`, `export` and `remove` take `--profile`, and do on that site at once what they do in a site's folder. Before, only where a group starts and who owns it could be changed there, and the rest needed a deploy.
  - A group's file and the group change together, and everything that can refuse is asked first: a page or language that isn't there, or the open workspaces of people who would lose rights.
  - For an administrator signed in as themselves, never CI or an API client. Each change is in the audit log, by the group's name. `--dry-run` says what would change.
  - `users groups export` makes a file of the groups a site starts with, *Editors* and *Writers* too. From 0.46.0 to 0.117.1 it refused those (“`":"` is not a permission verb”) and wrote no file: they hold old permissions that allow nothing, and the file now leaves those out.

  **What was wrong:**
  - **A site could be left unable to start.** From 0.63.0 to 0.117.1, a group that another group's file names as its owner could be deleted, in *Users* or with `users groups remove`. The site ran on, and didn't start on the next new version of its definitions: `The user group "…" names an owner the site does not have: …`. Such a group is now not removed until the file no longer names it. On the command line the refusal says which group's file that is.
  - Where a group's file names an owner or a language the site hasn't got, a change to its schema ended in a server error. It is now refused in words, by a dry run and `crombolo upgrade check` too. The site's files were as before in either case.

  No migration. A site older than 0.118 says that it needs a newer crombolo. `docs/schema-as-code.md` and `docs/remote-protocol.md`.

  *Upgrading:*
  - A site that doesn't start for this is not mended by the upgrade. Take the missing group out of `owners` in the file the error names, in `schema/user-groups/`, and start it again.
  - A change made this way is in the hosted site's own files. Bring it into the site's code, as for a change made in the back office, or the next deploy of older files puts the group back.

- **Where another site holds the members, what that site lacks is said by name (1282).** A site can keep its members at another site (`liveSite`), and a member type made on one isn't carried to the other. A type the other site lacked was offered for a new member, and then "The member type could not be found." A value for a field it lacked was refused with "Members are kept at …, which isn't answering.", though it was. Now such a type isn't offered, the Members section and a member's form say which types and fields aren't there yet, and a member that uses one is refused by name. The same is said by both APIs, `crombolo members new` and `members update`, and the site's own code.
  **Affected:** sites that keep their members at another site, from 0.83.0 to 0.117.1. Where the site holding the members was on 0.83.0 to 0.97, a value for a field it lacked was dropped without a word. On a site that holds its own members, an API client that sent such a field got an error with no reason, and now gets a 400 that names it. No migration and no new command. `docs/configuration.md`.

  *Upgrading:* upgrade the site that holds the members to have a missing type or field named before anything is sent. Until then its refusals name what it may lack.

### Hosting and upgrades

- **A command that can't be loaded says why (1317).** Where a file of the command line, or of a plugin of it, couldn't be read or parsed, as after an install that was cut short, `crombolo` ended with *Attempted to assign to readonly property* and nothing else. It now names the file, and the line where there is one, and says what is wrong: *A command can’t be loaded.* and the error. The JSON error has the same words, and the exit code is 1 as before. No migration and no new command.
- **A command on a site that was never started says so (1278).** `crombolo workspace list`, `changes`, `webhooks list` and the others that ask the site spoke of nodes and 188 pending migrations, and on SQLite left an empty database file behind. They say that the site hasn't been started yet and how to start it, and end with 5 and not 1. `crombolo components intercept` works on such a site on Postgres too. No migration.
- **A site with its content locked refuses a change from its own command line (1277).** With `CROMBOLO_CONTENT=locked` the back office and the API refused to change content, and a command run in the site's folder didn't: `crombolo content new --publish` published a page. Such a command is refused now before it does anything, and says where the content is edited. So are changes to the dictionary, languages, workflows, hostnames and user groups, a version kept from cleanup, and a restore from the recycle bin.
  **Affected:** sites with `CROMBOLO_CONTENT=locked`, on every release that has it. No migration.

  *Upgrading:* a script that changes content on a locked site has to do it where the content is made. With `--profile` it was refused already, and ends with 8 now and not 6.
- **On Postgres, work of over a minute keeps its lock until it is done (1290).** The database let go of the lock after 60 seconds, while a publish, an import, an undo or an upgrade's step went on. Another server could then write at the same time. A publish could go over another's with no conflict said, or be made twice, and an editor's save could be told as saved and then replaced by an import. The first was told that it had failed, though its content went in.
  - A publish that waits for another of the same page is refused with the conflict, however long the other took.
  - Where a server loses its lock all the same, as when its connection to the database breaks, what it had not finished is undone and it says so. An import whose content is in by then takes the lock again and puts its files in. Before, it deleted the files and media it had brought, though its content went in.
  - A lock held for ten minutes is in the log once, with what holds it.

  **Affected:** sites on Postgres, from 0.100.0. SQLite isn't. No migration and no new command. `docs/architecture.md`, "Bounded holds and waits".

  *Upgrading:* nothing to do. If an import of over a minute said that it failed, look in the list of changes: its content may be in, without its files and new media. Run it again to bring those.
- **An import that was cut short is cleared by importing the same package again (1295).** An import killed once its content was in, with the folder that held its files gone, as in a container of its own, was named by `crombolo health` for good, even after the same package had been imported again. That import now clears it and says so, and so does one that replaces the whole site. An older import is never finished over it. An import run in a container of its own should still keep `.crombolo/transfer` until it has ended.
- **An import that was cut short and then undone stays undone (1322).** An import killed once its content was in, and undone before a server had finished it, had its files put in place by the next server to find its folder, within a minute or at the next start. Nothing said so, and with the folder gone `crombolo health` went on naming the import.
  - The undo ends the import. None of its files come after it, though its folder comes back. Those already in are taken out.
  - An undo that meets a server still installing the import's code waits for it, and after the usual time answers that someone else is changing the content. Nothing is undone then.
  - Undoing such an undo brings the content back, and says that not all files of the import went in and to import the package again. With `-o json` it is `filesMissing`, in `files`.
  - A site that takes each change of another in turn can take an import that was undone or cleared before its files were in. It was refused, as one from before files were recorded. Such a change names only the files that went in. One that is still being finished is refused until it is whole, and the answer says so (`import-not-finished`).

  **Affected:** 0.117.0 and later. No migration and no new command. `docs/content-transfer.md`, "Cut short".

  *Upgrading:* an import undone before the upgrade that a server had still to finish is ended as the site starts.

- **A site that says Postgres in its config file is read there by every command (1289).** With `dialect: 'postgres'` in `crombolo.config.ts` and no `CROMBOLO_DB` set, the site ran on Postgres while some commands opened a new, empty `crombolo.sqlite` in its folder. `crombolo upgrade` upgraded that file and said so, `maintenance pause` said editing was paused while it wasn't, and `status`, `upgrade check` and `audit list` told of an empty site. A command's own entry in the audit log went there too. `content`, `backup` and the site itself were right.
  **Affected:** only a site set up so, on every release up to 0.117.1. One with `CROMBOLO_DB=postgres` in its environment, as the documents have it, was right throughout.

  *Upgrading:* on such a site, delete the `crombolo.sqlite` that was made in its folder, once you have made sure that the site is on Postgres. Then run `crombolo upgrade` and look at what it applies.
- **`crombolo workspace publish` ends once it has published an extension's setting, on Postgres too (1287).** It published, and then went on for five minutes, or for as long as it was left where the extension has routes of its own, so a script waited. Since 0.112.0, on Postgres only. No setting was lost by stopping it.
- **On SQLite, one person's work is not undone with another's (1263).** While one person tried a publish out, or had one refused, what somebody else did in the same moment was done inside it, and undone with it. A workspace they had opened or a page's old address was gone, though the site had said it was done.
  - What is asked while a publish, an undo or an import writes now waits until that has ended, and is then done. Behind a very long one a save can wait as long as that takes; it isn't refused for it.
  - A workspace lost as it was opened left its files, and the next to be opened could answer a server error. They are cleared as a workspace opens, and `crombolo content check` and `crombolo upgrade check` name what is left.

  **Affected:** sites on SQLite, from 0.113.0 to 0.117.1. No migration and no new command. `docs/architecture.md`, "One queue for SQLite".

  *Upgrading:* nothing to do. What was lost so isn't brought back. A proxy in front of the site may give up on a save that waits: it is still done, so look before saving again.
- **A site that can't open its own keys and secrets says so (1267).** What a site keeps secret is sealed with its `CROMBOLO_SECRET_KEY`. After that key was changed, or a command was run on the site with another site's key (1264), `site key` and `site export` said only "unable to authenticate data", and `status` and `health` said nothing.
  - `status`, `health` and `upgrade check` name each thing that can't be opened, and what to do: the signing key, webhook headers, extensions' secret settings, the e-mail key, a sign-in provider's client secret, two-factor sign-ins and shop customers' sign-ins.
  - **`crombolo site key --reseal`** seals the signing key again, given the secret it was sealed with. It is the same key, so the sites that trust it still do. **`crombolo site key --new`** makes another, and says which sites must be given it.
  - `webhooks update --secret-header` replaces a header that can't be opened, where it was refused. A delivery no longer says that the secret key isn't set when it is.
  - **An e-mail is no longer sent without its key.** Where the key kept in Settings couldn't be opened, a message to an address of your own went without it, and the command said that it was on its way. It isn't sent now, and the command or screen says why.
  - `crombolo health` reads the e-mail set up in Settings, as the back office's health check does.

  *Upgrading:* run `crombolo status`. `health` ends with 20 where something can't be opened, which a script may notice. No migration and no new setting.

- **A long undo, delete or import isn't cut off before it is answered (1237).** The site closed the connection of some requests after 10 seconds without an answer: what undoing a change would do, a page or media item moved to the recycle bin, a rollback, *Empty recycle bin*, and `crombolo users revert` and `members revert` on a hosted site. The work went on, so **somebody could be told of a failure for something that was done**, and the undo of a very large change could not be offered in the back office. What publishing a workspace would do was let wait 30 seconds, which isn't always enough either. What somebody signed in asks for is now waited for up to an hour. Visitors' requests, and those of anyone not signed in, keep the 10 seconds.
  **Affected:** sites with changes of many thousands of items, on Postgres above all. No migration and no new command. `docs/operations.md`.

  *Upgrading:* a proxy or load balancer in front of the site has a limit of its own, often 60 seconds. Raise it where changes are large.
- **Nothing starts on a site, or restores over it, while a restore runs (1144).** A server was refused only once the restore had taken its first backup, and only where both used one backups folder, and two restores begun together both ran. So a site could end part one and part the other. Now:
  - A server and a second restore are refused from the moment a restore begins until it is done, whichever backups folder and machine they use. They say which backup is being restored and when that began, and so does `crombolo health`.
  - The servers still running are looked for again once no other can start, and `-o json` lists those.
  - A restore that was stopped is run again at once, as before. Stopped before it had taken its backup, it wrote nothing, and the site starts.

  No migration and no new command. `docs/operations.md`, "Backing up and restoring".

  *Upgrading:* a server or a `crombolo restore` of 0.117 sees only a note in its own backups folder. On Postgres, a server with a backups folder of its own still starts after a restore that was stopped: run the restore again first.

- **A dry run says that a new page's blueprint is gone (1144).** The publishing request's dry run said that the page could be saved or published, and doing so was then refused. A blueprint's id that isn't one is now refused with a 400, there and in the `Crombolo-Blueprint` header. On Postgres it could be a server error.

- **Changing one workflow in Settings leaves the others as they are (1228).** A site deployed with files from before a workflow was changed in Settings goes by Settings. The next workflow saved, deleted, or turned on or off there read them all from the older files again: one made in Settings was removed and what waited under it was withdrawn, so its pages could be published without approval. One changed there went back, and one deleted there came back.
  **Affected:** sites in production whose workflows are changed in Settings and whose code is deployed from elsewhere, in 0.117.1 and before. Now the save changes that one alone, and writes the others into the site's own files as Settings has them. No migration and no new command. `docs/workflows.md`.

  *Upgrading:* look in *Settings*, *Workflows* that each workflow you expect is there: one lost this way is not brought back. Still bring the files the log names into the site's code, as a new version without them removes the workflow.

- **A setting that takes a number refuses anything else (1212).** `CROMBOLO_RENDER_TIMEOUT_MS=10s` left pages with a time limit that was no number, and `CROMBOLO_AUDIT_RETENTION_DAYS=-1` quietly kept 365 days. The site now doesn't start, and names the setting, what it was given and what it takes. The same goes for the number in `crombolo.config.ts`. Every number a setting took before is read as it was. No migration and no new command. `docs/configuration.md` says what each setting takes.

  *Upgrading:*
  - **A site with a mistyped number no longer starts.** Run `crombolo upgrade check` first: it names each such setting, and its JSON lists them in `refusedSettings`.
  - Look at every setting that holds a unit (`10s`, `32MB`) or a word (`never`, `off`).
  - Look for a 0 or a negative number where a setting takes a number above 0, and a negative number or a fraction where it takes whole days. These used the default until now. The settings: `CROMBOLO_LOCK_TIMEOUT_SECONDS`, `CROMBOLO_CLI_TOKEN_MAX_DAYS`, `CROMBOLO_BOOT_ATTEMPTS`, `CROMBOLO_MEDIA_CACHE_MB`, `CROMBOLO_PURGE_AFTER_DAYS`, `CROMBOLO_LINK_MAX_DAYS`, `CROMBOLO_KEEP_SEARCHES_MONTHS`, `CROMBOLO_HEAP_INTERVAL_SECONDS`, `CROMBOLO_COMMERCE_CACHE_SECONDS`, those beginning `CROMBOLO_WORKSPACE_`, `CROMBOLO_MEMORY_` and `CROMBOLO_CACHE_`, those ending `_RETENTION_DAYS`, `_ACTIVITY_DAYS`, `_MEDIA_DAYS` and `_BIN_DAYS`, `OTEL_METRIC_EXPORT_INTERVAL` and `OTEL_TRACES_SAMPLER_ARG`.

- **A workflow sent without one of its parts is refused in words (1236).** Saving an approval workflow through the back office's address for it, without `appliesTo.branches` or a stage's `next`, was answered with a server error. The answer is now a 400 that names each part that is missing. The workflow designer and the `crombolo workflows` commands always send every part. No migration and no new command.

- **A command isn't counted as a server still running (1111).** A `crombolo` command that opened the site was listed as a server until a minute after it ended. So `crombolo status`, `crombolo upgrade`, `crombolo restore`, `crombolo cache rebuild` and the *Servers* health check could name one that had already ended.
  They now name servers only. A command that is still running is held by an upgrade or a pause of editing as before. On SQLite, `crombolo restore` no longer replaces the database file beneath a command that has it open: it is put back in place, as it is under a running server. No migration and no new command. `docs/operations.md`.

  *Upgrading:* a command of 0.117.0 or earlier run just before the upgrade is still named for a minute after it ends.

- **A server that waits for a restart after types are published says so (1109).** After `crombolo types sync` or an upgrade beside a running server, that server takes no writes until it is restarted. That is meant, but it said *Try again shortly*, and the command said nothing.
  - A refused save now says *This server has to be restarted to take the types that were published, so nothing was changed.* The API answers `restart: true` beside it, and the codes are as they were.
  - `/health` has `restart: true`, and `crombolo status` and the *Servers* health check name the server.
  - `crombolo types sync`, `crombolo upgrade` and each other command that applies the site's definitions end with *Restart these servers: …*, and list them as `servers` with `-o json`.

  A server that takes the types up by itself is not named, and still says to try again shortly. No migration and no new command. `docs/operations.md`.

  *Upgrading:* a command that applies definitions beside a running server may take up to seven seconds longer. `crombolo status` exits with 20 while a server waits for a restart.

- **Undoing a change brings back a language it took down (1162).** A page was live in two languages, and a workspace that only took one of them down was published. Undoing that left the language down, with nothing said. It is live again now, for pages and Library items, in Main, in a workspace and with `crombolo revert`. A language that came down since for another reason stays down.
  What an undo sets live again is said before it is made, in the dialog and by `crombolo revert`, which names the languages. No migration and no new command. `docs/changes.md`, "Reverting".

  *Upgrading:* to bring back a language that an undo left down, publish it. A change made before this release that moved a page and took one language of it down, without changing its text, doesn't say so: its undo still leaves the language down.

- **Crombolo's own tests set a site up the way a site is changed (1126).** What a test needs in Main is made in a workspace and published, where it was written there directly. Nothing changes for a site.
  No migration and no new command. For people who work on Crombolo: `docs/testing.md`, "What a test needs in Main".

- **Undoing a restore gives the page its name back (1312).** A page restored beside another of its name is given a free one: *Members* becomes *Members (1)*. Undoing that restore put it back in the recycle bin as *Members (1)* and said nothing of it. It is *Members* again, and the undo says so, in the back office and by `crombolo revert`. A page renamed since keeps its name: the undo is refused and names it, as before. No migration and no new command.
- **Taking back a move or a deletion in a workspace leaves everything in its place (1163).** Among A, B, C and D, a workspace moved or deleted A and put the others in another order. Undoing A and publishing left it after the first of them, not first. It is where Main has it among the others now, for pages, media and Library items, also where a bundle is staged again or a linked workspace's other end undoes it.
  In a linked workspace, what somebody made in an item stayed inside the recycle bin where the item's deletion was undone at the other end and Main had binned it meanwhile. It is at the top level now, where it can be moved. No migration and no new command. `docs/workspaces.md`, "Putting one change back".

- **What one change deleted and a later one restored is in its place on the other site (1164).** B was deleted by one change and restored by another. Staged on a second site in one workspace, the two left B where it had been there, not where it was put. Both sites have the same order now, for pages and media.
- **A change staged after another order keeps that order (1164).** One change put pages in another order, and a later one made or restored a page beside them. Staged in one workspace, the second put them back in Main's order. A second change of the order was refused, as if somebody had put them in order there. All three are taken as they were made now, for pages and media. An order you gave in that workspace yourself is a conflict now, not written over.
  No migration and no new command. `docs/changes.md`.

- **Media published from a workspace is on the site at once (1165).** The server that published went on with the old name or file for a few seconds. What had only been renamed, or given another file, could stay old for longer, on every server, and so could a file in a folder that was moved or deleted. Each is as published now as soon as the publish answers. Other servers have it at their next look for changes, as before.
  The audit log names media changed in a workspace, or by its publish, as media, and a published Library item as a Library item, where both were named as pages. No migration and no new command. `docs/audit-log.md`.

  *Upgrading:* entries already in the audit log stay as they are. To find media changes made in a workspace before this release, look under the category `content`.

- **A published blueprint is no longer announced as a page (1311).** Since 0.70.0, a blueprint published from a workspace sent webhooks `Crombolo.ContentSaved` or `Crombolo.ContentDelete` with its own key, and ran the site's own handlers for them, though no page has that key. It now raises nothing. An open back office also shows a blueprint's new name once it is published, where it kept the old one until reloaded.
  *Upgrading:* a webhook or handler that was used to hear of blueprints no longer does.

- **Media and Library items published from a workspace are announced as what they are (1171).** Webhooks and the site's own handlers heard a publish of media as `Crombolo.ContentSaved`, `Crombolo.ContentMoved` and so on, the events of a page, and nothing as media. A Library item was announced as a page too. Each now raises
  the event a direct change of it raises: `Crombolo.MediaSave`, `Crombolo.ElementPublish` and the others.

  *Upgrading:* a webhook or handler for pages that had been hearing of media and Library items published from a workspace stops hearing of them. Add the `Media` and `Element` events to it if it should.

- **A change that the other site has undone isn't brought from it (1170).** `crombolo workspace open --from` and `crombolo workspace pull --from` offered a change that the other site took from elsewhere, published and undid, as one this site lacked, and could bring the undone work back. It is left out now.
  One undone there that this site still has is named, with the `crombolo revert` line for it. Nothing is undone by itself. A site that has more changes than the 500 it lists is said to have older ones, where this site may lack them. No migration and no new command. `docs/changes.md`.

  *Upgrading:* the other site can stay on an earlier release. If either command brought a change here that the other site had undone, it is named the next time you run it.

- **What is asked before a form's field goes says how many entries answered it (1244).** Removing or renaming a field of a form with entries said "No pages", or no number at all. It now says "3 entries have an answer to it", and a form's type "3 entries were sent with it". The publish screen, a request, `crombolo workspace status` and `workspace publish` say it, and their JSON has `entries`. Nobody is told more of an entry than the number.

- **A site replaced by one at a lower schema version keeps showing what it has (1261).** Types and fields that the site had added since that version were taken for ones still to come. Once it was started again, their fields were empty on its pages, in the Library and in media, a type wasn't offered at the root, and a required field wasn't required. The values were kept. The same happened to a type or field brought back below the version that first added it. What is on the site is now live whatever version it is taken to.
  **Affected:** sites replaced (`crombolo site import --replace`, or a push of a whole site) by a package whose `version` in `schema/schema.ts` is lower than one the site has been at, in 0.117.1 and before. No migration and no new command. `docs/schema-as-code.md`, "since".

  *Upgrading:* nothing to do: an affected site is put right when it first starts on this release. A site that doesn't sync its files as it starts is put right by `crombolo types sync`. Before the upgrade, deploy the site's files at a version above every one it has been at; and give a package such a version before it is exported.

- **A type can take the name another leaves in the same publish (1251).** A type renamed in a workspace with another made under its old name, one renamed to the name of a type deleted there, or two that change names, stopped the publish with a server error. Nothing was changed by it. They are published now. This was so in 0.117.1 too.
  - **Undoing a change that had moved a field's name to another field put the values in the wrong fields.** This was so in 0.117.1 too, for a field renamed with another made under its old name, or two that changed names, where the type's file states no `key`. The undo now gives each field its own name and values back. A page left so by an earlier undo isn't mended: roll it back to a version from before, or publish its values again.
  - Files that rename a data type and give its old name to another no longer save the one over the other. Only files changed by hand, `crombolo types rename` or an import could do this.
  - A page type renamed to a name whose template is there already is refused, and says so. It was a server error.

- **A field renamed in a workspace is told as a rename (1242).** Where a type's file gives its field no `key`, a publish said that the field was removed and another added. It renamed it all the same, and kept its values. It now says so, and still names a real removal beside a new field.
  - A type renamed, whose old name another type takes in the same workspace, is told as renamed and the other as added. It was told as an added type and removed fields.
  - What is accepted by id changes with it: `property-renamed:article.summary` in place of `property-retired:article.summary`. 0.117.1 and before say it the old way.

- **Types are changed in a workspace as they were in Main (1166).**
  - A type that an earlier release left with no file, as its alias can't name one, can be given another alias or deleted in a workspace. It was a 404 there. Publishing other types no longer takes it away, or stops at it.
  - Nothing has to be accepted for a type that nothing is made of, in the recycle bin and in blocks too: a field given another data type, or the type or a field of it renamed or removed. `crombolo types check` no longer calls the first breaking. A template or component that still uses an old name isn't warned of as you publish. A form's type with entries is still asked about (1240).
  - A component with `?` in its path no longer stops the publishes that don't touch it. Such a file can't be loaded, and `crombolo components check` says so.
  - A folder where a type's file should go is refused by its name. It was an error with no reason.

  No migration and no new command. `docs/workspaces.md`, "Types and data types".

  *Upgrading:* nothing to do.

- **A change of Main's definitions is finished when a server stops in the middle of it (1097).** Saving, moving or deleting a type, adding or deleting a language, the address setting and a type's search engine fields each write the database and files. A server killed between the two left one ahead of the other,
  and the next start could take the change back or keep half of it. Now it is noted in the database until its files are in place, and any server of the site finishes it as it starts or within a minute.
  - What follows a publish, such as the schema store, and telling the open workspaces of a conflict, is finished the same way.
  - `crombolo health` lists what isn't finished under *Work cut short*, with why the last try failed.
  - Where the site keeps its schema in a store that refuses a file, the change is saved and the store is given it later. The change was refused before. A store that doesn't answer still refuses it.

  Migration 186, `AddUnfinishedWork`, adds a table and rewrites nothing. No new command. `docs/architecture.md`, "Work that writes the database and files", and `docs/operations.md`.

  *Upgrading:* before going back to 0.117.0, see that `crombolo health` lists nothing under *Work cut short*: that release doesn't finish what this one noted.

- **The undo of an import reaches another copy of the site (1082).** An import, its undo and another import of the same file all had one key. A site that had taken the import said it held the other two already, and stayed as the import left it. Each has a key of its own now, and is taken with its files.
  - The undo of an import, and a second import, have keys of their own in `crombolo changes list` and the remote protocol, where they had the bundle's id. Reporting the bundle's id as served still covers every import of it.
  - Sending an undo that the site is still finishing is refused, saying so (`409 undo-not-finished`). It said that the change was from before files were recorded.

  No migration and no new command. `docs/changes.md`, "An applied bundle's change".

  *Upgrading:* the undo of an import made before the upgrade can be sent too. A second import of one bundle, made before it, still counts as the first: import it on the other site by hand.

- **A Library folder that was deleted or restored is so on the other site too (1078).** A change sent to another site took the items out of the folder and left the folder, empty, with nothing said; a restore left it in the bin. The folder goes now with what is in it, and an undo there brings it back.
  - A folder that has something else in it on the other site stays, and is named before and after the publish.
  - Publishing it asks for the right to delete the folder there.

  No migration and no new command. `docs/changes.md`, "Library folders".

  *Upgrading:* upgrade both sites. One of an earlier release leaves the folder, as before.

- **A page is taken down or put up from Main (1118).** A page open in Main has *Unpublish…* where it is live and *Publish…* where it is down, beside *Edit in workspace* and in its menu in the tree. Each makes a change named after the page and opens it at *Scheduling*, to publish now, at a time or until one. Main stays as it is until then, and a change you leave waits in *Changes*.
  - A page in several languages asks which.
  - Someone who may change the page and not publish it has *Request to unpublish…* and *Request to publish…* in their place (1211). The change it makes is requested of the people who may publish it, or sent for approval where a workflow covers it. Someone who may not change the page has neither.
  - *In workspaces*, at the top of a page, a media item or a Library item, takes the place of the line about drafts. It lists every workspace and change that changes the item, what each does to it, whose it is and its time. One left for more than a week is listed too.
  - `crombolo workspace list --page` says what each does and its time.
  - `GET workspaces/touched/{item}` has `does`, `state`, `stands` and `goLive` on each.

  No migration and no new command: `content unpublish` and `content bring-back` with `--workspace`, then `workspace publish`, do the same. `docs/workspaces.md`, "Main in the back office".

- **A publish leaves alone what Main and the workspace agree on (1141).** An item moved to the same place in both keeps the place among the others that Main gave it, where the publish put it last.
  - A workspace that put items in order is published though Main has deleted one of them since. The rest take the order given, and that one stays in the recycle bin. The publish was refused before. One the workspace also changed is still asked about.
  - Moving a page to another workspace is refused where other pages were moved into it, and names them. Those moves were dropped before, unsaid. The refusal for a page with pages below it names them too.

  No migration and no new command. `docs/workspaces.md`.

  *Upgrading:* nothing to do.
- **A workspace's trees have Main's empty folders** (story `1167`), so a type can be made in one. They are made, renamed and
  deleted in Main: a folder of forms made in a workspace was answered as made and not kept, and is now refused. *History* of a page made in a workspace offers its languages, and a field that is read only takes nothing from the keyboard.
- **`crombolo media import --dry-run` says what the import would do** (story `1128`), also where files of one kind are made
  as one media type at the top and as another in folders. It was refused at the first such file in a folder not made yet.
- **A field renamed in an upgrade keeps its old name for the servers still running** (story `1127`), also where the new files
  use that name for another field. The other field waits for the cut-over, and `crombolo upgrade` lists it. A field retired
  because a renamed one took its name is now reported.
- **A field given another editor converts every value once (1142).** Three cases were missed. What a workspace typed in a field it gave another editor could be read wrongly there once Main gained the same item, by an import for one. A block in a field only a workspace has was left out when Main changed a field of its type: the change is now refused, naming the item, where the block has a value that can’t be converted. And after `crombolo upgrade --force`, a value that couldn’t be converted was still shown in its old form where both editors store values alike, as formatted text made a text area does: the field now reads empty, as the guide says, and the old value is in the item’s history. A value forced by 0.117.0 stays as it is: clear it, or type it again.
- **A workspace’s code isn’t saved while editing is paused (1239).** A template, component, stylesheet, script or dictionary item could be saved, renamed or deleted in a workspace during a pause, where Main refused it. It is now refused there too, with the reason. In 0.117.1 and before, one saved while a backup was put back was answered as saved, and could then be gone with the database that was replaced; one saved during an upgrade could be written over by it. If you paused editing for either, look at what was changed in open workspaces meanwhile.
- **A page still used in Main isn’t staged for deletion (1213).** Where another site’s change deleted a page, media item or Library item, a use of it in Main was missed if a short value held its key without dashes, and on Postgres if the key was in upper case, in Main or in a workspace. The deletion was then staged as if nothing used it. Every form is now found, and the change says what still uses the item.
- **Every command says when a restore was cut short (1230).** Where `crombolo restore` was stopped partway the site didn't start, but a command that opens the database itself did as asked: `content show` answered from a site that was part one and part the other, and what `users`, `domains` or `maintenance` wrote was gone from the site once the restore was run again. It was in the backup that the second restore takes first, listed as “partly restored”. Now each is refused, those that only read too, with what to run.
  - `restore`, `backup`, `backup list`, `health` and `status` go on, change nothing in the site, and say so. A backup taken then is listed as “partly restored, …”.
  - *Upgrading:* a script that runs a command while a restore is running, or after one that was stopped, now fails there with `refused`. No migration and no new command. `docs/operations.md`, “Backing up and restoring”.
- **A server on older files no longer takes away what was published since (1245).** A server with a disk of its own, or started again from its image, could lack a template, component, stylesheet or script published in the back office since. As it started, or as somebody opened a workspace there, the site recorded *Changed outside the back office*: the file deleted, or put back to its earlier text. Workspaces opened there then had the older files, and one opened on another server recorded the opposite. No file was removed from another server, and the texts are kept in those changes. This has been so in 0.117.1 and before. Such a server now records nothing of the files it is only behind on, and names them once in its log.
  - A file changed, put back or deleted by hand in a site's folder is recorded as before. Each folder now keeps a note of the files it has had, `.crombolo/files.json`, which is in no change, export or deploy.
  - **`crombolo types sync` now records the site's files,** as its documentation said and it didn't, by the same rule as a start: what is new in the folder, and nothing it is only behind on.

  No migration and no new command. `docs/changes.md`, `docs/operations.md`.

  *Upgrading:*
  - The first start in each folder writes the note. Until it has, an earlier text or a missing file there is left and logged, not recorded; anything new is recorded as before. So start each site once on 0.118 before you put a file back or delete one by hand.
  - If you deploy an image and count on a start to take a template away, or to put an earlier one back, make a change of it instead: delete it in a workspace, `crombolo site import … --delete-file`, or `crombolo site deploy` for an earlier text.
- **A remote import whose options can’t be read is refused (1210).** A package sent to a site with a `Crombolo-Options` header that was cut short or wasn’t JSON was imported as if it had no options, even where it was sent only as a check. It is now refused with a 400 and nothing is written. The same holds for a members or users file whose options are JSON but not an object. What `crombolo` sends was right already; this is for other clients, and for what is changed on the way.
- **A remote import’s option of the wrong kind is refused (1253).** An option sent with a value of the wrong kind, such as `"dryRun": "true"`, was taken as not given, so a check sent that way was imported. A package, a members file or a users file sent so is now refused with a 400 that names the option, and nothing is written. `null` is refused too: leave the option out instead. An option the site doesn’t know is still ignored. What `crombolo` sends was right already.

## v0.117.1 — 2026-12-31

Tried beside 0.117.0 and 0.116.0.

Migrations: none.

- **A page taken down with those below it, in a workspace, takes the pages the workspace has there (1271).** *Unpublish* with the pages below, and `crombolo content unpublish --descendants`, went by where Main has the pages. One the workspace had moved out was taken down too, one it had moved in stayed live, and one it had deleted refused it all. They go by the workspace now. No migration.

  *Upgrading:* pages taken down before are as they were left. Look in a workspace still open where pages were moved and then taken down with those below them.

- **A page made and then taken down stays down on the other site (1203).** Where one change made a page or a Library item and a later one took it down, and both were staged into one workspace on another site, it was live there once that was published, and the preview said it would be. So was one language of several that was taken down.
  It now arrives down, as it does where the changes are published one at a time, and the preview says so. 0.116.0 got this right only by luck: a change fetched once the page was down said it was never live. No migration and no new command. `docs/changes.md`, “Several changes staged into one workspace”.

- **A draft saved in Main isn’t made live on the other site (1207).** Where one change made a page and a later one was a draft of it that nobody had published, and both were staged into one workspace on another site, the draft was live there once that was published.
  The draft is now left where it was written, and the answer says so, as it does where the changes are published one at a time. 0.116.0 had the same fault. No migration and no new command. `docs/changes.md`, “Several changes staged into one workspace”.

  *Upgrading, for 1203 and 1207:* if you staged several changes into one workspace on 0.117.0 or before, look on the other site for a page or Library item that is live there and is down, or a draft, on the first. Unpublish it there, or publish there the text that is live on the first.

- **A site in production starts again after a workflow is changed in Settings (1224).** Where a site in production lets its definitions be changed on it, saving, turning on or off, or deleting a workflow was taken, and the next start was refused: *the definitions changed without a new version*. By the code, every release since 0.13.0 did so.
  The site now starts. A type changed by hand without a new version is still refused. No migration and no new command. `docs/workflows.md`, “Where workflows are set”.

  *Upgrading, for 1224:* a site whose start is refused this way already is still refused after the upgrade, as it can’t tell a workflow from another change. Check that nothing but workflows was changed in its files, raise `version` in the site’s `schema/schema.ts`, from `1.0.0` to `1.0.1` say, and start it. A deployment with a newer `CROMBOLO_SCHEMA_REVISION` does the same. If a workflow was changed on a site that hasn’t been started since, do this as you upgrade it, as that is its next start. A deployment of files from before a workflow was changed in Settings still starts, at the same version and revision, and the workflow in Settings still applies: the log warns and names the file to bring in. Bring it into the site’s code before you change another workflow there or deploy a new version, as either removes it without the file. Once the site has started on files that have it, the older files are refused.

### Known faults, not fixed in this release

- **A language or a Library item unpublished in Main can stay live on another site (1216).** This touches a site that takes from another what was done there since a time, rather than its changes one by one: `changes/since` in the remote protocol, which no command uses. Meant for 0.118.0.
  What stays live there: a page’s language unpublished while another stayed live, and a Library item unpublished in one language or in all, edited as well or not. A page unpublished whole comes down. By the code, 0.116.0 had this too, and for a page unpublished whole as well.
  After taking changes this way, look on the receiving site at each language and Library item that was unpublished in Main on the first, and unpublish by hand what should be down.

## v0.117.0 — 2026-12-31

Tried beside 0.116.0.

- **What a workspace typed in a field it gave another editor is published (1130).** Where Main’s field was given the same editor first, in Main or by another workspace, the workspace showed Main’s value again and its publish left out what was typed, with nothing said. Two workspaces published together could lose it the same way.
  It now stays in the workspace and is published. No migration and no new command. `docs/schema-as-code.md`, “A field given another editor”.

- **Saving or publishing a type is quick on a site with many of them (1101).** It took longer with each type a site gained: 10 to 15 seconds was reported from a hosted site of some 60 types and data types. Each save read every type one by one, and each publish, and each
  change received from another site, wrote every type again. The more types, and the further the database is from the server, the longer it took: one change staged on a site of 200 types sent 23,000 statements to the database, and now
  sends some 300. In the benchmark on Postgres, at 200 types, a save went from 2.6 s to 0.15 s and a publish from 2.5 s to 0.5 s. A publish still reads and checks all the types, so it is a little slower with more of them. **Affected:** sites that change types while running, most of all those with many types or a database on
  another machine. No migration and no new command. `docs/performance.md`, "Saving and publishing a type".

  *Upgrading:* nothing to do. A longer time-out set on a proxy for this can go back to what it was.

- **A site's own content files are applied to it after a picture was uploaded (1108).** Once a picture or a file had been uploaded, by hand, through the Management API or with `crombolo media import`, what `crombolo content export --all` wrote was refused by
  `crombolo site apply` on the same site: *its umbracoFile differs from the bundle's*, for each upload. Nothing was lost, and nothing was applied. A file that is the same as the one the site has is now taken as it is and stays at its
  address. One that differs is still refused, naming it. **Affected:** sites that keep their content in files and take uploads. No migration and no new command. `docs/bundles.md`, "Media".

- **A publish leaves alone a field that Main gave another editor (1131).** A workspace whose copy of the type still had the old editor could empty the field in Main, or save it in the old editor’s form, on any page it changed, without having touched the field.
  The field now stays as Main has it. What the workspace did type in it is converted as it is published, and the publish is refused, naming the item and why, where Main’s field can’t hold it. No migration and no new command. `docs/schema-as-code.md`, “A field given another editor”.

  *Upgrading:* nothing to do.

- **A restore that was stopped loses nothing when it is run again, and no server starts meanwhile (1136).** `crombolo restore` run again after it was stopped took no backup, so what was saved to the site in between was in none. It now takes one, listed as “partly restored”,
  and still names the first as the site as it was. A server also started on a half-restored site where the restore had been stopped in another container less than an hour before, or was still running. None starts now until the restore is done, and `crombolo health` names it.
  `crombolo restore -o json` has a new `partly`, the backup of what the stopped restore left. No migration and no new command. `docs/operations.md`, “Backup and restore”.

  *Upgrading:* nothing to do. A process manager that starts the site while a restore runs has to try again until it is done.

- **Undoing an import puts back who may see the pages made from a blueprint (1137).** An import that changed the rule a blueprint keeps for its pages didn't note it, so the undo left the import's. A file that leaves out members' usernames also dropped those the blueprint had here.
  An import into a workspace was stopped by a conflict where a blueprint had such a rule. No migration and no new command. `docs/content-transfer.md`, “Pages' rules”.

  *Upgrading:* nothing to do. An import made before this release still leaves the blueprint's rule when it is undone: delete the blueprint and make it again from its page.

- **Emptying the media bin keeps what a workspace made there (1132).** Where a workspace had taken a folder out of Main’s recycle bin and uploaded pictures into it, `crombolo recycle-bin empty --media` in Main deleted the pictures for good, with their files. So did emptying a bin of more than 5,000 items.
  They now go to the workspace’s top level, marked as having lost their place, as pages do. No migration and no new command. `docs/data-model.md`, “Emptying the media bin”.

  *Upgrading:* nothing to do.

- **Undoing a change of order leaves what came there since in its place (1133).** A page put first after the change lost that place when the change was undone, so another page could become the home page. Undoing that undo was then refused, though nobody had changed anything.
  Publishing a workspace that puts items in order could also leave two of them at one place, where one had come there in Main since. No migration and no new command. `docs/changes.md`, “Reverting”, and `docs/workspaces.md`.

  *Upgrading:* nothing to do. If an undo has left pages in the wrong order, put them in order again.

- **Words kept as an import is undone are all kept (1134).** `crombolo site revert --resolve dictionary=skip` deleted dictionary items where one changed since had been moved into another that was going back into it. Both now stay, with all that is in them. No migration and no new command. `docs/content-transfer.md`, “The revert”.

  *Upgrading:* nothing to do. The run’s folder has the dictionary as it was before such an undo, and undoing the undo puts it back.

  *Upgrading:* nothing to do. An apply that was refused for this goes through as it is, without `--resolve`.

- **A branch written as content files stays where it is when it is applied again (1085).** Files written with `crombolo content export --root` for a branch lower down the site don't say what it was under. `crombolo site apply --resolve-all=take-bundle` could move it to the top level, with new addresses, and was refused where its type isn't allowed there.
  It now stays under the page it is under here, unless that page is one of the files too. No migration and no new command. `docs/bundles.md`.

  *Upgrading:* nothing to do. A branch moved this way is put back with `crombolo content move`, or by undoing the import.

- **A server stopped in the middle of something leaves the site whole (952).** A crash or a deploy at the wrong moment could leave a renamed or moved page without the redirect from its old address, a media file with no item or a deleted item’s file still public,
  an import with its pages in and not its files, and a restored site that was half one and half the other. The next start now finishes what had begun or takes it back, and a running server does so within a minute for an import or an undo that was stopped beside it.
  **A restore that was stopped is the one thing a person has to finish:** the site doesn’t start until `crombolo restore` has been run again, and says so. `crombolo health` has a new check, “Work cut short”, that names whatever is still to finish.
  A backup that was stopped is no longer listed as one. No migration and no new command. `docs/content-transfer.md`, “Cut short”, and `docs/operations.md`, “Backup and restore”.

  *Upgrading:* nothing to do. A restore that fails once it has begun to write, as well as one that is stopped, now has to be run again before the site starts. On SQLite, a restore is refused while a server is still writing to the database.

- **A field published on one server is shown by all of them (1066).** On a site of several servers, only the one that took a publish of types showed the new field. The others left it out of their pages, said nothing in `/health`, and refused saves, until they were restarted.
  **A server restarted on files from before the publish, or with no `schema/` folder, did so for good.** Every server now takes up what another published, saved, imported or undid within seconds, and brings its own type files to it. A deployment’s newer files still wait for each server to be deployed.
  `/health` has `catchingUp`, and `content.behind` is true until a server has caught up. A type file changed by hand on one server is left as it is, and named. No migration and no new command. `docs/operations.md`, “Types published on one of several servers”, and `docs/schema-as-code.md`, “Raised by a server”.

  *Upgrading:* restart every server on this release. Types published before it count as deployed, so a server whose own files are older than those needs them deployed once more.

- **An undo of an import that was cut short is finished (1064).** `crombolo site revert`, or a server undoing an import, puts the pages back first and then the files, types, dictionary, code and media files. Stopped between the two, it left pages whose types were gone, and running it again was refused.
  The next start of the site finishes it now, and so does the same command run again, which says so and undoes nothing else (`finished` with `-o json`). `crombolo content check` names a page left without its type. No migration and no new command. `docs/content-transfer.md`, “Cut short”.

  *Upgrading:* nothing to do. An undo that an earlier release left halfway isn’t known to be so: undo that undo, and start again.

- **What happens at the same moment comes out right (1042).** Two first visits to a new site at once could answer one of them with an error. Every setting the site keeps is now written so that any number may write it at once, and the first to make one is who made it for all.
  A page or file saved while its change was being moved to another workspace lost that edit. It now stays in the first workspace as well, and the dialog and `crombolo workspace copy --move` say so (`changedSince` with `-o json`).
  A site’s own SQL step with `kind: 'contract'` always stopped `crombolo upgrade`, as it had no way to name what it removes. It names it with `removes`, and is refused as it is read where it doesn’t. No migration and no new command. `docs/workspaces.md`, “Copying a change to another workspace”, and `docs/data-model.md`.

  *Upgrading:* a site with such a step couldn’t be upgraded; add `removes` to it.

- **Checking Main starts no compiler (1058).** `crombolo changes check`, and the check of Main after a publish, started the TypeScript compiler, waited for it and dropped its answer. It takes some 650 MB, so on a small server the site could be stopped for memory. Neither that check nor a workspace’s starts one now, and both report what they did.
  A site in development, which does check types as files change, runs one check at a time, and where it knows its memory limit starts one only with 700 MB of it free; otherwise it says that types were not checked, and why. `crombolo components check`, `crombolo types check` and `crombolo upgrade definitions` check types as before. No migration and no new command.
  `docs/changes.md`, “Main checked since a change”, and `docs/writing-components.md`, “The development loop”.

  *Upgrading:* nothing to do.

- **A workspace that deleted something with what it had made in it can be published (1086).** Where Main had moved the same thing to its recycle bin, publishing asked for an item to be moved that the workspace no longer showed.

  *Upgrading:* nothing to do.

- **An undo says when a page can’t be live again, and deleting out of the recycle bin leaves the rest whole (1084).**
  Undoing a change that took a page down, while what the page is in is in the recycle bin, didn’t put it back live and didn’t say so. The undo, and its preview, now name the page: publish it once it is out of the bin.
  Deleting one item for good out of a page or folder in the recycle bin left other pages there marked as published in their languages. `crombolo content check` called that damage. Visitors never saw them. No migration and no new command. `docs/changes.md`, “Below what went to the recycle bin”.

  *Upgrading:* if `crombolo content check` says that something in the recycle bin is “marked as published in this language, and isn’t published”, restore or delete what it is in and the finding goes.

- **Work reopened by an undo is shared with who had it (1072).**
  Undoing a change with its work reopened gave the new workspace to whoever undid it, and to nobody else. It is now shared with the owner, members and groups of the workspace that was published, and every editor may look at it if they might look at that one. Whoever undid it still owns it.
  Undone by an API client, it belongs to the owner of the one that was published, who can share it. If they have gone, it belongs to somebody else who had it.
  Several workspaces published together are reopened as one, so only somebody who was in every one of them is given it.
  The undo’s answer and `crombolo revert --to-workspace` say whom it is shared with (`shared`), and the audit log has it. No migration and no new command. `docs/changes.md`, “Who has reopened work”.

  *Upgrading:* nothing to do. Workspaces reopened before are as they were: share those by hand.

- **A release asks about what its workspaces do to each other (1027).**
  Two workspaces with different times for one page, or one deleting a page the other adds to, were refused in a release with nothing on the screen to agree to. What comes of the others is now in the release’s list to accept, naming both workspaces, and holds if you agree to it as you schedule the release.
  A dry run of a release, or of several workspaces together, says everything there is to accept at once; it used to stop at the first.
  Blocks changed in different languages of one field are published together, as they were one after the other. They are no longer a conflict in a release.
  Where a workspace’s order of pages or media replaces one Main was given since, that is said before it is published: on the screen, in a dry run and in the answer’s `warnings`. No migration and no new command. `docs/workspaces.md`, “Releases”.

  *Upgrading:* nothing to do. A release that waits because of blocks changed in different languages is ready once it is looked at again.

- **The docs say who may publish a change to a protected field (992).**
  A field with a permission of its own, or one every language shares, is asked about as it is saved, and not again when the workspace is published. That is how it was; the docs said otherwise. Where a second person must agree to a value, use a workflow. `docs/permissions.md`.

  *Upgrading:* nothing to do. If you relied on what the docs said, cover those pages with a workflow.

- **Smaller faults in what a person is told and given (1019).**
  Publishing, scheduling, taking down or saving a page that somebody may not open is answered as for a page that isn’t there. So is making one under such a page.
  With a workspace open, a media or Library item is checked before it is saved against the type as the workspace has it, and what is above it is named as it is there.
  `crombolo content new`, `content update` and the block commands say with `--dry-run` whatever would refuse the command itself: a permission, a workflow, a required field.
  An extension’s preview can publish a page twice for somebody who may publish and not change pages.
  An extension downloaded by somebody without *Members* leaves out the names of the members a page is for, and the Created view says for how many pages. A page it brings to a site that has no rule for it stays closed until members or groups are chosen there. No migration and no new command. `docs/permissions.md`, `docs/bundles.md` and `docs/content-transfer.md`.

  *Upgrading:* **a script that runs one of those commands with `--dry-run` now fails where the command would,** with the same words and exit code; it used to succeed. An extension somebody without *Members* downloaded earlier may name members: look before you pass it on.

- **Media and Library items moved by hand are taken from a site only by who may open them where they were (1067).** *Pull* gives someone limited to a folder what was edited since a time only where they may open it now and where it stood then. A move by hand of a media item, a Library item or a Library folder was not counted, so it was judged by where it is now. It is now judged by both, with what is in a moved folder. No migration and no new command. `docs/permissions.md`, “Recorded changes”.

  *Upgrading:* nothing to do. For a move made before the upgrade, or a time that the audit log no longer goes back to, nothing says where the item was: someone limited to a folder is then refused, and somebody who may open all media, or the whole Library, can take it.

- **Publishing a workspace that put items in order leaves one alone that has moved since (1071).** Where a page or media item had been moved in Main after a workspace put it in order with its neighbours, the publish gave it that number where it now was, so it could go first among pages the workspace never touched. It stays where it was moved to. No migration and no new command. `docs/workspaces.md`.

  *Upgrading:* nothing to do. An order that an earlier publish changed stays as it is; sort those items again where it matters.

- **A site that has been in use is upgraded before each release (954).** Until now an upgrade was tried on a new site. Before a release goes out, a site worked in on each of the last two releases is now upgraded to it: with workspaces open, waiting, approved and scheduled, changes to undo, things in the recycle bins, and people limited to
  part of the site. What it found is mended:
  - On a site in production whose types are changed on the site itself, `crombolo types … --workspace` was refused, *the definitions changed without a new version*, though publishing the workspace gives them one. It is now done. Where types change only with a deploy it says so.
  - Where several types had a problem, `crombolo types update` was refused for each because of the others. With `--no-apply` they are now changed one after the other.
  - A command on SQLite could stop at once with *database is locked*, reading too, as another command ended. It now waits.
  - `crombolo upgrade` said `schema   undefined +` where it had changed no types. It says that they are up to date.

  No migration and no new command. `docs/packaging-and-upgrades.md`, “A lived-in site upgraded”.

  *Upgrading:* nothing to do.

- **A site on Postgres goes on without an error once its database is put back (1073).** For some seconds after `crombolo restore`, or a restore with Postgres’s own tools, visitors could get an error page: each connection still had statements made for the tables before. Reads are now asked again, and visitors get their pages.
  The same holds beside an upgrade that changes a table. A save caught at that moment may still fail; nothing of it is left, and it goes through when tried again. No migration and no new command. `docs/operations.md`.

  *Upgrading:* nothing to do.

- **A long import of media goes on though a type is saved beside it (1074).** Each file after the save was refused with *This server is at schema 1.0.0+0 but the database is at 2.0.0+0; writes are refused until it is upgraded*, here and with `--profile`. They now go in, as the types are by then.
  Where the media type that files of one kind were made as is changed or removed meanwhile, the import stops at the next of them and names the file and the type. What went in stays, and running it again goes on. A site’s script that makes many changes, linking members, and the import of products had the same fault. No migration and no new command. `docs/operations.md`.

  *Upgrading:* nothing to do.

- **The check of types finds a field that varies by language however far down, and a renamed field is said once (977).** A type that doesn’t vary by language could be composed of a composition whose own composition has such a field, and nothing refused it. The check, a save and an import of types now do, with the way to the field: *"intro" has a field that varies by language, "Opening words" (hero -> intro), so this type must vary by language too*.
  A field renamed in its file was said to be both added and *retired*, as if it had been removed. The sync now says *renamed article.summary to intro*, and counts it neither as added nor as retired. No migration and no new command. `docs/schema-as-code.md`.

  *Upgrading:* **a site with such a type doesn’t start until the type is changed.** `crombolo types check` from this release names each. Add `variesByCulture: true` to the type’s file, or take the composition off it with `crombolo types update <alias> --decompose <composition>`. Where it names several, add `--no-apply` to all but the last.

- **An open workspace is taken whole (1083).** A page or Library item made or copied in a workspace that is sent to another site before it is published here stayed a draft when it was published there. It now goes live there, as it does here. A Library folder that a package brings into the
  workspace goes with its items; they landed at the top level. The same workspace ends the same whether it is sent open or once published, and so does one linked to another site's. No migration and no new command. `docs/changes.md`, “Between sites”.

  *Upgrading:* upgrade the site that the workspace is sent **from**. **A page made in a workspace now goes live on the other site when that publishes it,** where it was left for somebody to publish. In a workspace sent before the upgrade it still arrives as a draft, and the answer says so: send it again, or publish the page there.

- **An edit published in Main arrives on the other site (1075).** On a page in languages, what was saved as a draft and then published never reached a site that takes changes from this one, and nothing said so. It now goes live there, in each language published
  and for what they share. The same edit no longer gets in the way of what is done to the page next:
  - A page with a draft that both sites have can be changed in a workspace without a conflict.
  - A page with a draft that the other site was never sent can be moved to the recycle bin, deleted, and changed again.
  - A page brought back by an undo, live with a newer draft, is live there with its draft; it was a draft alone.

  A draft that somebody wrote on the other site is still a conflict, and is never replaced unasked. No migration and no new command. `docs/changes.md`, “Between sites”.

  *Upgrading:* upgrade the site that changes are taken **from** for edits to arrive, and the one that **takes** them for there to be no conflict. **An edit missed before the upgrade isn't sent by itself:** take the change that published it again if it wasn't applied,
  or publish the page once more on the first site. To find them, compare pages in more than one language on both sites.

- **What is taken down on one site stays down on the other (1076).** Three things went live again, or stayed live, on a site that takes changes from another copy of the site:
  a language taken down, with the next change to the page; a page whose publish was undone; and a page taken down, put back by an undo, and taken down again by undoing that. Each is now as it is where the change was made.
  An undo that puts an earlier version live also brings the draft it leaves beside it. Whoever publishes that needs the right to edit the page, in each language the draft changes. What is down on the other site alone still stays down. No migration and no new command. `docs/changes.md`, “Between sites”.

  *Upgrading:* upgrade the site that changes are taken **from**; the draft beside what is live needs the other one upgraded too. A page that went live by mistake before the upgrade is not taken down for you: look for pages and languages that are down on the first site and live on the second.

- **Undoing an undo puts an item back in its place in the order (1070).** Where a page or media item had been copied or moved there since, the one put back went after it. It now goes before it, as it stood. No migration and no new command. `docs/changes.md`, “Reverting”.

  *Upgrading:* nothing to do. Undoing an undo made before the upgrade still puts the item last.

- **An undo doesn’t bring back what its own edit made and deleted, and a workspace’s versions can be kept (959).** A page made and deleted for good in one edit came back as a draft when that edit was undone. It stays gone, and the undo names it.
  *Prevent cleanup* on a version saved in a workspace said the version could not be found, and on a Library item it did nothing, in Main too. Both now keep the version. No migration and no new command. `docs/changes.md`, “Reverting”.

  *Upgrading:* nothing to do. An edit made before the upgrade is undone as before.

- **`crombolo recycle-bin empty` empties the Library’s recycle bin too (944).** It emptied pages and media, and could say *The recycle bin has nothing to delete* with Library items still in it. It now takes the Library’s items and folders as well, or those alone with the new `--library`, with `--older-than`, `--dry-run` and `--yes` as for the others.
  It asks for the right that the Library’s own button asks for, and says so where the Library’s bin stays. It works here and with `--profile`. No migration. `docs/operations.md`, “Undoing a change”.

  *Upgrading:* **a script that runs `recycle-bin empty` now deletes what is in the Library’s bin.** Name `--content` or `--media` to leave that. A hosted site on an earlier release refuses the command without one of those two, and deletes nothing.

- **Media deleted for good can be undone (943).** A page deleted for good could be brought back from *Changes*; media could not, and its file was deleted at once. Deleting media for good is now a change: one item, a folder with all below it, or the whole recycle bin.
  Its undo brings back each item with its file, versions, names and who may see it, in Main or in a workspace, here or with `--profile`. The files are kept for 30 days, where nobody is served them; after that an undo says that they are gone before it does anything. Set `CROMBOLO_DELETED_MEDIA_DAYS` for another time; `0` deletes them at once.
  Media deleted by a publish has its files kept for the same time and then deleted; they were never deleted before. `crombolo recycle-bin empty --media --permanently` deletes the files at once, with those still kept of media deleted before. No migration. `docs/changes.md`, “The files of deleted media”.

  *Upgrading:* the media store holds the files of deleted media for 30 days longer than before, under `.deleted/`. **If your store serves its files itself, as a public bucket does,** close that folder to the public where you can. To free the space or to erase a file at once, use `--permanently`.
  The files that earlier publishes left behind are kept for 30 days from the upgrade and then deleted, unless something still uses them.

- **What was in the recycle bin by itself goes back there by itself (1065).** Undoing the move of a Library folder to the bin also brings back what had been binned out of it by itself. Undoing that undo put it in the bin inside the folder; it is at the top of the bin again, where it was.
  No migration and no new command. `docs/changes.md`, “Reverting”.

- **An undo gives a page or media item its place in the order again, however it is undone (1059).** Where the items beside it had been sorted since, an undo in a workspace and `crombolo site revert` put it after the one that had taken its place. Both now put it before, as an undo in Main does. No migration and no new command. `docs/changes.md`, “Reverting”.

- **An undo after a later step says what it leaves, and loses nothing (1060).** Undoing a move to the recycle bin named nothing that had been moved out of there since, or binned by itself; it now says what it leaves where it is. Undoing the restore of a media item that had gone to the bin again with its
  folder said it was done and did nothing; it is refused, as for pages. What was changed in the bin and deleted from it comes back live as it was, with that text as a draft, and a page with a newer draft comes back where it was, not at the top level. No migration and no new command. `docs/changes.md`, “Reverting”.

- **What is done to one item arrives whole on another site (1043, 1045, 1044, 1040).** **A page moved and taken down in one workspace stayed public on the site its change was taken to,** at its old address, though the change said it was applied. **An edit to something in the recycle bin took it out of the bin there.**
  Both now arrive as they were done, for pages, media and Library items, in one language or all. A draft in a language that isn’t published arrives as a draft; it was left out, and the page couldn’t be deleted there later. What was edited, moved or closed and then deleted in one workspace goes as a deletion alone, from an open workspace too, where a deleted media
  or Library item wasn’t sent at all. A change that does nothing of what it holds now says so, and isn’t counted as applied, so it can be taken again. No migration and no new command. `docs/changes.md`, “Between sites”.

  *Upgrading:* upgrade both sites, the one that receives first. **Then look for a page left public, or something that came back out of the bin,** on each site that takes changes from another: export the site the changes come from with `crombolo site export`, and on the other run
  `crombolo changes stage <file> --into check --source <name> --base now --prune --dry-run`. It names every item that differs, and those the first site no longer has, and writes nothing. Take down, move or delete what it names, or run it without `--dry-run` to do so in a workspace.

- **An item edited on the site that takes a deletion isn’t deleted there without a word (1129).** Where a page, media item or Library item had been edited on that site, and a change taken from the other site had written it since, a deletion taken next put it in the recycle bin and said nothing of the edit.
  It is a conflict again, *was changed here since*, as in 0.116.0. No release had this fault. No migration and no new command. `docs/changes.md`, “Between sites”.

- **What is named in several languages is compared by those names (1048).** A change that deleted or edited a page, media item or Library item in several languages could be refused on another site, *“…” was changed here since*, though nobody had touched it there, and every retry said the same.
  The two sites had taken its name from different languages. Its name in each language is compared now, and what is said of an item names it in the site’s default language. No migration and no new command. `docs/changes.md`, “Between sites”.

  *Upgrading:* upgrade the site that receives. Then take again a change that was refused so.

- **What is only in the recycle bin doesn’t stop a change from another site (1041).** A change that removed a type was refused where the only items of it were in the bin, and one that deleted a picture where only a page in the bin used it. Both now go through. The items stay in the bin, and the publish view names them.
  An item or a use anywhere else still stops the change, and is now named. An item whose type is gone can’t be restored until the type is back, and says so. `crombolo recycle-bin list` and `restore` say what an item would come back without: its type, or what it uses that is in the bin too.
  Undoing a replace puts back the types it removed whatever version its file had, where an undo of a newer one left the pages without them. An item whose type the undo doesn’t bring back is asked about before anything is changed. No migration and no new command.
  `docs/changes.md`, “Between sites”, and `docs/content-transfer.md`.

  *Upgrading:* a change to a site is now refused if it deletes something that a workspace open there uses. Drop the use in that workspace, or close it. `crombolo recycle-bin list -o json` gives `lacks` for an item that lacks something.

- **Nothing made in a workspace is left out of every list (1050).** A page or media item made in something a workspace had taken out of Main’s recycle bin, and then binned there again, **was in no list**: not in the tree, nor in the recycle bin.
  So was one made in something that was moved into what Main then put in the bin. The first is now in the workspace’s recycle bin with what it was made in; the second is at the top level of the workspace, where Changes says that it has lost its place, and goes back if Main restores that. No migration and no new command. `docs/workspaces.md`.

  *Upgrading:* nothing to do. An item already lost from the lists is named by `crombolo content check`.

- **A workspace keeps its own name for what it sets to go live (1051).** A page or Library item that a workspace had taken down, and Main renamed meanwhile, took Main’s new name when the workspace set it to go live again, without a word. It keeps the name it has there. No migration and no new command. `docs/workspaces.md`.

  *Upgrading:* nothing to do.

- **An import under something that isn’t there is refused (1052).** Imported in a workspace, under something only another workspace has, a package was said to be done and nothing arrived. It is refused before anything is opened or written, *What it is imported into isn’t here. Choose another place.*, from the back office, the command line and the Management API. No migration and no new command. `docs/content-transfer.md`.

  *Upgrading:* a script that applies a package this way now fails.

- **What is brought back in a workspace goes live, or is refused (1055).** A page or Library item taken down in a workspace, and then in Main too, was said to be brought back there, and stayed down when the workspace was published. It now goes live with it, once the question that Main took it down since is
  accepted. Beneath a page that is down it is refused, as publishing it in Main is. No migration and no new command. `docs/workspaces.md`, “What goes live”.

- **Updating from Main asks about languages only where both changed them (1002).** On a site with no `schema/languages.ts`, a workspace that added or changed a language was told by *Update from Main* of a conflict nobody had made. Answering it was refused with *That file has no conflict to answer*, and what Main had changed in its languages wasn’t taken.
  It now takes what Main changed and asks only where both changed the same. No migration and no new command. `docs/workspaces.md`.

  *Upgrading:* nothing to do. Update an open workspace that shows the conflict once more, and it goes.

- **A change copied to another workspace keeps where it was moved to (970).** A page, media or Library item moved to the top level, or beneath a page only the first workspace had, was copied or moved to another workspace without its move, and the answer said that it was done. **With *Move*, the move was then undone in the first workspace too.**
  It now arrives where it was moved to, and a page only the first workspace has comes along, named in the question. Where it can’t be put there, as that is deleted or in the recycle bin in the second workspace, the copy is refused with both names and neither workspace changes.
  An item that was made in the first and copied before is moved in the second when it is copied again. No migration and no new command. `docs/workspaces.md`, “Copying a change to another workspace”.

  *Upgrading:* nothing to do. A move lost by an earlier copy has to be made again.

- **A Library item in a folder is brought back in a workspace (1014).** Bringing back an item that was down in Main, in a workspace, was refused with *An ancestor is not published* unless the item was at the top level, as a folder is never published. It now goes live with the workspace wherever it is.
  One in the recycle bin is refused with the folder that went there with it, and one deleted says so, where each said *There is no such page*. No migration and no new command. `docs/workspaces.md`, “What goes live”.

  *Upgrading:* nothing to do.

- **What is copied, put back or restored in Main is a change (1015).** A copy, and an earlier version put back, were in no change, so they couldn’t be undone. Media, a media folder, a Library item or a Library folder restored from the recycle bin was in none either, so **a site that takes this one’s changes never got it back**.
  Each is now listed under *Changes* with who made it, and can be undone. A restore is announced once and carried to other sites with its files, its place and what is below it, and is made again where that site had deleted it. An undo that would also take what was put in it since is refused.
  A page deleted by hand goes back to its place when that is undone, where it went last. No migration and no new command. `docs/changes.md`, “Direct edits”.

  *Upgrading:* a host subscribed to `Crombolo.ChangePublished` now gets an event, `Kind: move`, for media and Library items and folders restored in Main, and one for a media item whose earlier version is put back. What was restored before the upgrade is in no change: a site that lacks it needs it sent by a replace, or restored there.

- **A package imported in a workspace and in Main stays one (1039).** With the same package in both, publishing the workspace **could lose pages and media**: what the workspace had made in an imported page, and what was left below one after Main deleted another, was in no list afterwards.
  Also, an imported page deleted in the workspace still showed Main’s there, what is below it couldn’t be put in order, and nothing was asked where the two had it in different places or Main had put it in the recycle bin. Pages, media and Library items that both have are now one item from the moment Main has them.
  What only one side changed is taken, and what both changed is asked about, its place included. An item made in both by its id, or by two workspaces, is the same.
  An item that has lost its place can be kept at the top level: move it there. An undo, or a change from another site, that needs a move which can’t be made is now refused or named; it said that it was done. No migration and no new command. `docs/workspaces.md`, “How it is stored”.

  *Upgrading:* nothing to do. In a workspace open at the upgrade that already shares imported items with Main, those are published as before, but nothing below them is lost. An item lost earlier is named by `crombolo content check`: `--repair recycle-bin` puts it back in the lists.

- **An undo puts each thing back where it was, or says why it can’t (1023).** Where what a page, media item or Library item was in had been deleted or put in the recycle bin, an undo put it at the top level or left it where it was, unsaid. It is now refused, before anything is done, and says what to take out of the bin or undo first.
  What a publish did to an item in the recycle bin is undone too, its text and its place there. What was changed or taken down in the bin can have that undone, where it was refused as *changed again since*. Undoing a publish that changed nothing of an item no longer sets it live again after Main took it down.
  No migration and no new command. `docs/changes.md`, "Reverting".

  *Upgrading:* a script that undoes changes may now get a 409 where it got an undo that left something out of place.

- **An undo puts back all of a change, or says what it leaves (958, 1018).** `crombolo site revert` moves back a page the import moved. `crombolo revert --to-workspace` reopens all of the change: Library items, media, deletions, moves, orders and who may see a page were left out, unsaid, words clashed with Main’s, and if the workspace failed the undo stood without it: now both are made or neither. What a workspace can't hold is now
  named, before and after. Any number of imports are undone, newest first, and the next one compares with what is left. Two people's open edits of the same files no longer block each other's undo. What a publish deleted from the recycle bin goes back there. A page made and binned in one edit stays in the bin when that is undone. A blueprint an undo deleted comes back when
  that is undone. `crombolo content history show`, `compare` and `keep` take `--workspace`, for a version made in one. No migration and no new command. `docs/changes.md`, "Reverting".

  *Upgrading:* of imports made before the upgrade, the undo remembers one step back, as before.

- **What is done in the recycle bin is kept, or refused (1017).** A Library item changed while in the bin lost that text, unsaid, when its move there was undone: the undo is now refused and names it. A page copied from the bin left out the pages below it, and now brings them. **A Library folder and what is
  in it go to the bin and come back together**, with what was deleted out of it in the bin, where undoing an undo, `crombolo site revert` or the undo of a published import put each item in the bin by itself, or left the folder behind. No migration and no new command. `docs/changes.md`, "Below what went to the recycle bin".

- **Replacing a site keeps what the file keeps (985).** With `crombolo site import --replace`, a page the file has, moved here into something it lacks, went to the recycle bin with that, and the undo left it there though it had been live. With `--replace-all` it was deleted and
  made again, so its history was gone. The same held for media and Library items. They are now moved out first and keep their history, and the undo puts them back. Folders of the Library and of blueprints that the file lacks now go too, and the check counts them. Two media or Library items of
  one name no longer stop a replace, nor does a fault in a value it is about to clear. **`crombolo site revert` now asks before it loses words** of the dictionary changed since the import: it put the whole dictionary back unsaid.
  No migration and no new command. `docs/content-transfer.md`, "Replacing a site" and "Its own dry run".

  *Upgrading:* a script that undoes imports may now stop with `dictionary-changed-since`. Add `--resolve dictionary=skip` to keep the words changed since, or `--resolve dictionary=discard` to put them back. An import made before the upgrade can't tell what was changed since, so its undo asks about every item that differs.
  Empty folders in the Library that the file lacks now go to the recycle bin.

- **What a workspace holds is not lost with what it was in (1021).** A page moved out of another in a workspace, and moved again after that other was deleted there, **was deleted from the live site** by the publish.
  It now stays where it was moved to, however often it is moved, and so do media. What was binned by itself in a workspace stays in the recycle bin by itself when what it was in is deleted, or taken out of the bin.
  A page, media item or Library item made in a workspace, in something Main then put in the recycle bin or deleted, was in no list or couldn't be moved. It is now at the top level of the workspace. Changes says that it has lost its place,
  and the publish waits until it is moved or deleted. It goes back by itself if Main restores what it was in. A page binned in a workspace and then moved out again stays live when that is published; it became a draft.
  A package imported into a Library folder that Main then binned or deleted goes to the top in its own folders, and that folder isn’t made again. A workspace can delete what Main has binned since.
  An undo in a workspace that would delete the item is refused, saying what to undo first. No migration and no new command. `docs/workspaces.md`, "How it is stored".

  *Upgrading:* nothing to do. In a workspace open at the upgrade, what was moved out of something deleted is kept too. An item an earlier release lost from the lists, as what it was in was deleted, is named by `crombolo content check`:
  `--repair recycle-bin` puts it back in them.

- **Member types can be changed where a change was reported served (1020).** On a site whose host reports what is live, a member type couldn’t be made, changed, copied, imported, moved or deleted by anyone: Main refused it, *Build this in a workspace*, and no workspace takes one.
  Moving a type of any kind, or a data type, in its tree was refused too. Main takes them again, under the site’s other rules: where a workflow covers types, an administrator still gives a reason. Other types, data types, templates, components, stylesheets and scripts are
  changed in a workspace there as before, and the refusal now says so without supposing how the site publishes. No migration and no new command. `docs/workspaces.md`, “Which place takes what”.

  *Upgrading:* nothing to do.

- **Every change finished in Main is announced (1025).** A dictionary file imported into Main, and an empty Library folder moved to the recycle bin, left a finished change and raised no `Crombolo.ChangePublished`, so whoever passes changes on to another site didn’t hear of it and a later one was refused there: *content/dictionary.jsonl is not as the change found it*.
  Each now raises it once, in its own transaction. An import is one event however many words it brings, from the back office or `crombolo dictionary import`, and none where it changes nothing; the folder’s says `Kind: delete` with its name. An edit of words that an import finishes is announced before it.
  So is any edit of files or words that its author left unfinished, once their next edit after ten minutes, or somebody else’s change, closes it. One that holds only drafts isn’t.
  Also, a member type changed in Main was listed again as *Changed outside the back office*, as if its file had been removed, once somebody opened a workspace. It no longer is. No migration and no new command. `docs/webhooks.md`.

  *Upgrading:* a host subscribed to `Crombolo.ChangePublished` gets events with no page (`Page` and the page’s facts are absent) for a dictionary import or an edit of files left unfinished, and `Kind: delete` for a folder. If a *Changed outside the back office* change says that a member type’s file was removed and it wasn’t, don’t apply that change to another site.

- **What is made or moved goes only where it can be (1024).** Through the Management API, Main could make a page, media item or Library item in something only a workspace had, or in a Library item, and say that it was done: **the item was in no list**.
  A workspace could move two pages each into the other, or put in order, move into or delete what was in Main’s recycle bin, and then couldn’t be published. Each is now refused where it is done, saying what is wrong with the place.
  A page a workspace takes out of the recycle bin, or out of a page that is taken down, can be set to go live there: it was refused with *There is no such page*. Put back where Main has it, an item is no longer a change of the workspace’s.
  What was taken out of the recycle bin is last where it goes, as anything moved is. An item that Main has put in the bin since is said to be in the bin, not to be gone. `site apply --under` a page put a package’s media inside the page, where the media library doesn’t show it: media now go where the package has them, and a place that can hold nothing of the package is refused. No migration and no new command. `docs/workspaces.md`, “How it is stored”.

  *Upgrading:* nothing to do. An item already lost from the lists is named by `crombolo content check`. Code that makes an item in a Library item through the Management API gets a 400.

- **A file is never written over a change nobody saw (999).** An answer to a file's conflict was taken though Main's text had changed since it was shown, and the next publish took that change out with nothing said. It is now refused, to be chosen again, in the back office and with `crombolo workspace resolve`, given what `conflicts` named. **A file or page saved as a push or a pull with a linked site arrived was overwritten;** it is now kept, and is a conflict where both changed the same. Of two pushes at once the later now says to try again, where it wrote over what the first agreed. *Update from Main* on one file, and copying one to another workspace, no longer lose what is saved as they run. No migration and no new command. `docs/workspaces.md`, "Linked to its copy on another site".

- **What was agreed to is what is published (971).** Someone who could see a workspace but not change a page could drop the page's waiting move or deletion from it. It now asks the same right as undoing it on the page. An approver's *looked at* stayed on a page whose times, or whose place, had changed since. **An answer to a conflict was taken though Main's value had changed since it was shown**, so what nobody had seen was replaced; it is now refused, to be chosen again, in the back office and with *Update from Main*. `crombolo workspace conflicts` names what each was shown with, for `resolve`. A workspace waiting for approval that was changed by settling a conflict in its release went on with the approvals it had; its approval now starts again, and its sender and approvers are told. The publish at the last approval now goes by the workflow that approved it, not by one changed since. No migration and no new command. `docs/workspaces.md`, "Publish".

  *Upgrading:* a script reading the plain output of `crombolo workspace conflicts` finds `@` and twelve characters after each item; `-o json` keeps `item` as it was.

- **An upgrade that fails, is stopped or is killed leaves the older servers right (966).** One that failed after a step they can't follow let them serve again, from a database they misread, as did running `crombolo upgrade` a second time; they now hold until they are replaced. One killed while it waited left them on the holding page
  for good; they now serve again within four minutes. Ctrl-C while it waits lets them go at once. `crombolo status` and `crombolo health` say that an upgrade is under way, or stopped, and what to do. A server whose clock is wrong, or whose holding page is slow, isn't taken for stopped, and one started during an upgrade
  runs no jobs. No migration and no new command. `docs/operations.md`, "Upgrading a site on several servers".

  *Upgrading:* servers on 0.116 and before don't drop the announcement of a killed upgrade themselves: run `crombolo upgrade` again. An upgrade with a breaking step may take twelve seconds longer where a server was stopped in the last hour.

- **A restore reaches the servers left running (1001).** A server left running while its database was put back went on serving the pages from before it, until the site had changed as many times again or it was restarted. Each now serves what the database holds within a minute, whether `crombolo restore`
  or the host's own Postgres tools put it back. **`crombolo restore` names the servers still running** before it asks; `--yes` goes on, and the JSON answer lists them as `servers`. On SQLite it no longer replaces the file beneath a running server, which could damage it. **Two servers, each with its own disk, that published
  types at once could lose one's:** the second took the first's new type out again. It is now refused, saying that the site is being updated. No migration and no new command. `docs/operations.md`, "Backing up and restoring".

  *Upgrading:* `crombolo restore` may take seven seconds longer, as it looks for servers still running.

- **An upgrade refused at its last step says so (1068).** Where the site's files passed `crombolo upgrade`'s check and were then refused as they were taken in, it said the site was upgraded, recorded it and exited 0. It now ends as a refusal, with the reason, isn't recorded, and lists the framework steps that had run. Nothing can be saved between the check and that step any more. **A deploy script that went on after such an upgrade now stops.**
- **An import isn't refused for a type saved beside it (1069).** On Postgres, trying an import out with `--publish`, a members file and the placing of an extension's page were refused with *writes are refused until it is upgraded* where a type was saved in the middle. They now go through, and the type is saved after them. `crombolo upgrade` beside a type being saved could leave each waiting for the other until one gave up after 15 seconds. They now go one after the other. No migration and no new command.
- **A save while a type is being saved is taken (1046).** For a few milliseconds after a type was saved, a server took itself to be out of date and refused
  whatever was saved then: *writes are refused until it is upgraded*. An undo in the list of changes was refused in the same way on Postgres, where a type went in while it ran. It is taken now.
- **What is restored or paused as it is deleted stays (1028).** A page taken out of the recycle bin as somebody else deleted it was deleted for good, with what was below it; it now stays, and the deletion is refused. **While editing was paused, much was still written:** pages, media and Library items could be
  moved to the bin, deleted for good and undone, and types, templates and Library folders changed, in Main and in workspaces. All are now refused with the reason. A queued move or deletion of media waits for editing to resume, where it was done during the pause or failed for good. So does any background job
  whose write is refused. No migration and no new command. `docs/operations.md`, "Pausing editing".

  *Upgrading:* a script that changes types or empties the recycle bin over HTTP while editing is paused now gets 409. Resume first.

- **A field given another editor keeps what it holds (975).** Changing a data type's editor left the values as they were: text in what was now a number, JSON in a text box, or nothing at all, and what was typed next could be dropped with nothing said. Now what the field holds is converted with the change, on pages, media,
  members and Library items, in blocks, drafts, history and workspaces: text to a number, a date, rich text or a list and back, and so on. Where something would be lost, the change is refused before anything is written, in the back office, a sync and a publish, naming the items and why. The same holds for a field given another
  data type, and one removed and added again with another. `crombolo upgrade check` finds each, for media and members too, and `--fix` converts them, each time a field is changed back and forth. A development start that is refused names the items, and gives the commands that list them all (`crombolo upgrade check`) or go ahead (`crombolo upgrade --force "<reason>"`). No new command. `docs/schema-as-code.md`, "A field given another editor".
- **A start refused for a removed type and a lost value at once can be forced (1062).** The start named only the type, and neither `crombolo types sync --force-retire-types` nor `crombolo upgrade --force "<reason>"` went ahead, as each refused what the other is for. It now names both, and `crombolo upgrade --force "<reason>" --force-retire-types` goes ahead with both, prints what it went over, and records who and why. There is no new command, only the option.
- **A field a workspace removed and made again as another kind can be published (975).** It was saved in the workspace, then refused at every publish. The publish now asks about it, and what no longer fits is kept with the field.
- **A block type in use isn't removed without a word (1063).** A sync of the site's files and a workspace's publish removed a type that pages only used in blocks, and the blocks vanished from live pages. Both now refuse, naming the pages and Library items, as *Settings* did already. **A deployment that removes a block type still in use now stops.** Run `crombolo upgrade check` before it to see each. Then take the blocks off, or go ahead with `crombolo types sync --force-retire-types` or `crombolo upgrade --force "<reason>" --force-retire-types`. A page in the recycle bin doesn't keep a block type. The types of an uninstalled extension stay while pages have blocks of them.
- **A number is a number wherever its data type was made (975).** A number, yes or no, or date and time field made in the back office was kept as text, so a template was given `"5"` on one site and `5` on another. Both are now kept as their editor has them. Migration 181 (`KeepValuesAsTheyAre`) converts those there are.

  *Upgrading:* where such a data type was made in the back office, templates and the Delivery API now get a number, or `true` or `false`, instead of text (a date reads as it did): look for a template that compares with `"5"`. A data type with a value that isn't one is left as it was, and `crombolo upgrade check` names the item (`kept-as-text`).
  Change the value, then run `crombolo upgrade check --fix`. A sync or a deploy that changes an editor may now be refused where it went ahead before: change the values it names, or add a new field. The answer to such a change through the Management API is 409.

- **A type copied into a folder in a workspace stays there (997).** A type or data type made in a folder or copied into one in a workspace was put at the top the next time it was saved, and published there. It now stays in its folder. The Management API also says of a Library folder in the recycle bin that it is there:
  `GET /element/folder/{id}` always answered `isTrashed: false`. No migration and no new command. `docs/workspaces.md`, "Types and data types".

- **Moving a type in Main no longer upsets the work on it in workspaces (996).** A workspace knew a type by where its file was. Once Main moved a type or a data type, or a folder of them, a workspace that deleted it was closed with nothing deleted, one that changed it
  couldn't be published for a conflict, and one that used it in a new type was refused. A type moved in a workspace and changed in Main was a conflict too. A type is now known by its key: it is published where Main has it with the workspace's
  change, and nothing is asked. The same holds for *Update from Main*, approvals, times, releases, and changes staged from another site. A publish also says when a type it deletes is gone from Main already. No migration and no new command. `docs/workspaces.md`, "A type is known by its key".

- **A type renamed in a workspace can be published (1026).** Publishing a type renamed in a workspace was refused as removed where it had items: *The type "early" is removed, but 1 item(s) are made of it*. It is now published with its items in Main, in the workspace and in the recycle bin, and can be undone.
- **A move through the Management API is in Changes (1026).** Moving a type, a data type or a folder of them there was nobody's change. It is now in the change of whoever made it, and can be undone. A folder renamed or moved no longer leaves an empty one behind, in the back office or on disk.
- **A type can be deleted while items of it are in the recycle bin (1026).** Such items stopped the deletion, or were left with a type that was gone and could be restored without it. Now the type goes and the items stay in the bin. The publish names them, and says that they can't be restored until the type is back. Restoring one is refused, naming the type and
  how to have it back: undo the change that deleted it, or make a type of that name again. The same holds in *Settings*, a sync of the files and a change from another site. An item out of the bin, in a draft or an open workspace, still stops the deletion, named, and so does one moved out of what is binned. No migration and no new command. `docs/schema-as-code.md`, "Removal is retirement".

- **Workspaces published together keep each other's work (967).** Publishing several at once checked each against Main, but not against what the others had just done. An edit in one was published and deleted by another in one go, two moves of a page left the last one's, and nothing said so.
  Together they are now refused, or asked about, wherever publishing them one after the other in that order would be, for pages, media, Library items and the dictionary. The answer names both workspaces, and nothing is written. `crombolo workspace publish "A,B"` says so before anything is published, and a release
  does where two of its workspaces were not settled. No migration and no new command. `docs/workspaces.md`, "Several at once".

  *Upgrading:* a script that publishes several workspaces at once may now get 409 where one undoes another. Settle it in one of them, or accept what it names.

- **A publish is all live or not at all, and says which (1000).** A file the server couldn't write, on a full disk say, stopped a publish or an undo halfway: files already written stayed live though it said it failed. All are now put back, and it says which file couldn't be
  written. A publish that was made but couldn't reach the schema store, or do something else that follows, was answered as failed. It is now answered as published, says that some of it isn't finished, and the site tries again every minute; so is an undo. Undoing such a publish no longer
  has its files come back later. A connection to the database lost as it commits no longer takes the files out of a publish that was made. A publish under way is no longer recorded as a change made outside the back office. No migration and no new command. `docs/workspaces.md`, "All live or not at all".

- **A published change keeps its media files (960).** The files a change from another site brings were copied live after its publish had committed. Another publish or staging at that moment, on the same server or another, deleted those not copied yet, and nothing
  said so. So did a server stopped before it had copied them all. The files left are now noted with the publish: the next server to start puts them live before it serves a page, and one already running does within a minute. A staging on one server no longer has its files deleted by
  another before it commits. A file that can't be found is an error in the log, and `crombolo health` names it. No migration and no new command. `docs/changes.md`, "A change's media".

- **Clearing out idle workspaces leaves the ones in use (968).** A workspace's last activity counted only saved pages, media and Library items. One worked in daily on its types, templates, code, dictionary or settings, or where pages
  were moved, put in order, binned, deleted or taken down, looked idle since it was opened. An administrator's clear-out (`POST …/workspaces/pending/discard`) then discarded it for good. All work now counts, in that list, in the clear-out and in `crombolo workspace list`.
  The clear-out also discarded workspaces sent for approval, approved or in a release. It now leaves them, and its answer names each it left and why, in the new `left`. No migration and no new command. `docs/changes.md`, "Pending workspaces".

  *Upgrading:* some work done before the upgrade has no date. A workspace that holds any counts as worked in until the day you upgrade, so a clear-out may leave it a while longer.

- **A scheduled release publishes the drafts it was agreed to (969).** Scheduling a release asks whether a draft in Main may go live with it. The answer was lost as the time was saved: the release was then said to be unable to
  be published, and wasn't. A workspace scheduled alone lost its approver's agreement the same way, and couldn't be scheduled. What is agreed to as the time is set, or by an approver before it, now holds at that time. So does an
  agreement to a deletion that takes more than when it was approved. A draft edited since is still not agreed to, and stops the release as before. No migration and no new command. `docs/workspaces.md`, "An agreement to a draft".

  *Upgrading:* a release that says it can't be published because of a draft needs scheduling once more, agreeing to the draft.

- **A scheduled time is kept until it is done (962).** A time to publish or unpublish a page or Library item was used up as it came, before it was tried. Where editing was paused, the page was busy, an older server was still running during a deploy or the server
  stopped, **the page stayed public past its time**, or never went live, and the time was gone. It is now kept, and tried again every minute until it is done. One that fails no longer holds up the others due with it. One refused for good is given up as before. A server
  behind the database now leaves background jobs to one that is current, as the docs said. A scheduled workspace or release whose publish takes over five minutes is no longer begun by a second server. No migration and no new command. `docs/operations.md`, "Health while the database moves".

  *Upgrading:* times that were lost before the upgrade don't come back: check pages that should have come down while editing was paused or during a deploy.

- **A job runs once, on a server that has it (964).** During a deploy, a server still on the old code failed a job or an event that only the new code handles, for good. It now leaves it for a server that has the code, and one no server has had for a day is failed, saying so. **A job that
  brings its server down is failed after five tries**, where it was run again for ever; so is a webhook delivery. A server that lost touch and came back can no longer put back a job another is running, or has done. An occurrence of a schedule isn't lost by a stop as it is queued, and a delivery held by
  a server that died is let go after 15 minutes, not up to an hour and a quarter. No migration and no new command. `docs/rendering.md`, "Background jobs", and `docs/webhooks.md`.

  *Upgrading:* the release before this still fails what it has no code for, so the first deploy isn't covered. Run such a job again in Settings → Background jobs. Jobs of a bundle that was removed fail after a day, where they waited for ever.

- **An upload is safe while it is saved (963).** The hourly clean-up of a File's old uploads, which runs where version clean-up is on, could delete one being saved at that moment. It now removes one only when no version has named it for an hour. A save refused after its upload was placed, as the site
  was busy or another upload had expired, can be sent again with the same upload, where it said it *has expired or does not exist*. No migration and no new command. `docs/operations.md`, "Media storage".

- **A translation interrupted is tried again (965).** A site that stopped while a page was with the translation service left it *sent*, with no next try and no reason, until somebody pressed **Try now**; one stopped while the translation was put in place left half of it in a workspace nobody was told of.
  Both are now finished by themselves. Where the service may already have the job, it says so and waits for **Try now**, so nothing is paid for twice unasked. What came back is kept until it is all in place, so a fault there no longer sends the job again. No migration and no new command. `docs/translation.md`, "How a job waits".

  *Upgrading:* a translation left so before the upgrade stays as it is: press **Try now**.

- **Emptying the media bin leaves what was restored (961).** A picture or folder taken out of the recycle bin while somebody emptied it was deleted for good, with its file, though restoring it said it worked. What was in a restored folder was left with
  no folder above it. What is restored now stays, whether the bin is emptied in the back office, by its background job or with `crombolo recycle-bin empty`, and when one item is deleted. The command passes over what was restored since it listed it, where it
  stopped. Files left behind by a server that stopped are deleted when the job goes on. No migration and no new command. `docs/data-model.md`, "Emptying the media bin".

- **A user group arrives with the places it works in (987).** A group with all of the pages or media arrived on another site with none, so its people signed in to nothing, and its place in the Library wasn't carried. A users file now
  says all, one place or none for each. A place the other site lacks gives no access, and `crombolo users import` names it. A group with the Library section and no folder in it arrives with none of the Library; it was given all of it.
  No migration and no new command. `docs/content-transfer.md`, "People".

  *Upgrading:* a users file exported before the upgrade can't tell all from none. It gives none, and the import says so for each group: export it again, or choose the places in Users. A group that is already on a site is left as it is.

- **What was in the recycle bin is taken from a site only by who may open it (908).** Someone limited to a folder, with *Pull*, was given a page, media item or Library item from elsewhere once it had been restored into their folder, with its text from before. It is now judged by where it was binned from as well. The other way,
  a page of their own that was made and binned within ten minutes was refused among the edits since a time. It is given. Where nothing says where an item was binned from, as for one restored before this release, only someone who may open the recycle bin is given it. No migration and no new command. `docs/permissions.md`.

- **A change sent to another site brings all of it (986).** A page taken out of the recycle bin and edited in one change arrived with its old text, and one restored in an open workspace was left out when that workspace was sent. What was
  asked for since a date held no moves, deletions or restores, and a page made and then binned since arrived as a draft. None of this was said. All of it now arrives. What can't be carried, such as a media item moved elsewhere,
  is named in the change and where it arrives. No migration and no new command. `docs/changes.md`, "Between sites".

  *Upgrading:* upgrade the site that receives changes first: an earlier release still restores such a page without its edits. A script that takes `changes/since` now gets deletions in it: applying or publishing it asks you to accept them (`page-deleted`).
  A change taken since a date from a site of an earlier release says in its notes that moves and deletions aren't in it.

- **Content files hold all of a block and of a folder (983).** `crombolo content export` wrote a block's text in one language only, where its list is shared by all of them, and not which languages it shows in. It left out the value
  for a segment, and a media folder's own name and key, so applying the files to the site they came from was refused. The order of folders was lost too. All are now in the files and come back: exported and applied to itself,
  a site reads as unchanged. What a content file can't say, such as who may see a page or its hostnames, is named by the export. No migration and no new command. `docs/bundles.md`, "Values".

  *Upgrading:* run `crombolo content export` again for files whose blocks have text in several languages. **Files exported before hold one language of each**, and applying them can take the others away.
  Files with `languages`, `showIn`, `title#segment` or a media `.folder.ts` need this release to be applied. A script that reads `-o json` finds what isn't in the files in the new `unsaid`.

- **An old content file takes no language away unasked (1038).** A content file exported before this release holds one language of a block whose list is shared by all of them. Applying it took the others away and nothing said so. `crombolo site apply` and
  `crombolo content import` now stop, naming the block and the languages, until you keep what is here or take the file's. `crombolo content show` and a version's differences now say which segment and environment a value is for, where a segment's was left out.
  A user group that starts in one folder of the blueprints arrives with that folder. No migration and no new command. `docs/bundles.md`, "Values".

  *Upgrading:* a script that applies old content files may stop with `local-edit`. Export them again, or answer with `--resolve <key>/<property>=take-bundle`.

- **An import and its undo leave what was changed since (1022).** After an import was undone, importing the file again wrote over a name somebody had given a page, media item or Library item meanwhile, and undoing an import moved media and Library items to the
  recycle bin though somebody had moved them elsewhere since. Both now stop and ask, as they do for a page's text. Importing the same package twice in a day without naming a workspace put the second in the first one's
  workspace; each now has its own, the second named with *(2)*. No migration and no new command. `docs/content-transfer.md`, "Reverting".

  *Upgrading:* a script that undoes imports may now stop with `moved-since`. Add `--resolve <key>=discard` to undo it all the same, or `--resolve <key>=skip` to leave the item where it is.

- **An import into a workspace keeps what editors changed (980).** Where a workflow covers an import, or Main takes changes only from a workspace, each import put its file's text back over whatever an editor had changed in Main since the
  last one, with nobody asked, though the check said it would be kept. It now does what an import straight to Main does. What only an editor changed is kept, what only the file changed is taken, and where both changed the same
  text, name, place or order it stops, names each, and stages nothing. What an import brought is remembered when its workspace is published, and forgotten if that is undone. No migration and no new command.
  `docs/content-transfer.md`, "What a staged import remembers".

  *Upgrading:* **a pipeline that imports into a workspace, or with `--to-main`, may now stop** with exit code 1 where an editor and the file both changed something. Add `--resolve-all take-bundle` for the file to win, or
  `--resolve <key>/<property>=…` for one of them. The first import after upgrading has nothing to compare with: the file wins that once, and each value it replaces is listed in the dry run, in the answer and in the workspace. Run
  `crombolo site apply <file> --dry-run` first to see them, and `--resolve <key>/<property>=keep-local` to keep one. An import waiting in a workspace opened before the upgrade isn't remembered when it is published.

- **Several changes to one branch in a workspace publish and undo as one (1011).** Undoing a publish that had moved, changed and then deleted parts of one branch didn't give Main back what it had. A page came back with the workspace's
  text, or where the workspace had moved it. Below a branch moved into a page that was then deleted, nothing was live again and **its members-only rule was gone**. Other such undos were refused with *Something it changed was changed again since*, though nothing was.
  Each item is now kept as Main had it before the publish, and the undo puts it back with its place, order, address and rule. What a workspace deletes is also gone from its tree, lists and search at once, and can't be
  changed there; it was still shown, and moving it made the publish fail. What it moves to the recycle bin is shown until the publish, as before. No migration and no new command. `docs/changes.md`, "Changed more than once by one publish".

  *Upgrading:* a publish made before the upgrade kept what it kept, so its undo is as it was: after undoing one that moved and deleted parts of one members-only branch, check who may see it. An open workspace
  that deleted something and then moved it now deletes it, and the publish asks about that as about any deletion. A script that reads or changes through the Management API what a workspace has deleted there gets 404.

- **What is made in a workspace goes last (1012).** A page, media item or Library item made, copied or moved in a workspace was put first among the others, and stayed there once it was live: a new page came first in the menu.
  It now goes last, as it does in Main, and after anything Main made meanwhile. An order chosen in the workspace is kept. No migration and no new command. `docs/workspaces.md`, "How it is stored".

  *Upgrading:* what open workspaces made before the upgrade shows where it did there, and goes last when the workspace is published, unless somebody had put it before one of Main's. What is live already stays where it is: sort it where it stands first.

- **A type is deleted or moved whole, or not at all (1008).** Deleting or moving a page, block, media or member type, a data type or a folder of them changed the database first and the files after. Where the disk or the schema store failed between, the two differed, and the next sync went by the files. Now neither changes, in Main or in a workspace, and the answer says why. A save that fails this way says why too.
- **A type moved through the Management API takes its template with it (1008).** Moving a type, or renaming or moving a folder of them, left the template in the old folder. It now goes along, with everything else in a folder, as it does in Settings. A move onto a file that is already there is refused. Content files that import a type moved in Settings now follow it as well.
  No migration and no new command. `docs/schema-as-code.md`, "The backoffice writes files".

  *Upgrading:* a template an earlier move left behind still draws its type, as it is found by its name. Move it beside its type by hand if you want it there.

- **A type deleted in a workspace can be made again there (1013).** Making a page, block or media type again by the name of one just deleted in the workspace was a server error. It is now that type again, as it is in Main, and one made as another kind takes the name. A data type made again was not found by its name there.
  Publishing a media type made again as a page type, or a sync of files that say so, was a server error too. No migration and no new command. `docs/workspaces.md`, "Types and data types".
- **Undoing a change never leaves a page without its type (1013).** Undoing a change that made a type and pages of it deleted the type and left the pages in the recycle bin, where they could be restored with no type. Pages, Library items and media the change made of that type are now deleted for good with it,
  and the undo says *Removed* for each before it is made. Undoing that undo brings the type and its pages back as they were. `docs/changes.md`, "What a revert leaves".

  *Upgrading:* nothing to do. `crombolo content check` names pages an earlier undo left without a type (`type-gone`).

- **A required field can be renamed and released (976).** `crombolo types check`, `crombolo upgrade` and a production start looked for a required field by its new name only, so after a rename every page counted as having no value and the release was refused. The field is now found by its key and
  keeps its values. A field that varies by language, made required, was asked for in every language of the site, and `--fix` skipped a page with a value in any of them, so it could never be released. Only the languages a page has are counted now, and the `default` or `--set` fills each that lacks a value.
  A field renamed and made required, given another editor or varied by language in one release waits for the release to change, as one that keeps its name does. No migration and no new command. `docs/packaging-and-upgrades.md`, "Three kinds of finding".

  *Upgrading:* nothing to do.

- **A type's new layout is published with it (998).** A type arranged again in a workspace was published without its new arrangement: the order of its fields, a field moved to another tab or group, tabs and groups renamed, reordered
  or added empty, and comments edited in its file were all dropped, though the publish said it had worked. *Update from Main* and the next change from the command line dropped them too, and so did a workspace kept on two sites. Where Main hasn't changed the type, its file is now published exactly as the workspace has it.
  Where both changed it, what only one side changed is kept, comments too, and what both changed differently is a conflict to answer. That goes for page, block and media types and compositions. No migration and no new command. `docs/workspaces.md`, "Merging".

  *Upgrading:* nothing to do. A publish may now ask about a type that it used to publish without its layout. A type arranged in a workspace published by an earlier release has to be arranged again.

- **Purging types leaves what a workspace still uses (974).** `crombolo types purge` deleted a field removed in Main with all its text, though an open workspace's own copy of the type still had it: the field was emptied there.
  It is now kept, and the command names it with the workspace. It goes at the next purge once that workspace is published without it or discarded. Turning off *varies by environment* on a field in Main also deleted
  what open workspaces had set for each environment, and emptied the whole field in a workspace with its own copy of the type; so did *varies by segment*. Neither happens now. No migration and no new command. `docs/schema-as-code.md`, "What uses a type".

  *Upgrading:* nothing to do. A script that reads `crombolo types purge -o json` finds what was kept in the new `kept`.

- **A type others are built from can't be deleted from under them (972).** Deleting a type in the back office was refused only while items were made of it. One that other types are composed of was deleted, and with it the
  text of its fields on every page, live and in history. So was a block type pages have blocks of. Deleting one that is allowed beneath another, or that a block list offers, left definitions that couldn't be read, and then no
  workspace could be saved. Each is now refused, for page, block, media and member types, in Main and in a workspace, saying what uses it: a few by name, then how many more. What the person may not open is only said to be there.
  The back office, the Management API and `crombolo types remove` give the same answer. The name of a block type that is gone can't be taken by another kind of type while anything stored has a block of it. No migration and no
  new command. `docs/schema-as-code.md`, "What uses a type".

  *Upgrading:* a script that deletes types through the Management API gets 409 where it got 200 for a type in use: change or delete what uses it first. `crombolo types remove` now also refuses a block type
  pages have blocks of. `--retire` retires it and keeps them.

- **Blocks in a grid's areas stay there (973).** A page names the area a block is in by a key. A sync gave areas made in the back office other keys, and so did renaming the area, its block type or
  its data type, and deploying to another site. The site then showed the blocks out of place, the editor emptied the area, and the next save kept that. An area now keeps its key: its file says a `key`
  where it isn't the one made from its names, and a sync in development writes it there. Pages that already hold a lost key get their blocks back where the area can be told. `crombolo content check` names
  the others (`area-gone`), and the editor keeps their blocks and says how many there are. No migration. `docs/schema-as-code.md`, "A grid's areas".

  *Upgrading:* nothing to do on a site that runs. The first sync in development may add `key` lines to data types with grids: commit them, as a new site is made from the files alone. A page saved since its
  area was emptied has lost those blocks: go back to an earlier version of it. Run `crombolo content check` once after upgrading.

- **A replace takes down what its file has unpublished (836).** `crombolo site import --replace` and `--replace-all`, and `push` and `pull`, left a page live that had been unpublished
  where the file was made. It is now taken down, or taken down in the languages unpublished there, and so is a Library item. Times set to publish or unpublish become the file's
  too, and a Library item's now travel in it. The check before it counts and names what would come down: up to 20, or all with `-o json` (`takesDown`). `crombolo site
  revert` publishes each again as it was, and puts back the times. A file of drafts from before 0.111.0 doesn't say what was live, so it takes nothing down and the
  command says so. `site apply`, which replaces nothing, is as it was. No migration. `docs/content-transfer.md`, "Drafts, and what `--publish` means".

  *Upgrading:* before you upgrade, look at any script that replaces a site. It will start to take pages down, and to clear times to publish or unpublish set only on the site it replaces.
  Run `crombolo site import <file>` with no mode first to see which. A `push` from an earlier release's command line takes them down too, without naming them. A `push` to a site
  on an earlier release still leaves them live, and says so.

- **An import keeps the order of media and Library items (947).** Copied to another site they stood in the order the import made them, and sorting them where they came from and importing
  again changed nothing. They now follow the rule pages have: the file's order among those it carries, unless only this site moved one. A replace takes the file's order whoever moved one,
  pages included, which it did not. `crombolo site revert` puts the order back, which it did not do for pages either. An order given to media or Library items in a workspace is now
  undone with its publish, and goes to another site with it. Library folders are listed by name and have no order. An import into a workspace places what is new or moved, and
  leaves the order of what is there. No migration. `docs/content-transfer.md`, "Three ways: what the last import applied".

  *Upgrading:* the next replace of a site puts its media, Library items and pages in the file's order, also where they were sorted on that site alone.

- **`crombolo content check` looks for damage in everything stored (940).** It listed only the pages and Library items whose blocks their next save would refuse. It now
  also finds what no longer agrees with itself: an item whose parent is gone, whose place in the tree is wrong or that no list shows; something marked as published
  with nothing to show; text kept under a key its field no longer has; a deleted type still in use; a field, sign-in page or schedule naming something gone; a media
  item whose file isn't in the store; and a workspace's change to something that is nowhere. Each says what is wrong and what to do.
  `--repair place` and `--repair recycle-bin` put right the two that have one right answer: they show what they would change, ask, and take a backup first.
  It works with `--profile` too, on a hosted site of this release. No migration. `docs/diagnostics.md`, "Checking the content".

  *Upgrading:* a script that runs `crombolo content check` may be told of more, and get exit code 20 where it got 0. With `-o json`, `items` is as it was; everything
  found is in the new `findings`. Run it once after upgrading: earlier releases could leave some of this behind.

- **Crombolo's own tests can't pass by doing nothing (948).** A test now fails when a change it sent was refused and it never looked, or when the server
  failed on any request, unless it says it is about that. Nothing changes on a site. No migration. `docs/testing.md`, "Refusals and server errors".

- **What people do in several steps is tried (938).** Crombolo's own tests now do every operation on pages, media, the Library and types after every other, in Main, in a
  workspace and across the two, and, each night, thousands of longer sequences chosen at random. What they found is fixed under the stories' own numbers. Nothing
  changes on a site. No migration. `docs/testing.md`, "Operations one after another".

- **What people do on one site is carried to a second (1049).** The longer sequences of 938 now take each change to another site, by the requests a site makes, and compare the
  two: items, places, order, languages, what is live, drafts, who may see a page, times, types, words and the bin. The second site is on the other database in some, and has other
  ids and things of its own in its bin. What it found is fixed under the stories' own numbers. Nothing changes on a site, and there is no new command. No migration.

- **A type that can't be made is refused whole (1005).** A page, element, media or member type sent through the API with no alias, or one no file can be named for, such as
  *has space*, answered with a server error and was left in the database with no file, its alias taken and the definitions' version raised. So was one renamed or copied to such
  an alias. It is now refused before anything is saved, with the alias and why, in Main and in a workspace. Words that mean something in code, such as `class` or `package`,
  are refused too, by `crombolo types rename` as well: they were taken, and gave a file nothing could import. A data type named with one gets another alias: *Class* is `dataTypeClass`.
  When the file can't be written for any other reason, such as a full disk, the type isn't kept either. No migration and no new command.
  `docs/schema-as-code.md`, "The backoffice writes files".

  *Upgrading:* nothing to do. A type left this way by an earlier release is still in Settings: delete it, or give it an alias, which writes its file. A type whose alias is one of
  those words, and has its file, stays as it is.
- **An id in use is refused, and two faults with folders' names (1007).** Making something through the Management API with an id something else has answered with a server error, and a type or data
  type sent with the id of another was saved over it. In a workspace a second page could be made with the id of one in Main. Each is now refused with *That id is already in use*, for
  types, data types, folders, pages, media, Library items, blueprints, members, member groups, users, user groups, packages, webhooks and dictionary items. It doesn't say what has the id. A
  deleted type's id still brings that type back. A workspace's item whose id something of another kind has taken in Main since can't be published, and the check says why.
  `crombolo upgrade` now rewrites an import whose path has an apostrophe, as in *O'Brien*. A folder of types renamed only by its case through the Management API
  keeps its new name on macOS and Windows. No migration and no new command. `docs/permissions.md`, "An id in use".

  *Upgrading:* a script that sent `POST /document-type` or `POST /data-type` with the id of one there, to change it, is now refused: use `PUT`.

- **Publishing on a large site no longer waits for the whole site (945).** Each publish waited while every page was read again, before it wrote and after, in case
  an address had changed. It now asks the database whether one can, and waits only where a name, an address field or the product a page shows differs from
  what is live. The same holds for several pages at once, a page with those below it, a scheduled publish and `crombolo content publish`. Old addresses redirect as before.
  A publish that keeps every address is answered after 2 seconds at most, once saved, though the site may take longer to show it: on a site
  that takes longer to read, reload the page if you still see the version before. First publishes, renames and moves wait as they did.
  `docs/performance.md`, "What a change drops".

- **A page renamed or moved in a workspace redirects from its old address (945).** Publishing the workspace, by hand, at its time or in a release, wrote no redirect,
  so the old address stopped answering. It now redirects, as do those of the pages below it, in each language.

  *Upgrading:* nothing to do. No migration. Pages renamed or moved by a workspace published before this release have no redirect: add one under
  Settings where the old address is still in use.

- **A folder of types may have any name (1004).** A member type in a folder with a space or an accent in its name was taken for deleted when a workspace that changed a type was published: it was gone
  for a moment, or, if it had members, the publish was refused with *was removed from schema/ but 1 member(s) of it exist*, and nobody could publish a change to a type. A page type's template
  in such a folder, or in one with a dot in its name, wasn't found, so its pages answered 404. Definitions, templates and what pages load from beside them now work in folders with spaces, accents, other scripts,
  dots and marks. What a folder can't be called is said where you name it: `/ \ < > : " | ? *`, a dot first or last, a few names Windows keeps, and a name that differs from the folder beside it only by case or by how an accent
  is written. `crombolo types check` and the log name a file that can't be read because of a folder's name, and a publish that changes types is refused, naming the file, rather than take a type it can't read for deleted. No migration.
  `docs/schema-as-code.md`, "What a folder may be called".

  *Upgrading:* nothing to do: a site that couldn't publish, or whose pages were not found, for this is right once it starts. A folder there already keeps its name. The one name to change is one
  with a `\` or a `?` in it: run `crombolo types check` to find it, and rename the folder. Two folders of the same name side by side, which the Management API allowed, are no longer made; they were one on disk.

- **Undoing an undo leaves the site and its record right (957).** A change undone, put back and undone again was still marked as standing though its content was gone, so the same change from another
  site was skipped. An import reverted and put back was still marked as reverted: `crombolo site revert --last` took the import before it, and `crombolo start --bundle` imported it again. A replace put back
  left the old pages beside the new ones, some named *Home (1)*, and left the old files, types and dictionary in place. Now each is right however many times it goes back and forth, from the back
  office and the command line. No migration and no new command. `docs/changes.md`, "Undoing an undo".

  *Upgrading:* `crombolo site revert` of a revert now changes files too: templates, stylesheets, types, the dictionary, media files and code, as the import had them. A record left wrong by an earlier release
  is put right the next time that change is undone or put back.

- **Changes to one page are undone one after the other (956).** After the last change to a page was undone, the one before it was refused, naming the undo as in the way. Now each can be undone in turn, last
  first, for pages, media and Library items, in Main or in a workspace, and by `crombolo site revert` without `--force`. A page somebody has saved by hand since is still refused or asked about. A person's
  open edit now closes when somebody else's change takes a page it holds, as the two could each stop the other being undone. No migration and no new command. `docs/changes.md`, "One after the other".

  *Upgrading:* nothing to do. A person who saves a page somebody else has just published may see two changes in the list where there was one.

- **An import never publishes an unfinished draft (981).** `crombolo site apply --publish` published every page its file has live by its draft here, so an edit somebody hadn't finished went live with it, even one the import had just
  said it kept. Now such a page or Library item stays as it is live, its draft is kept, and the check and the answer name it. An import into a workspace leaves it out, and names it too. A draft that is only what the file has is published
  as before. From a file made with `--drafts`, `--publish` and a replace put live what was live where the file was made, and leave its newer draft a draft: they published the draft. No migration and no new command.
  `docs/content-transfer.md`, "Drafts, and what `--publish` means".

  *Upgrading:* a script that counts on `--publish` to put live what editors have drafted needs `crombolo content publish` after it, or `--resolve-all take-bundle` to take the file's in place of the drafts. A file made with `--drafts` before 0.111.0 doesn't
  say which pages have a newer draft, and is published as before: make it again.

- **A value for one environment stays in its workspace (1009).** *Values per environment*, opened on a page with a workspace open, showed Main's values and saved to Main's page. It now shows and sets the
  workspace's own, for the fields that vary there, and they are published, undone and compared with Main's as any other field is. The same was wrong in three smaller places, now right in a workspace too: how a page looks
  in search results and when shared, a File's details and its *Open it* link, and the check of a page before it is saved, which used Main's version of the type. No migration and no new command.
  `docs/environments.md`, "A property that varies by environment".

  *Upgrading:* a value set this way with a workspace open is in Main already, as a change not yet published. Look for it in the history of pages whose fields vary by environment.

- **A package that waits in a workspace can be imported straight to Main (1016).** The import took what the workspace holds for something Main has. Pages were refused as already here, without a word of the workspace, and media were said to be
  imported while nothing was in Main. The same package now goes to Main, whether it waits in one workspace or several, for pages, media and Library items, on this site and with `--profile`. A workspace that holds it publishes afterwards as a change to
  what Main has. Importing straight to Main into an item only a workspace has is refused, naming the workspace. No migration and no new command. `docs/content-transfer.md`, "What only a workspace has".

  *Upgrading:* if media were imported while the same package waited in a workspace, look whether they are in Main, and import them again if not.

- **What is imported lands where its file has it (984).** A new page whose parent is here but not in the file, or was left out by an answer, was made at the top level. It now goes below its parent, and one whose parent is nowhere is named before it is
  imported. A replace puts every item where the file has it, in the file's order, whatever was imported before. Imported into a workspace, media and Library items keep the folder they belong in, a file that changes only an order changes it there, and an
  item in the recycle bin is named rather than passed over. A place or an order somebody changed here since the last import is still kept. No migration and no new command. `docs/content-transfer.md`, "Three ways".

  *Upgrading:* the next import puts back what an earlier one left at the top level this way, unless somebody has moved it since. Into a workspace, the file's places and orders are taken where no import straight to Main has written the item before:
  look over what the workspace moves before you publish it. Straight to Main those stay, and the import names them.

- **An answer given to an import is kept (979).** *Keep this site’s* for everything, for a name or for a place wasn't read when an import went into a workspace, which took the file's side of all of it. Straight to Main it was read only where both sides had changed, so a page to be
  kept still lost what only the file had changed. An answer now decides for a field, a name (`@name`), a place (`@parent`), a whole item or everything, both ways, in a replace too, with the narrower one winning. Each answer an import suggests lets
  it go on, and one that names nothing in the file refuses it, by name. No migration and no new command. `docs/content-transfer.md`, "Resolutions".

  *Upgrading:* `--resolve-all take-bundle` now takes the file's side of a field changed only on this site since the last import too, where it used to be left. Leave the flag out to keep those. `keep-local` for an item also keeps who may see it, its times, its place and
  whether it is published. A script or a `resolutions.json` with a key or a property the file doesn't have is refused: take the answer out.

- **Values for each environment survive export and import (982).** `crombolo content export` wrote one value for a field that has several, and applied back it became the shared one: production's address on every copy of the site. It now writes each, as `apiAddress@production`. An import takes one environment's
  value for no other, so an edit to production's is kept, or asked about by itself, and `--resolve <key>/apiAddress@production=keep-local` answers for it. A replace straight to Main takes away an environment's value the file lacks, as it does any other. No migration and no new command. `docs/environments.md`.

  *Upgrading:* content files exported before this release may hold an environment's value as the shared one. Export them again, or check each field that varies by environment before you apply them. The first import after upgrading may ask about such a field, as what was remembered
  of it doesn't say which environment it was for.

### Known faults, not fixed in this release

Each is meant for 0.118.0, under its story's number. Those marked “read” were found by reading the code and haven't been seen on a site.

**A change carried to another site.** Before you carry one of these, know what to look for there. `crombolo changes` on each site lists what it took.

- **What a change deletes can stay on the other site (1078).** A page or media item moved into one that the same change deletes stays live there at its old place. A Library folder deleted in Main isn't sent. An undo that puts something back in the recycle bin is refused or leaves it out of the bin,
  and an item deleted for good out of something in the bin can be there again once that is restored. After carrying a deletion, or the undo or restore of one, look for each item on the other site and delete by hand what should be gone. A page renamed in one language and deleted by the same change can also bring a conflict over its name later: keep the name you want.
- **The order can differ (1079).** This happens to items put in order in a workspace fetched while it is open, to several moved into one place by one change, and to what an undo puts back. An order given in the same change that makes an item there is refused. Put them in order on the other site by hand, or publish the new item and carry it before you put it in order.
- **Taking something out of use and deleting it in one change is refused there (1080),** as still in use. Publish and carry the change that stops using it first, then delete it in another.
- **A copy, or an item moved, can be refused over its name (1081),** beside one of the same name. Rename it before you carry it.
- **The undo of an import can't always be carried (1082).** It is refused, or leaves the import's Library folder behind. Undo the import on the other site too, with `crombolo site revert`. Something imported again after it was deleted for good stays in the other site's recycle bin: restore it there.
- **A page's time to publish or unpublish can differ (1122).** One set on a page in the recycle bin isn't sent. A page that had one, was deleted and was brought back by an undo has none here and still has it on the other site, where it would go live or come down alone. Look at the page's times there, and set them,
  or clear them with `crombolo content unschedule <page>`.
- **A page that a change takes out of the other site's recycle bin can go live there in a language it is down in (1143, read).** Look at its languages there, and unpublish what should be down.
- **A page with a draft in Main that was never published can't always be changed there (1145).** A copy of it, or a later change to it from a workspace, is refused as needing a change that site doesn't have, or is in conflict over the name and fields. Publish or discard the draft before you copy or change the page. In a conflict, choose the change's own values.

**On one site.**

- **Undoing an import puts back whole folders of files (1139, read).** `crombolo site revert`, and removing an extension with its content, can take templates, types, forms, workflows, styles, scripts and public files saved since back to before the import, and take away ones made since. `package.json`, `bun.lock` and code can be written over too. Commit or copy the site's files first.
  What was taken out is kept in the import's own folder, under `reverted/` (`docs/content-transfer.md`, "The revert").
- **Undoing an import puts back a media file you said to keep (1140, read).** With `--resolve <media key>=skip` the item keeps its fields and gets the old file. Upload the newer file again afterwards. If the server stops during an undo, look at the dictionary once it is back: words changed meanwhile may be as they were before.
- **Publishing a workspace can lose a place (1141, read).** An item that the workspace and Main moved to the same place goes last there: put it in order again. A page of Main's moved under a new one stays behind when the new one is moved to another workspace: move it again there. A workspace that put items in order is refused if Main has since put one of them in the recycle bin: restore
  it, or undo the order in the workspace.
- **A field given another editor can keep a value in the old form (1142, read).** It can happen where one package was imported into both Main and a workspace, to blocks in a field that only a workspace has, and to a value that `crombolo upgrade --force` left as it was. Look at such a field in the workspace before publishing it. After a forced change, empty the fields it named or fill them in again.
- **Undoing an edit can make a page live that should be down (1161).** This happens where the page, or one it is in, was deleted and restored after the edit: undoing the edit then brings it back live. Look at the page after such an undo, and unpublish it.
- **Undoing a change that took down one language doesn't bring that language back (1162).** Where the page stayed live in another language, the undo leaves the first one down. Publish it again by hand.
- **Undoing one item put in another order in a workspace can publish the wrong order (1159).** Another item keeps the place the one undone goes back to, so it can come second there instead of first. Look at the order once the workspace is published, and put the items in order again.
- **Two items in one place in the order (1146).** Earlier releases could leave this, and `crombolo content check` doesn't say so. If items show in a different order from one time to the next, put them in order again.
- **An order given inside something in the recycle bin stays after its deletion is undone (1150).** Put what is in it in order again.
- **After types are published from the command line, a running server says *Try again shortly* until it is restarted (1109).** Restart it.
- **`crombolo content export --all` leaves the old file of a page that was moved (1110),** and the next `crombolo site apply` stops at the same page in two files. Delete the one in the old folder.
- **`crombolo upgrade` and `crombolo status` name a command as a server still running (1111),** for a minute after it ends. Wait a minute and look again.

**What was tried, and what wasn't.** Operations chosen at random now run each night `main` has changed, on both databases, and stop no release, so a night may find more after this one is out. The upgrade was tried on sites worked in on the two releases before (954). Not tried on an upgraded site, only by the tests of their own stories: changes carried
between two sites, a host's own code that listens for events, a deploy with other code or an upgrade that is killed, and who may see and do what. If your site has one of these, try the upgrade on a copy first.

### Security

- **Who may see a page goes with it to the other site (1077).** Four changes left a members-only page open to everybody, or could not be taken, on a site that took them from another copy of the site:
  - A members-only page copied, on its own or with those above it, was open there. A copy is now for the same members.
  - A page made members-only and moved to the recycle bin by the same change was open there once it was taken out of the bin. Its rule is now on it.
  - A members-only page that had been deleted for good there was open when a later change made it again. It is members-only.
  - A workspace that made a page members-only and deleted what the page was in could not be taken while it was open, and nothing said why. It is taken.

  Where the rule can't be put on the page, because its sign-in or no-access page isn't there, the change is refused, naming the page and why. **Affected:** sites that take changes from another copy of the site,
  and have members-only pages. No migration and no new command. `docs/changes.md`.

  *Upgrading:* **upgrade both sites, and send no new pages between them until both are.** A page that isn't on the site yet is not made from a change that doesn't say who may see it, which an earlier release leaves out: the change is refused, naming the page. Take it again once the site it comes from is upgraded.
  The site a change is taken from has to say who may see the page, and the site that takes it has to keep the rule of what goes to the bin. A change published before
  the upgrade says it too once it is taken again, but one already taken isn't put right. To find a page already open: for each copy of a members-only page, and each page in or out of the recycle bin that
  was made members-only, run `crombolo content access show <page>` on both sites and compare. Close one with `crombolo content access set <page>`.

- **A limit to part of a site holds however an id is written (988).** On PostgreSQL, someone signed in to the back office who is limited by a start folder, or by the
  permissions of single pages, could get past the limit through the Management API. They could read what is outside it: drafts and published pages, their history,
  notifications and public access, media, Library items and blueprints. They could also delete blueprints and their folders. Other changes, and publishing,
  were refused. **Affected:** sites on PostgreSQL that limit people this way. Sites on SQLite are not, and nor was anybody who isn't signed in. An id is now
  read in one form before anybody's rights are asked. No migration. `docs/permissions.md`, "How an id is read".

  *Upgrading:* nothing to do. A script signed in as someone with only part of a tree, or with permissions set on single pages, now gets a 403 for an id that doesn't exist, where it got a 404.

- **An undo no longer shows visitors what was for members only (955).** Undoing a change could put a page's or a file's earlier content back live when the public access rule that had covered it was gone.
  - Such an undo is now refused before anything changes, and says which page it is and what to put back first. It goes through once that is done. This holds in Main and in a workspace, in the back
    office, for `crombolo revert` and for `crombolo site revert`.
  - Where a change deleted a page's sign-in page as well, undoing it now puts the rule back too.
  - Undoing an import now also puts back who may see the media it changed.
  - A rule changed since is left as it is and named, before and after the undo. `crombolo site revert -o json` lists them in `rulesLeft`.

  No migration and no new command. `docs/changes.md`, "Who may see what comes back".

  *Upgrading:* if a change was undone or an import reverted on a site with members-only pages or media, look at who may see what it put back. The revert of an import made before this release still leaves
  the media rules that import set.

- **Reading an item by its id asks what opening it asks (989).** Some routes behind the back office asked less than the back office does, so someone signed in to it could read
  things they can't open: a published page, a page's or Library item's history, the values a page has for each environment, or a blueprint outside their folder. A few changes asked
  less too: putting back or keeping an earlier version, restoring a page to a chosen place, and making a blueprint from a page. A members-only page changed
  during a visit to a workspace's site could be shown in that visit to someone who isn't one of its members. **Affected:** sites whose people don't all have the same areas,
  start folders and permissions. Nobody who isn't signed in to the back office, or let in to a workspace's site, could use any of this. Every route now asks the same, and
  answers for something a person may not open as for something that isn't there. No migration and no new command. `docs/permissions.md`, "What reading an item by its id asks".

  *Upgrading:* a group with *Site* and without *Pages* no longer reads or writes comments on pages, nor sees a page's history, access or published values, in the back office, from the command line or
  through the remote protocol. Give it *Pages* if it should. A group with a start folder for blueprints is offered only those in it for a new page. `crombolo recycle-bin empty` leaves what you may not open
  in the bin, and says how many. `crombolo content unschedule --descendants` is refused where such a page has times set.

- **A draft or its preview asks for *Pages* (1003).** Someone with *Site* and *Read*, and without *Pages*, could preview pages that aren't published and make preview links to them, and read
  who shares a page's copies and its analytics. The built-in *Translators* are such a group. E-mails about pages asked less still. All of these now need *Pages*. Translators keep what they need: while a page is in a
  translation job that is waiting or in review, whoever it is shared with can preview that page, its draft as it is now and the translation that came back, from new *Preview* buttons in the job. That ends with the job,
  for links already made too. **Affected:** sites with people who have *Site* and not *Pages*. No migration and no new command. `docs/translation.md`, "Previewing a page you were sent".

  *Upgrading:* translators without *Pages* can no longer preview a page that isn't in an open job shared with them, or only sent to somebody else. Share the job with them, or give their group *Pages*. People without *Pages*
  who follow a page get no more e-mails about it.

- **A page copied with those below it holds only what the person may read (990).** The pages below were copied without asking, so someone could get a copy of a page kept from them, and the limit set on that page didn't
  hold on the copy. **Affected:** sites that set permissions on single pages below one that others may copy. The copy is now refused if one of them may not be read or copied, saying how many. The same
  holds for `crombolo content copy --descendants`. No migration and no new command. `docs/permissions.md`, "Copying a page with those below it".

  *Upgrading:* someone kept from a page can no longer copy the branch it is in. They can copy a page alone. Copies made before keep the permissions they have: look for them if a page's limit matters.

- **Going back to a version, and copying a change to another workspace, keep to the fields a person may change (991).** Someone who may not change a protected field could change it by restoring an
  earlier version of the page. Copying or moving a change to another workspace asked only whether the page may be changed, and not about its languages, fields every language shares, protected fields, or taking it down,
  moving or deleting it. **Affected:** sites with protected fields, and sites with workspaces whose people are limited in any of these. Both now ask what saving the same thing asks, and name the fields in the way. A field that
  stays as it is is never in the way. No migration and no new command. `docs/permissions.md`, "Going back to a version, and copying a change".

  *Upgrading:* someone who may not change a protected field can no longer restore a whole version where that field differs. They can restore the other fields.

- **An import into a workspace leaves what its file doesn't mention (978).** A site file or a folder of content files that said nothing of who may see a page took the limit off when it was
  published from a workspace: a members-only page became public. It also emptied fields, cleared times to publish or unpublish, and emptied languages that the file lacks. With `crombolo site apply --to-main` nobody was asked.
  Content files never say who may see a page. **Affected:** sites where an import goes into a workspace: where Main is changed only from one, where a workflow covers what is imported, or with
  `--delete-file` or `--keep-edits`. An import straight to Main was right for pages, but could take the limit off a media item whose file names only the member who made it. All of it now stays as it is. A replace leaves who may see a page or a media item
  too, staged or not, and names each: in the check before it, its answer, the workspace's notes, and as `rulesLeft` with `-o json`. No migration and no new command. `docs/content-transfer.md`, "Pages' rules".

  *Upgrading:* on a site that imports into workspaces, look through the pages and media that should be for members only, and set again who may see any that has lost it. A script that emptied a field or opened a page by
  leaving it out of the file no longer does: empty the field in the file, and open the page on the site.

- **Publishing writes nothing (993).** *Save and publish* asked only for Publish, and so did making a page and publishing it at once. So someone whose group could publish and not save could write a page or Library item and put it
  live. Saving and publishing now asks for Update as well, and making and publishing for Create as well, in Main and in a workspace, from the back office, the Management API, the command line, an extension or an agent.
  Publish alone still publishes, schedules and takes down what others saved, and those people have *Publish* in the back office where others have *Save and publish*. The levels *Edit and publish* and *Full
  control* are as they were. **Affected:** sites with a group given permissions of its own. No migration and no new command. `docs/permissions.md`, "Publishing without writing".

  *Upgrading:* look for groups whose level for pages or the Library reads *Custom*, with Publish and without Update or Create. Leave one as it is if its people only review. If they write too, give the group Update, and Create if
  they make pages, or the level *Edit and publish*. A script that saves and publishes in one request as somebody in such a group now gets a 403.

- **Settings shows only what a person could open anyway (994).** Two of its screens gave more. *Search indexes* showed anyone with *Settings* the names and stored text of every page, media item and member, e-mail addresses included. An
  extension made in *Created* could hold any page with those below it, media, Library items, templates, workflows and user groups, and anyone with *Settings* could download it. Search indexes now finds, counts and shows a member only
  to somebody with *Members*, and a page or media item only to somebody who may open it. An extension with something in it the person may not open is not built, and the answer says how many. Templates, styles, scripts and workflows in
  one need *Code*, and user groups *Users*. A download says how many of its items were never published. Fields marked sensitive were never in an index. **Affected:** sites with people who have *Settings* and aren't administrators. No migration and
  no new command. `docs/permissions.md`, "What Settings reaches".

  *Upgrading:* give a group with *Settings* the other areas its people need: *Members* to look members up in *Search indexes*, *Pages*, *Media* or the *Library* to package those, *Code* for an extension with templates, styles, scripts or
  workflows, and *Users* for one with user groups. The same people may see a lower count in `crombolo index list` of another site. Filling an index again needs *Settings* alone, as before.

- **A search total counts only what the caller may open (995).** A search through the delivery API left out pages of a type it is set not to serve, but counted them in `total` and `counts`, so a total told of them and paging came up short.
  Pages below one that isn't published were counted too, there and in the site's own search. None of these are counted now, for a caller with a key, a member or nobody signed in. Copying or moving a change to another workspace
  named every page and item that came with it. One the person may not open is now counted and not named, in the question, the answer, a refusal and the audit log. **Affected:** sites that keep a type of page out of the
  delivery API, and sites with workspaces whose people may open only part of the site. No migration and no new command. `docs/delivery-api.md`, "Search", and `docs/workspaces.md`, "Copying a change to another workspace".

  *Upgrading:* nothing to do. A search total may be lower than it was. `crombolo workspace copy -o json` has a new `comesUnnamed`, how many more items came along.

- **A copy of a members-only page is for those members (1010).** Copying a page left out who may see it. A copy made in a workspace went live with it, open to everyone, and nobody was told: so did a members-only page
  below one that was copied, and one copied out from under a page it kept its limit from. In Main the copy was a draft, open to everyone once somebody published it. A page made from a blueprint of such a page was open too.
  **Affected:** sites with members-only pages that people copy, or make blueprints of. A copy now keeps the limit of what it was copied from, in Main and in a workspace, and so does a page made from a blueprint made
  after upgrading. Publishing it asks nothing more. To open it to more people, change who may see it on the copy. No migration and no new command. `docs/permissions.md`, "Who may see a copy".

  *Upgrading:* copies already made stay as they are. To find them, look in the audit log for *Copy*, which names each page that was copied, and where one of those, or a page below it, is for members only, look for other pages of its
  name (a copy beside it has a number after its name) and check who may see them. Do the same in open workspaces before you publish them. Blueprints made of members-only pages before upgrading don't know that they were:
  delete them and make them again, and check the pages made from them. A script that starts pages from a blueprint through the Management API must send its key in the header `Crombolo-Blueprint`, or the page is open.

- **A page started from a members-only blueprint keeps its limit however it is saved (1135).** *Save as new workspace* on a page not saved before, and an extension's own button that saves or publishes one, left out which blueprint the page was started from. So the page was
  open to everyone once published, where *Save* and *Save into workspace* kept the limit. A blueprint deleted meanwhile wasn't noticed either. **Affected:** sites with blueprints made of members-only pages. All of them now keep the limit, and are refused where the blueprint is gone.
  No migration and no new command. `docs/permissions.md`, "Who may see a copy".

  *Upgrading:* check who may see the pages made from such blueprints, in open workspaces too. A script that sends a new page to the publishing request names its blueprint in the values, `blueprint: { id }`.

## v0.116.0 — 2026-12-27

Tried beside 0.115.0.

- **A type is composed in the order you gave it, on Postgres too (936).** On Postgres a type saved as composed of *Contact*, then *Address*, could be read back as
  *Address*, *Contact*, its file written so, and a form ask its fields so. SQLite kept the order. Both keep it now, in Main and in workspaces, exports and imports.
  Changing the order alone, or what a type is composed of, now raises the definitions' version and says the type is described differently; in a workspace it
  is no longer lost when Main changed the type too, and is a conflict where both changed the order. Migration 180 (`AddCompositionOrder`) only adds
  `sort_order` on `content_type_composition`. `docs/data-model.md`, "What a type is composed of, in order".

  *Upgrading:* nothing to do on SQLite. On Postgres, types take the order their files have when the site starts, or at its next `crombolo types sync`. A file an earlier
  release wrote in the wrong order is left as it is: put its `compositions` in the order you want and sync, or publish it, as any other change.
  A Postgres site without definition files has its compositions in the order they were made; save a type again with the order you want.

- **A Library folder comes out of the recycle bin with what is in it (930).** Restoring one answered *The element is not in the recycle bin*, and moving
  one out left it, and all in it, in no list. Both now bring it back with everything below it as drafts, where it was, or at the top level if that is
  gone. The restore dialog names where a folder, or an item from a folder, goes back to; it never got that far. The Library's recycle bin shows
  folders, and emptying it deletes them. An item or folder you delete from the Library in Main is now in
  the list of changes, as a page is, and can be undone. `crombolo recycle-bin list` and `restore` know the Library's: `--library` shows them alone.
  Migration 179 puts right the folders moved out before. `crombolo site revert` now refuses, by name, what goes back under a page or folder
  that is in the recycle bin since, where it left it in the bin and said nothing. `docs/data-model.md`, "Out of the recycle bin".

  *Upgrading:* a folder missing from the Library since it was moved out of the recycle bin is there again, its items as drafts. Emptying the
  Library's recycle bin left the folders in it, unseen, with what was in them: they show now, and the next emptying deletes them for good, so look
  there first. A script that reads `recycle-bin list` gets rows with `kind` `library`: add `--content` or `--media` to leave them out.

- **What you take out of something in the recycle bin, in a workspace, publishes (935).** An item inside a deleted branch, moved out in a workspace,
  was refused when it was published: *"Winter" is no longer in Main*. It now publishes with what is below it, and the rest of the branch stays in the bin.
  If the branch was restored in Main meanwhile it is refused by name, and if the bin was emptied you are asked about it by name, now also for
  anything else a workspace moved that Main has since deleted for good: that was dropped unsaid. Undoing such a publish, or a restore made by hand,
  was refused where the item had pages below it, saying it had been changed since; it puts them all back in the bin. A publish's summary links each
  deleted item to its own recycle bin, not always to Content's. No migration. `docs/workspaces.md`, "An item moved out of the bin".

  *Upgrading:* an item moved out of a deleted branch in a workspace before the upgrade is still refused: move it again there. A restore made before it, of a page
  with others below, is still undone only by hand. A script that publishes may be asked to accept `gone` for an item its workspace moved.

- **`crombolo site apply --profile` refuses what it doesn't send.** `--under`, `--no-schema`, `--no-files` and `--allow-missing-blobs` were left out unsaid, so an import went
  somewhere else than asked, or brought more. A script that gives one of them with `--profile` stops now: leave it out. Where to place it can be said in the package's `resolutions.json` instead.
- **An import into something in the recycle bin is refused (937).** `crombolo site apply --under` a Library folder in the recycle bin made the new folders in it, and no
  list showed them. With a new item in one it stopped partway, *The parent is in the recycle bin*, after a check that said nothing was in the way. The
  check now says *What it is imported into is in the recycle bin. Restore it, or choose another place*, for pages, media and the Library, by key and by the path it had,
  also into a workspace, with `--profile`, from `start --bundle` and in Settings, Changes. It names the place if you may open it. The API refuses, 400, a Library folder made in one in the recycle bin.
  No migration. `docs/content-transfer.md`.

  *Upgrading:* restoring a folder from the recycle bin brings back what an earlier import made in it. A script that applies a package under something in the recycle bin now fails.

- **A checkout behind the site can be published (927).** Every publish of a definition raises the version in Main's `schema.ts`. A checkout or a workspace taken
  before that was then refused when it was published: *files are at 1.1.0+0, database at 1.2.0+0; running in compatibility mode*. A publish now
  goes by Main's version, whatever the workspace's `schema.ts` says. One that differs in its version alone is no longer listed as changed, in conflict or kept in the history; its URLs
  and environments still merge. The same for workspaces open meanwhile, published together, approved, scheduled or linked, and for undoing a publish.
  A site's own deploy sets its version as before. No migration. `docs/schema-as-code.md`, "The version is Main's".

  *Upgrading:* nothing to do. A workspace refused for this can be published as it is. A pipeline that raised the version in `schema.ts` and pushed it to a workspace is now told that it isn't
  taken: the publish raises it.

- **A field made again keeps what is in it, in every workspace (933).** A type deleted and made again by its name, or a field given another `key` in its
  definition file, had one key in Main and another in the file. A workspace that then changed or deleted any type showed that field empty, and publishing a
  page from it, whatever had been changed on the page, emptied the field in Main without asking. The two now have one key, and the workspace
  shows what Main has. Pages, block types, compositions, media types and member types are the same. 0.115.0 has the fault too. No migration.
  `docs/schema-as-code.md`, "Removal is retirement".

  *Upgrading:* a site with such a field is put right when it starts, or at its next `crombolo types sync` where it doesn't sync at a start, and so are its open
  workspaces, with what was typed in them. A field already emptied by a publish has its text in the page's earlier versions.

- **A page out of the recycle bin is a draft in every language (919).** A page in several languages came back from the recycle bin saying
  *Published* while visitors got a 404. Publishing one language of it then put every language that had been live back on the site, unasked.
  It now comes back a draft in each, with the pages below it, and publishing one language publishes that one alone. The same for
  Library items, however it was deleted and however it comes back. Undoing the delete still puts back the languages that were live. Migration 178 puts
  right what was restored before and not published since, and takes down nothing that is live. `docs/data-model.md`, "Out of the recycle bin".

  *Upgrading:* a page restored before this release and published since may be live in a language nobody meant to publish. That can't be
  told from one published in all of them, so it is left as it is. For each page you took out of the recycle bin, `crombolo content show <page>` says
  which languages are live, and `crombolo content unpublish <page> --culture <language>` takes one down.

- **A field moved to another type, keeping its key, is moved (928).** A field taken off one type and put on another with the id it had went back
  to the first, or ended on neither, though both saves answered 200; so did a property cut from one definition file to another with its `key`.
  It is now on the type it was put on, with what was written in it. A page that has it through neither type keeps its value, unseen, and has it
  again if the field comes back. A workspace that wrote in it is asked when it is published where that no longer shows. Pages,
  block types, compositions, media types, member types and forms' types are the same. Two types that claim one key are refused by name.
  No migration. `docs/schema-as-code.md`, "Removal is retirement".

  *Upgrading:* a script that puts a field on its new type before taking it off the old one was answered 200, and is now refused with
  400: take it off first. A field lost this way before is on the type it came from, removed, with its values: put it back with its key. Definition
  files that give two types one key, or give a property the key another type's would have with no `key` line, are now refused at start-up and by
  `crombolo types check`: give one of them a key of its own.

- **A workspace keeps every language of a field that started to vary (929).** On a page whose field had begun to vary by language, or had stopped, changing
  any other field in a workspace emptied that one in every language, and publishing took its text off the site. A required field stopped the publish
  instead. What such a field had before is now left alone. No migration. `docs/data-model.md`, "When a type changes".

  *Upgrading:* a workspace still open reads right again without being saved. This happened in releases up to 0.115.0. If you changed whether a field varies by
  language, and then published workspaces, look at those pages for one that is now empty: `crombolo content history <page>` lists the
  versions, and `crombolo content rollback` brings its text back.

- **What was written in a field is not lost when the field is moved or made again (922).** A field moved between a type and its
  composition is a new field of the same name, and what pages had in it stays with the old one. What a workspace had written in it was
  passed over without a word, or put in the new one, depending on what else was saved. It is now asked about when
  the workspace is published, as for a field Main removed, and kept with the old field as Main's own values are. A field that Main
  removed and a workspace adds again, stored the same way, has what was written in it before; it started empty, and publishing emptied it in
  Main too. Of a data type stored another way, the earlier value is asked about and kept. Workspaces published together are asked the same.
- **Publishing a page no longer empties a field Main added (922).** Where a workspace had changed a type, and Main then added a field and filled
  it in on a page the workspace had also changed, publishing emptied that field.
- **Changes names a media item's fields (922)**, as it does a page's. No migration for any of these. `docs/workspaces.md`, "Publishing".

  *Upgrading:* a script that publishes a workspace may have to accept `value-on-removed-property` where Main moved a field.

- **A saved file's text is never thrown away (924).** A code file saved in one workspace just as another was discarded or published could
  read as empty for good, though the save had answered as saved. The text is now held from when it is saved, on SQLite and Postgres, with one
  server or several; the same for files that a publish, an import, a sync, an undo or `crombolo upgrade definitions` keeps. Two people saving
  the same new text at once no longer stops one of them. A file whose text was already lost is no longer shown, published or copied as an
  empty one: it is refused by name, everywhere it is used. No migration. `docs/changes.md`, "Storing and collecting texts".

  *Upgrading:* run `crombolo health` after the upgrade: under Content, *Workspaces* names each file already lost this way, and `crombolo workspace
  diff <name>` names a workspace's. Undo the file's changes, in the workspace's Changes or with `crombolo workspace undo <name> <path>`,
  to have Main's, and make them again; an editor still open on it can save it as it was. The workspace can't be published until then. A
  file a workspace published as empty before the upgrade is not found this way: look for one that is empty in Main, and take its
  earlier text from its history. While an older server runs beside a new one, a save made on the older one can still be lost, so upgrade
  every server.

- **Answering one conflict settles no other (907).** Where a workspace and Main both changed several fields of a page, Library item, blueprint or
  media item, answering one settled the rest as the workspace had them, and Main's changes to those were lost at the publish with nobody
  asked. The back office and `crombolo workspace resolve` answer one at a time, so this was the usual way. Now the others are still
  shown and still stop the publish, until each is answered. An answered one is asked again only if Main changes it after. Answering
  needs the right to change only what is answered. Also fixed: a workspace's text in a field that stops or starts varying by language
  gave way to Main's, once a conflict on that page had been answered. Migration 177 (`AddKeptBases`) only adds `kept_bases` on
  `workspace_document`. `docs/data-model.md`, "A conflict left unanswered".

  *Upgrading:* answers given before the upgrade stand, and so does what they settled: a field settled unasked before it isn't asked again. To
  see what an open workspace would change in Main, compare it before publishing. A script that answers one field and then publishes is now
  refused (409) while others are in conflict: answer each. While an older server runs beside a new one, publish from the new one.

- **A value for a field Main removed is always asked about (909).** Where a workspace had written in a field that Main removed since, its
  publish asked first, but not if a type or data type had been saved in the workspace after the removal: it was published with
  nothing said, and the value was not kept with the field. Nor was it asked where the field came from a composition. It is now asked in
  every order, for pages, media and Library items, in the back office, through the API and by `crombolo workspace publish`. *Changes* and
  `crombolo workspace diff` show the value until then, and once accepted it is kept, and comes back with the field. A workspace that took a
  composition off a type, or removed a field it had added, can be published where something was written in that field: it
  failed before. No migration. `docs/workspaces.md`, "Publishing".

  *Upgrading:* a script that publishes a workspace may have to accept `value-on-removed-property` where it did not before.

- **A publish says what is in the recycle bin, and how much a deletion takes with it (913).** A page, media item or Library item changed in
  a workspace, and moved to Main's recycle bin since, was published with nothing said: the change went into the bin with it. It is now asked
  about by name, and once accepted the change is kept there, for when the item is restored. A page or media folder a workspace deletes, or moves
  to the recycle bin, was asked about by its own name alone, though everything below it goes too. It now says how many, *12 pages go with
  it*, counting what Main has added there since, with the pages listed. If more has been added by the time you publish, you are asked again. The
  same in the back office, for whoever approves it, through the API and by `crombolo workspace publish`. Someone looking at
  a workspace they are not in is no longer told the names of deleted items they may not open. No migration. `docs/workspaces.md`.

  *Upgrading:* a script that publishes a workspace may now have to accept `in-recycle-bin`: `crombolo workspace publish … --accept-lossy
  in-recycle-bin`. A publish set for a time doesn't go ahead if something it changes is moved to the recycle bin before then, and says
  so. `page-deleted` alone still accepts every deletion, whatever goes with it.

- **Clearing a schedule publishes nothing (911).** Taking a page's or Library item's times away published its draft, and so did
  setting only a time to come down. Now a publish that carries a schedule only sets or clears times: the draft stays a draft, and what
  is live stays as it was. A publish without a schedule, or with a time already past, publishes at once as before, and one
  request can publish one language and schedule another. The message and the history say what was done: *Schedule
  cleared*, *Unpublishing scheduled*. No migration. `docs/api-contract.md`, `docs/audit-log.md`, "Times".

  *Upgrading:* a script that publishes through the Management API by sending an empty `schedule`, or one with only an
  `unpublishTime`, now publishes nothing. Leave `schedule` out to publish. To publish now and take down later, send a `publishTime` already
  past beside the `unpublishTime`. Webhooks: `Crombolo.ElementPublish` is no longer sent for a Library item that was only
  scheduled, and `Crombolo.ChangePublished` for a page's schedule cleared says `Kind: schedule`. In the audit log, times cleared, or a time to come down
  set alone, are `Schedule`, where they were `Publish`.

- **What is written in a language the site lacks is refused (897).** A page, Library item or blueprint saved with a language the
  site doesn't have was answered as saved, and what was written in that language was gone. That happened most in a workspace that adds a
  language, which Main has only once the workspace is published. Such a save is now refused, naming the language, and nothing of
  it is saved: in the back office, by `crombolo`, here and with `--profile`, through an agent, from a site's own code and through the
  Management API. For a language the workspace added, it says that you can write in it once the workspace is published. Media
  was refused already, and now says the same. In a workspace, the back office offers only the languages you can write
  in; the Languages screen and the dictionary still show the new one. An empty version in a language the site lacks is left out, and
  the rest is saved, for media too. Scheduling, unpublishing, publishing a branch or bringing back in a language the site
  lacks answered as done and did nothing; each is refused in the same words, and so is `crombolo content unschedule`. No migration. `docs/workspaces.md`, "Languages, the dictionary, blueprints and forms".

  *Upgrading:* a script that sends a language the site lacks to the Management API now gets a 400, where it got a 200 or 201 and lost
  the text, or changed nothing. Add the language to the site first, or publish the workspace that adds it.

- **An extension is installed at a version this site can run (871).** With no version asked for, or a range, the newest stable
  version made for the site's own Crombolo is installed or upgraded to: in the Marketplace, by `crombolo extension install` and
  `upgrade`, and through a site's host. The latest was taken before, whatever it needed. The version, what it asks for and what it
  adds are that version's, and it is the one installed, even if another is published meanwhile. A newer version that needs a later
  Crombolo is named, and isn't offered. Where none fits, or an exact version asked for doesn't, it is refused before
  anything is downloaded, naming the Crombolo it needs. No migration. `docs/bundles.md`, "Which version".

  *Upgrading:* `crombolo extension upgrade` with nothing newer to go to now changes nothing and says so, where it installed the
  same version again; `crombolo extension install` still does. An extension's own `package.json` names its exact version, not a
  range. `crombolo extension install --dry-run --profile` asks the site, so it needs signing in to it. For people who
  host Crombolo: `installExtension` refuses a version that isn't for the site's Crombolo, and the remote protocol has
  `extension-offer`. An older hosted site still chooses the latest.

- **Your profile is a page (870).** It has an address, `/crombolo/section/profile`, and opens for everyone who signs in, whatever
  their groups. It holds what the panel at the side held: your picture and language, the theme, your password, two-factor sign-in,
  what is signed in as you, comment e-mails, command-line tokens and your history. Your picture at the top right now opens a menu:
  *Your profile*, *View as* for an administrator, and *Sign out*. Leaving with a language not saved asks first. Boxes
  and actions that extensions added to the panel are on the page, with nothing to change. For someone who manages users, *Edit*
  opened their own page under Users; that is now reached from Settings, Users. No migration. `docs/backoffice-hosting.md`,
  "Your profile".

  *Upgrading:* with several servers, *Your profile* opens once every server is on this release.

- **A page is updated in one language alone (862).** `crombolo content update --culture de-DE --publish` saved German and
  published every language the page has, a colleague's unfinished English with it. It now publishes German alone, and so do
  `content block add`, `move`, `remove` and `update`, here, with `--profile` and, for `content update`, with `--to-main` and for a
  Library element. Without `--culture`, `--publish` publishes every language, as before. Each says which languages it published,
  and in `-o json` as `cultures`; the block commands now answer `published` too. Someone whose groups allow only some languages
  can save a page that has others with these commands, where they were refused. They are still
  refused another language, a publish of every language, what every language shares where their groups leave it, and another
  language's words in a shared block. A language they may not edit is kept where a save leaves it out: one sent to the
  Management API without it used to clear it. No migration. `docs/operations.md`, "One language of a page".

  *Upgrading:* a script that used `--culture` with `--publish` to publish every language should publish them with a command of
  its own that leaves `--culture` out: `crombolo content publish <page>`. A hosted site on an older release publishes every
  language whichever is named, so with `--profile` these commands refuse `--culture` with `--publish` there, changing nothing.

- **The Marketplace lists every extension (872).** Only extensions carrying both the keyword `crombolo-extension` and the older
  `crombolo-bundle` were listed; one with either is now. A search lists those with its words in their name, description or
  publisher, where it listed every extension whatever was typed. Text over 20 characters works, where it emptied the page, and an
  extension's exact name finds it even without a keyword. A search that fails says so, where it looked as if nothing were
  published. The extensions are a list to a screen reader. No migration. `docs/bundles.md`, "Finding packages on npm".

- **An import into the same workspace again keeps what people changed there (877).** `crombolo site import` and `site apply` take
  `--keep-edits` with `--workspace`, here and with `--profile`, so a pipeline can import into one workspace on each run while people
  work in it. Their edits are kept; where the import changed the same thing nothing is staged and each conflict is listed. What the
  last import brought and this one doesn't goes back to Main's, so import everything each time. A workspace someone has opened is
  updated and not sent for approval; one nobody has opened is replaced and sent as before. `--dry-run` says which it would be. Code
  gives `keepEdits: true` to `contentImport`. Without the option an import does as it did. No migration.
  `docs/content-transfer.md`, "An import into the same workspace again".

  *Upgrading:* the site needs this release; an older one is told apart before anything is sent. A workspace imported into before the
  upgrade and opened since can't be updated this way, as what was changed there isn't known: publish it or discard it, or name another.

- **A language a workspace removes is said before it is published (861).** On a site with no `schema/languages.ts`, a workspace
  that removed a language was published without saying so, and its list of changes named every language as added. Its languages are
  now compared with those the site has: only what it adds, changes or removes is listed. One that is removed and has pages in it has
  to be accepted, as on any other site: in the review, by an approver, at a set time, in a release, and by `crombolo workspace
  publish` with `--accept-lossy`, whose `toAccept` has it in `-o json`. No migration. `docs/workspaces.md`, "Languages, the
  dictionary, blueprints and forms".

  *Upgrading:* on a site with no `schema/languages.ts`, a workspace opened and changed before this release did not keep which
  languages it began from. The ones it removed stay as they are when it is published: remove them again afterwards (888).

- **Five corrections to what Crombolo says and does (876).** No migration.
  - Changing a type with `--workspace` from the command line starts from Main as it is now. Removing or changing a field that Main
    gained after the workspace opened said it worked and was not recorded properly. A second such change to a type the workspace had
    already changed replaced the first; both are now kept. `docs/workspaces.md`, "It follows Main's types".
  - `crombolo changes <id>` says how many pages a change holds, where it said "undefined page(s)".
  - Installing or upgrading an extension says that it takes effect when the site restarts, and that it is turned off where it is. It no longer says that
    developers must turn it on, or that its screens run in the browser.
  - *Yours to decide* is shown only to someone whose approval would be taken, in the Inbox and by `crombolo approvals show`.
  - The "Set up approvals" walkthroughs no longer name the Approvals section, which went in 854.

  *Upgrading:* a command with `--workspace` is now refused where Main and the workspace have changed the same thing differently, saying
  to run `crombolo workspace update` first, and `assets new` or `components new` for a file already made in that workspace is refused.

- **A picture added in a workspace is shown there (866).** One not yet in Main was an empty frame on its *Details* and in the
  pickers. It is shown now, in each language, with its focal point and crops, and one replaced there shows the workspace's file. The
  media list in a workspace holds what the workspace added, where it held Main's alone. The file goes only to someone signed
  in to the back office who may open that item in that workspace, and no cache keeps it: to visitors, members and everyone else
  it is still a 404, its crops too. No migration. `docs/workspaces.md`, "Media and the Library".

- **The History tab offers only its restore buttons in a workspace too (867).** *Save* and the *More* menu stayed beside them there,
  and so did *Save*, *Save and preview* and *Publish without approval* on a page in Main that a workflow covers. They come back on
  leaving the tab, and what was typed is kept. No migration.

- **Dictionary changes made from the command line can be undone (864).** `crombolo dictionary set`, `rename`, `move`, `remove` and
  `import` are now listed among a site's changes, with who made them, and `crombolo revert <change>` undoes one, here and with
  `--profile`. They gather with the person's other edits, as in the back office; an import is always a change of its own, so undoing
  it takes nothing else back. `-o json` gives the change's id as `change`. What changed nothing, and a dry run, are not listed. No
  migration. `docs/changes.md`, "Direct edits".

  *Upgrading:* with `--profile` the site needs this release; an older one makes the change and records nothing, and `change` is null.

- **Undoing a change takes no one else's work with it (895).** Where two people changed the same file by turns within ten minutes, each
  of them kept one change with the whole file before and after, and undoing one could take part of the other's: the dictionary,
  a stylesheet, a component, a type, a language or a settings file. A change is now finished as soon as somebody else changes a file it holds, a
  publish and an import among them, so each is undone by itself, newest first. *Import* in the back office's dictionary is listed as a
  change of its own, as `crombolo dictionary import` is, and can be undone; it was not listed, and undoing an earlier change
  took it away and said nothing. Undoing is also refused where a file is no longer as the change left it, however that came about. Two people
  saving dictionary items at the same moment no longer get an error. No migration. `docs/changes.md`, "Direct edits".

  *Upgrading:* a change to a file that was edited since outside the back office, by a deploy or by hand, is no longer undone: that undo put the
  older file over the edit. Two changes an earlier release kept while each was changing the same file can't be undone; put the file right by hand.

- **Unscheduling in a workspace says what Main has scheduled (865).** `crombolo content unschedule <page> --workspace <name>` said
  *Nothing was scheduled* of a page with a time set in Main, and the page still went live. It now names each such page with when, and
  says that the command without `--workspace` clears it. Nothing in Main is cleared. The same with `--descendants`, `--dry-run` and
  `--profile`, and as `scheduledInMain` in `-o json`. A hosted site on an older release says what it did. No migration.
  `docs/workspaces.md`, "From the command line".

- **Finding and showing content keeps to a person's start folders (863).** Signed in, in a site's own folder, `crombolo content
  find` listed and counted every page and Library item. It now answers as the back office and a hosted site do: within your start
  folders and what you may read. `content show --references` and `media show --references` count what you may not open without
  naming it, *and 2 you may not open*, here and with `--profile`, and as `hidden` in `-o json`. The same holds in the folder for
  `content access`, `recycle-bin list` and `restore`, `content export` and `commerce match`, and on a hosted site for who may see a
  page. With nobody signed in, the command line reaches everything, as before. No migration.
  `docs/operations.md`, "What you may read".

  *Upgrading:* a script that signs in as someone with start folders, or whose groups may not read some pages, now finds fewer
  pages; `--under` and `--parent` a page they may not open are refused as not found, with `--profile` too. `content export --all` is
  refused to someone who may not open every page, Library item and media item: name the pages with `--root`, or run it as someone who
  may. A hosted site on an older release still names all that uses an item.

- **Walkthroughs for what the guides left out (873).** New ones on the site about Crombolo, in English and Spanish: *Work on pages from
  the command line* (finding, copying and moving a page, a menu, an earlier version, a page taken down and brought back), *Move media
  in and out*, and *Undo a published workspace*, from the command line and in the back office. *Review and approve* now shows accepting
  what a workspace takes away and, from the command line, rejecting a change and answering a comment. *A site in several languages*
  shows the dictionary. No migration.

- **Walkthroughs for Insights, extensions, search, history and apps (874).** New ones on the site about Crombolo, in English and
  Spanish: connecting Google Analytics and reading its figures, adding an extension, and helping visitors find things, each from the
  command line and in the back office; going back to an earlier version and planning ahead, in the back office; and using your content
  in an app. Insights has a feature page, and *Write an extension* is a guide, in English. No command is new, and no migration.

- **People are mentioned by a handle (869).** Everyone who signs in to the back office has one, letters only, made from their name:
  Ada Lovelace is `@adalovelace`. Typing `@` in a comment offers people by handle and by any part of their name, and a handle
  typed by hand counts as well, in the back office, with `--text` and over the remote protocol. A comment shows the handle, and the
  person's picture and name when it is pointed at. Naming someone who can't open the item stops the comment, says who, and keeps
  what was written. A person changes theirs on *Your profile*, and an administrator anyone's under Users, also where users are managed
  elsewhere. Earlier mentions stay with the right person, and comments from before are as they were. `crombolo users new`,
  `invite` and `update` take `--handle`, `show` and `list` give it, and `--mention` takes one. Migration 176 adds the
  handle to `user_account` and `page_comment_told`, and gives everyone theirs. `docs/comments.md`, "Mentions and replies".

  *Upgrading:* nothing to do. A user that an older server makes beside this one is given a handle within the hour, or when next
  listed or mentioned. A users file from an older release leaves the handles here as they are. An older live site says it needs a
  newer crombolo for `--handle` and for a mention by one. A rejection's note that names somebody's handle now mentions them.
  For people who host Crombolo: the remote protocol has `users-handle` and `comment-handles`.

- **A field every language shares is published in each language that is live (899).** A workspace that changed one published the page
  in the languages it had when the workspace opened. One gone live since was left marked with an unpublished change, though
  visitors saw the new value. The next workspace to change the page was then refused over a draft in Main that nobody had made,
  or over a new name in that language that "was changed in both". Publishing a workspace now publishes such a page, or Library
  item, in every language that is live in Main: by hand, on approval, at a set time and in a release. A real draft in one of them
  is still asked about, and one taken down stays down. Undoing the publish puts each language back. No migration.
  `docs/workspaces.md`, "What goes live".

  *Upgrading:* nothing to do. A page an earlier release left this way is published by the next workspace that changes it, with
  nothing to accept. Someone limited to some languages can no longer publish a workspace that changes a shared field on a page live
  in a language that is not theirs, also where it went live after the workspace opened. A workspace waiting for approval or
  for its time may now be asked about a draft in such a language.

- **Undoing a publish that added a language takes it out again (900).** The undo took it out of `schema/languages.ts` and left it in
  Main, where a page could be given it and no workspace had it. It is now deleted from Main, as a workspace that removes it does
  (888), and user groups and `domains.ts` are written without it. Where something is in it, the undo says what goes, which has to be
  accepted, and only an administrator may do it at once. It is refused where Main would refuse it. In a workspace, all of that is asked
  as the workspace is published. A language that was in Main before the change stays. The same holds for one added in Settings.
  `crombolo revert` takes `--accept <item>`. No migration. `docs/changes.md`, "A language the change added".

  *Upgrading:* a change made by an earlier release did not keep which languages it added, so undoing one leaves them in Main and now
  in `schema/languages.ts` too. Delete one there if it is not wanted. An older `crombolo revert` cannot accept what goes: undo it in
  the back office, or update the command line.

- **A person's picture is shown where they are named (868).** Releases, workspaces, approvals, the Inbox, comments, the History
  tab, the Overview, translations and the audit log show each person's picture beside their name, or their initials on a colour that
  is always theirs. A new picture is seen everywhere at once. Choosing one on *Your profile* shows it in a circle, to drag and
  zoom, with the keyboard too, and it is kept as you save it there. What is kept is a square, without the place, camera and date a
  photo carries. Someone who signs in with a service, such as Google or Microsoft Entra, has the picture it has of them until
  they set or remove theirs, and can go back to it. `crombolo users update <user> --picture <file>` and `--no-picture` do it for someone
  else, here and with `--profile`. The History tab's versions are titled by what was done, with when and who under it. Migration
  175 adds columns to `user_account`. `docs/backoffice-hosting.md`, "People's pictures"; `docs/operations.md`, "Pictures from a
  sign-in service".

  *Upgrading:* the file of a person's picture is now a 404 to anyone not signed in to the back office. A site whose pages show
  one to visitors, an author's portrait say, should use a media item. Copies a CDN already has stay until they expire or are purged, and a
  bucket that anyone can read still gives a file to someone who knows its address, which can't be guessed. While an older server
  runs beside this one, it still serves them to anyone.
  Pictures already there are made into plain squares as the site runs, and lose their place and camera details; nothing waits for it. One that
  can't be read is not shown, and the log names whose it is: they choose another. A TIFF is no longer taken.
  With `entra()`, back-office sign-in now also asks for `User.Read`, to read people's pictures. Where your tenant wants an
  administrator's approval for it, give it before upgrading, or set `pictures: false` on the provider. An older live site says it
  needs a newer crombolo for `--picture`. For people who host Crombolo: the remote protocol has `users-picture`.

- **What was made in a workspace is moved and deleted there (891).** A picture, a media folder or a page made in a workspace couldn't
  be deleted there, nor media moved or put in the recycle bin. Each now works for whoever may do it to Main's, in the back office and
  with `crombolo media move` and `delete` with `--workspace`, here and with `--profile`, and changes nothing in Main or another
  workspace. An item made there and deleted leaves nothing to publish; its file goes with it unless something else uses it. *Used by*, and
  what is said before something in use is deleted, count what the workspace uses it in. *Used by* for a page or media item you may not
  open is refused, as opening it is. No migration. `docs/workspaces.md`, "Media and the Library".

- **Everything a workspace offers works there, for every type (892).** Each act was tried on what a workspace made, on what Main has
  and on what the workspace changed, and what failed is put right. No migration. `docs/workspaces.md`, "Every operation is tried".
  - A publish that couldn't do all it was asked said it had worked. It now stops with the reason, leaving Main as it was and the
    workspace kept: something moved to a place Main has deleted, or a dictionary name Main has given another item since.
  - Published where they were lost: the order media and Library items were put in, dictionary names used again or traded, and the
    removal of a data type, which stayed in Main's lists.
  - A component, stylesheet or script renamed to the name it had was removed from the workspace. It is now left as it is.
  - A second `crombolo content update library:/… --workspace` or `media update --workspace` started from Main's values and lost what the
    first had changed. `media folder new --workspace` under a folder made or renamed there made another at the top.
  - A type that items in the workspace use is refused, as in Main, where it answered with an error. So is a data type that a
    type there uses, which was deleted without a word.
  - A page type made there has its template there. Who may see a media folder made there can be set, `crombolo forms new` and `forms
    remove` with `--workspace` read the forms and types made there, and a type is offered the workspace's blueprints.
  - Library items made there are in the tree in their folder and found by path, and what a type composes and where it may go is said there.
  - Search and sharing settings are used as soon as they are published, on every server, not up to ten seconds later.

  *Upgrading:* a publish that would have gone through leaving something out is now refused, saying what to change. In a workspace,
  delete the pages of a type before the type. A data type a workspace deleted in an earlier release leaves Main's lists at the next sync of
  changed definitions (903).

- **A type or data type that is deleted is gone (903).** One deleted in a workspace was still in Main's lists after the
  publish, and pages could be made of it; a data type whose file was taken away stayed for good; and in Main, deleting a data type that only a
  removed field had used failed with an error. Now a deleted type or data type is in no list, search or picker, and nothing new can be
  made of it, whether it goes in the back office, by a publish, or with `crombolo types remove` and a sync. What is made of a type
  still opens and is saved, and a data type kept values need is kept out of sight until they go. Making one again with the
  same name brings the old one back, with its items and values, and so does undoing the delete. Refusing to delete a data type in use
  now names the types that use it. No migration. `docs/schema-as-code.md`, "Removal is retirement".

  *Upgrading:* types and data types deleted in an earlier release go from the lists too. The next sync of changed definitions retires
  data types that have no file and that no type uses: they leave the lists, their settings are kept, and one made again by its name or
  its file comes back as it was. `crombolo types purge` now also deletes for good the types and data types retired longer ago than
  `--older-than` that nothing needs.

- **A type or editor is saved in a workspace whatever someone else is publishing (901).** A save made while another workspace that
  added a type and a page of it was being published could fail with an error naming that type and page. It now waits for the publish
  and is made against Main as it is after. The same holds for page, element and media types, data types, languages, moving a type to
  a folder, and opening or updating a workspace, on several servers too. Where the two really don't go together, the answer is a 409
  that says to update the workspace from Main and try again. Types that can't be used are refused with the reason, no longer as a
  server error. No migration. `docs/workspaces.md`, "It follows Main's types".

  *Upgrading:* nothing to do.

- **Every change has a place that takes it (906).** Where Main takes changes only from a workspace, or a workflow covers the Library or types
  and code, some changes were refused in both places. No migration. `docs/workspaces.md`, "Which place takes what", lists them all.
  - A workspace takes a Library item copied, a page, media or data type copied, a type imported, a page type's template however it is
    made, and a type made another kind.
  - Main takes folders made, renamed, moved and deleted, and a type moved in its tree. A Library folder with items in it isn't
    deleted there: *This folder has items in it. Delete them first, in a workspace.* Renaming a folder with actions or forms in it is still a change to them.
  - Member types are Main's, as no workspace holds them. A workflow covering types still covers them: an administrator goes ahead with a reason,
    for deleting and importing too.
  - An import in *Settings → Schema* is Main's: it brings only the settings file, languages, member types and user groups. One bringing a member
    type asks for a reason under a workflow covering types.
  - Deleting a Library item for good through the API went ahead in Main where a workflow or the setting covers it. It is refused now, as
    moving it to the recycle bin is.
  - Copying and importing a type is checked and recorded as saving one is. The back office offers each of these only where it is taken.
  - `crombolo content copy library:/…` takes `--workspace`, here and with `--profile`.

  *Upgrading:* with `mainWorkspaceOnly` on, anyone who may change member types now changes them in Main, with no
  workspace in between. To have them reviewed, name types and code in a workflow. With that and `CROMBOLO_PUBLISH_WITHOUT_APPROVAL=false`,
  nobody can change one.

- **A type that allows itself keeps that when it is made (912).** A type made in a workspace with itself among those allowed under it lost
  it without a word, and so did an imported one in Main. Naming a type there that does not exist is refused, 400: *There is no type "…" to allow under this one.*
  In a workspace a page or a media item is made, moved or copied only where the workspace's own types allow it; Main's were asked before.
  `crombolo types new --workspace` makes a type a page can be made of at once. No migration.

  *Upgrading:* a script that saves a type naming one that does not exist now gets a 400 where that name was dropped.

- **An access rule names only groups and members that exist (914).** A rule for a page sent to the Management API with a member group
  or a member there is none of was saved, and the page published for nobody. It is refused now, by name, and nothing is saved: in
  Main and in a workspace, and for who may see or change a media folder or file too. The command line refused already. A group or
  member deleted after a rule named it stays in the rule and lets nobody in, as before. No migration. `docs/rendering.md`.

  *Upgrading:* code that sets a rule makes its groups and members first. Rules already saved are as they were.

- **An earlier version says the names it had (917).** A version of a page or a Library item in several languages said today's names, whichever
  version it was. Now it says its own, in each language it had then, and none of a language added since: in *Rollback*, in *Changes* and when
  comparing versions, in a change sent to another site, and in one whose work is reopened as a workspace. `crombolo content history show`
  gives the name in each language, and `names` in its JSON. Rolling back always restored the right name, and still does. No migration.

- **Synonyms are written for a language the workspace adds (910).** In a workspace, synonyms were taken only for Main's languages:
  one the workspace adds was refused, and one it removes still offered. They go by the workspace's own now, in *Settings* →
  *Search*, over the API and with `crombolo synonyms --workspace`. A publish that would leave synonyms for a language Main won't have
  names them and asks first. No migration. `docs/search.md`, "Synonyms".

  *Upgrading:* a publish or an apply run by a script that would leave some stops until it accepts `synonyms-without-language`.

- **A rollback in a workspace restores every language's name (921).** Rolling back a page or a Library item there to a version saved in one
  language restored that language's name alone, and left the others with their newer ones. Now each has the name it had then, and *What rolls
  back* lists them. One language alone, or chosen fields, still restore only what they name. A media version from before its type varied by
  language says the name it had, not today's; restoring one does what it did. No migration.

  *Upgrading:* someone limited to some languages is now refused such a rollback where it would rename another language. They can choose their own language alone.

- **Children are sorted by their name in the language asked for (915).** *Sort children* by name went by each item's first name, whichever
  language was picked, and put *Ö* after *Z*. Pages go by the names of the language picked there, and media by the one chosen under Site,
  letters in that language's own order; an item without a name there goes by the one it is shown under. Over the API, no `culture` means
  the site's default, and media takes one as pages do. No migration. `docs/api-contract.md`.

  *Upgrading:* a `sort-children` request naming a language the site does not have is refused, where it was ignored.

- **A type made from a block type stops no workspace (904).** The back office offers block types as compositions, and saved a page or
  block type made from one. The site's own files could not say so: after that, no type could be saved in a workspace,
  a workspace that made one could not be published, and the site did not start again. A page type, block type or composition may
  now be made from any of the three, in the back office, a type's file and an imported one, over the API, with `crombolo types`
  and in a change from another site. One made from a type that ships, such as *Menu* or *File*, was saved with no file, so
  workspaces never had it; it now gets one. A form's type may be made from compositions alone: anything else was saved, with the
  same result, and is now refused, and isn't offered. Where a workspace's types can't be used, the answer names the type. No
  migration. `docs/schema-as-code.md`, "What a type may be composed of".

  *Upgrading:* a site with a page or block type made from a block type starts again, and needs nothing. One made from a type that
  ships, in an earlier release, has no file until it is saved: open each and save it, before any other type is published. One with nothing made
  of it may be gone by then: make it again with the same alias, and it is the same type. A site with a form's type made from a page or
  block type doesn't start, and says which file: take that out of its `compositions`. A site on an earlier release refuses a change
  that brings a type made from a block type.

- **The compositions offered are ones a save takes, and nothing is left out silently (923).** A type that doesn't vary by language was
  offered compositions with a field that does, and a form's type not saved yet was offered page and block types: the save refused both. They
  are no longer offered, and where a save does refuse one it names the field. `crombolo types …` and `crombolo components new` with
  `--workspace` find a type, a field or a data type made only in that workspace, where they said the site had none; `types show` and
  `types list` take `--workspace` too. A type imported from a `.udt` file whose composition isn't on the site is refused, naming it,
  where it was made without it. Compositions in a file exported from Umbraco were not read at all: now they are, and a file exported here
  has them where Umbraco looks. A type allowed beneath an imported one that isn't on the site is still left out, and the answer now
  says which. No migration. `docs/schema-as-code.md`, "What a type may be composed of".

  *Upgrading:* import a type's compositions before the type itself. A script reading the refusal *has fields that vary by culture* finds
  *has a field that varies by language* instead.

- **A refused publish is said in plain words, and an approver accepts what they saw (920).** Taking away a type still in use was refused with the
  names of the pages, media and members using it, whoever asked. It names those you may open and counts the rest: *"News", "Offers" and
  2 you may not open*. Where the reason is kept for several people to read, it gives the number alone. The back office no longer says
  *Accept "page-deleted" to go ahead*: what is asked about is there to tick, now also when you publish or schedule a release, and
  when you change the time of a workspace. The command line and API say what they said. If more goes with something by the time an approver
  accepts it, that isn't kept, and they are asked again with the new count. No migration. `docs/workflows.md`, "What a
  workspace takes away".

  *Upgrading:* nothing to do. A program that marks things for approval may send `accept` as it was shown; without it, nothing changes.

- **Approving a deletion covers only what was shown (925).** Where a workflow decides the deletion of a page or media item, its
  approver was not told what goes with it, and anything added below it in Main before the last approval was deleted unseen. The Inbox and
  `crombolo approvals show` now say how many, *12 pages go with it*. If more has been added by the time you approve, that isn't kept and
  you are shown the new count. If more is added after, it isn't taken: the workspace is sent back or isn't published, and a release asks whoever
  publishes it. A deletion of fewer than was approved goes ahead. `crombolo approvals approve` says how many go with
  each deletion it approves. No migration. `docs/workflows.md`, "A deletion its workflow decides".

  *Upgrading:* a workspace approved in full before the upgrade, and still to be published, takes whatever goes with its deletions, as it did. To have
  that asked, open it to change and send it again. One approved in part is held to what goes when its last approval is given. A program
  that approves may send `accept` as it was shown; without it, it approves what goes at that moment.

- **A draft in Main is not published, lost or put back by a workspace unsaid (926).** Every operation is now tried where Main's page or Library
  item has a draft, and three faults were found:
  - undoing the deletion of a page or Library item that was live with a newer draft made the draft live. It brings back what was live,
    with the draft beside it.
  - publishing a workspace that deletes something for good didn't say that changes in Main not published go too, its own or those of what is below it.
    It says so, and asks again when one is saved after you looked.
  - copying a change to another workspace put back everything else on the page as it was when the first workspace began, over what Main had since,
    and a conflict with Main was lost. Only what was changed is copied, and the conflict is still asked about.

  No migration. `docs/workspaces.md`, "Every operation is tried".

  *Upgrading:* the undo of such a deletion made before the upgrade brings the page back as a draft, not live, and says so: what was live
  wasn't kept. A copy made before the upgrade is as it was: compare the page with Main before you publish it.

- **Undoing a deletion for good brings back all that was below it (931).** A page or media folder deleted for good by a workspace's publish, or a page deleted
  in Main, came back alone when the deletion was undone, and nothing said that what was below it was lost. Each item now comes back in its place,
  live or a draft as it was, with a newer draft beside it, in Main and in a workspace.
  - The change says how many it holds, and the undo how many come back.
  - What has been made again since, or is in the recycle bin by itself, is left and said. So is a picture whose file is gone: emptying the
    bin deletes files.
  - Pages deleted from the recycle bin come back when the change that moved them there is undone.
  - Where the same workspace, or an edit in Main not yet published, had also changed or moved something below, the undo was refused. It is done,
    and what a workspace changed comes back as it was before.
  - Hostnames come back in Main, but for one another page has now, which is said. A workspace holds none, so an undo put in one says which to set again. A schedule
    doesn't come back, and that is said too.
  - *Upgrading:* a change recorded before 0.116.0 kept the item at the top alone. Undoing it does as before, and says that what was below doesn't come back.
    Who might see it wasn't kept either: see *Security*, below.

- **Undoing a move to the recycle bin puts live again all that it took down (934).** Only the item at the top was live again. The pages below it
  came back as drafts, and nothing said so. Each page is now live or a draft as it was, in each language, with a newer draft beside it, in Main and in a workspace.
  Restoring from the recycle bin by hand still brings drafts back.
  - The same once the recycle bin is emptied. A page deleted for good from inside something in the recycle bin was lost: it now comes back too.
  - What the same workspace had edited or moved below it comes back as it was before.
  - A page moved to the recycle bin in Main, then deleted for good there, came back without its fields on some sites. They are kept.
  - The undo can itself be undone.
  - The change says how many went with the item, and counts them among its pages. `crombolo revert` and `crombolo site revert` do the same.
  - No migration. `docs/changes.md`, "Below what went to the recycle bin".

  *Upgrading:* a move to the recycle bin made before the upgrade brings those below back as drafts, and now says so: publish the ones that should be live. The item at
  the top comes back live, unless who may see it may have changed since: see *Security*, below.

### Security

- **Undoing a deletion for good no longer opens a members-only page to everybody (931).** From 0.113.0, a page deleted for good came back live when the change
  was undone, without its public access rule, so what only members could read was open to every visitor. So did a protected media file or folder.
  - Its rule is now back with it, in Main and in a workspace, and so is that of each page, folder and file below it. A member group renamed since is followed.
  - Where the rule can't be as it was, because its sign-in or no-access page is gone, or the page above that held it is gone or lets more people in, the page
    comes back as a draft, and the undo says so. A file has the rule set on itself instead.
  - Undoing a move to the recycle bin asks the same, and so does `crombolo site revert` of a replaced site: a rule taken off while the page was in the bin is put back.
  - For a move to the bin made before the upgrade there is no rule to put back. Where a rule on the page, or on one above where it goes back to, was changed or
    taken off after the move, the page comes back as a draft, and the undo says so (934). The same where the audit log no longer goes back to the move.
  - No migration. `docs/changes.md`, "Who may see what comes back".

  *Upgrading:* a change recorded before 0.116.0 doesn't say whether there was a rule. Undoing it brings a page back as a draft, and a file closed to
  visitors, and says so: check who may see it before you publish it. **If this site has undone a deletion since 0.113.0, look at it now:** in *Changes*, or with
  `crombolo changes`, find each *Revert of …*, and each workspace named *Undo …*, open the pages and media that came back, and set who may see those only members should.

- **The recycle bin is kept from someone limited to part of the site (935).** Its lists are empty for them, but the Management API's
  `recycle-bin/document/siblings` and `recycle-bin/media/siblings`, given the key of one item in the bin, answered with the names of those beside it. They are now empty too, as
  the Library's was. No migration.

  *Upgrading:* nothing to do.

- **Someone limited to some languages is held to them when they name none (887).** Their groups' languages were checked only
  where a request named one, and one that names none is for every language. So someone who may publish could publish, schedule, take
  down or bring back a page in languages that are not theirs. It is now refused, saying to name a language, and nothing is changed:
  one page, several, or a page with those below it, in the back office, the command line, the Management API and a site's own code.
  Library items had no check of languages except when restoring a version, and are now held as pages are, a save included. So are
  Library items and media in a workspace they publish, and a time set there for every language. Taking down a mandatory language takes
  a page's others down too, so that needs all of those that are live. A field every language shares can no longer be changed, by
  someone whose groups leave those alone, by sending it as one language's. In the back office they can now save a page or Library item
  whose blocks hold another language, where it was refused though they had changed none of it. A page the same in every language
  is as it was. No migration. `docs/permissions.md`, "The languages someone works in".

  *Upgrading:* a script that signs in as someone limited to some languages has to name one: `--culture` on `crombolo content
  publish`, `unpublish`, `unschedule` and `bring-back`. `crombolo content rollback --culture <language> --publish` publishes that
  language alone for them. A workspace holding a Library item or media changed in a language they do not work in is published by
  someone who does.

- **A start folder holds in a workspace (890).** Someone limited to a folder and working in a workspace could open pages, Library
  items, media and blueprints that others had made there outside it, and a page on a branch their groups may not read. Library items
  they could change, move and delete too. All are now refused, as in Main. What a workspace moved is judged by where it is there and,
  to change it, by where it is in Main as well. Someone not in a workspace could delete or restore a Library item made there, given its
  key or version; it is now *not found*. The *History* tab and `crombolo content history` keep to someone's Library folder and to
  which pages they may read, in Main too. A Library item deleted in a workspace through the Management API waits for the workspace to
  be published; one that Main has was deleted at once. No migration. `docs/permissions.md`, "Where an item is, in a workspace".

  *Upgrading:* someone who works in or approves a workspace no longer opens what is in it outside their start folders. Where
  they should, give a group of theirs that folder.

- **A language a workspace removes is gone once it is published (888).** Publishing took it out of `schema/languages.ts` and left it
  in Main, with its values, though whoever published it was told they went. With nothing in it, nothing was asked, and Main still listed a
  language no new workspace had. Publishing now deletes it from Main with all it holds, as deleting it in Main does (839), in the
  same transaction: by hand, on approval, at a set time and in a release. User groups and `domains.ts` are written without
  it. What goes is listed, and has to be accepted where the language holds anything: dictionary words, host names, schedules, user
  groups and earlier versions count now, not only pages. What was accepted holds only while what is in the language is the same.
  Refused, with the workspace kept: a language Main has made the default, one another falls back to, and one that another workspace,
  sent for approval or scheduled, has changes in. Only an administrator may publish it where the language holds anything. Undoing it
  brings the language back with nothing in it, and says so before it is undone. Only what the workspace removed goes: a
  language that an import does not bring, or that `schema/languages.ts` lacks because it was changed by hand, stays in Main. No migration.
  `docs/workspaces.md`, "Languages, the dictionary, blueprints and forms".

  *Upgrading:* a workspace that removes a language now deletes it for good when it is published. One waiting for approval or
  scheduled has to have the language accepted again. A site may still have a language its `schema/languages.ts` lacks,
  left by an earlier release: Settings, *Languages*, in Main lists it, and a new workspace does not. Delete it there, or with
  `crombolo languages remove <code> --accept deleted --profile <site>`. Where Main is only changed by a workspace, add the
  language in a workspace and publish that, then remove it in another and publish that. To keep it instead, do only the first.

- **What a workspace holds is shown only to who may see it (893).** Someone not in a workspace, who may read and restore a page,
  Library item or media, could read a version the workspace had saved of it, given its number, and restore it in Main. Such a
  version is now *not found* outside the workspace, to administrators too; its members and approvers read it there. *Changes*,
  its comparisons, conflicts and *Publish* gave a workspace's members the values of items outside their start folders. They now
  name the item and what was done to it, with none of its values. Someone looking round a workspace shown to every editor is no
  longer told of Library items, media or blueprints they may not open, nor of any item in its conflicts and in what it would
  publish. No migration. `docs/permissions.md`, "What a workspace holds, and who is shown it".

  *Upgrading:* a script that reads a workspace's version by number through the Management API has to send the
  `Crombolo-Workspace` header. A conflict on an item someone may not open is settled by a member who may.

- **Host names, *Used by* and suggested names keep to what someone may open (894).** Signed in to a site's folder, someone with start
  folders could change the host names of any page with `crombolo domains set` and `clear`, whatever they may do there, and `domains
  list` named them all. They now keep to the pages the person may open, and changing one needs *Culture and hostnames*, as in the
  back office; `list` says how many more pages have host names, `hidden` in `-o json`. In the back office, *Used by*, and what is
  shown before something is deleted or a recycle bin is emptied, named every item. One the person may not open is now *An item you
  may not open*: still counted, for pages, media and Library items, in a workspace too. A wrong path suggested the names beside it
  whoever asked, in `content inspect`, the `media`, `workspace` and `entries` commands, `seo set`, `users groups access` and `site
  export --subtree`; it now suggests only names they may be told. `content find` and `content show` asked for *Pages* in the site's
  folder and *Content* with `--profile`: both now ask for *Pages*. `content unschedule
  --descendants` in a workspace no longer names a page below that the person may not read. No migration. `docs/permissions.md`, "What a person is told of".

  *Upgrading:* a group that runs `content find` or `content show` against a hosted site, or `domains` in a site's folder, needs
  *Pages*; so does what asks the back office's `content-query` address. `domains apply` needs *Culture and hostnames* on every page, and
  `domains undo` on each page it changes, for someone signed in. A media item outside someone's start folder is now *not found* rather
  than refused, so the exit code and the status differ. `content inspect` of a page someone may not read is *not found* too: 404,
  where it was 403.

- **Conflicts and copies of a workspace keep to what someone may open (902).** Anyone working in a workspace could settle a conflict
  on an item they may not change. That now needs what changing the item needs, in its language too, in the back office, on the command
  line and with a workspace linked to another site. A conflict between two workspaces, in a release or beside a scheduled one, showed both values to
  anyone who may open the workspaces; an item they may not open is now named, with no values. A member who may take changes could
  take away a whole workspace, wherever its items are. Only someone who may open all of it can now push it, pull it, link it or
  send it back. Anyone else is refused before anything is sent, and told what they may not open. No migration.
  `docs/permissions.md`, "What a workspace holds, and who is shown it".

  *Upgrading:* a push or pull is as it was for an administrator, and for a token whose groups may open everything. One whose groups
  start at a folder can push only a workspace that keeps to it. Give it a group that may open the rest, or have someone who may
  push it. An older site at the other end keeps to its own rules until it is upgraded.

- **A recorded change is given only to who may open it (908).** Anyone who may take changes from a site was given any recorded change
  whole, and every page edited since a time, wherever the pages are. Only someone who may open all of it is given it now: where each
  item is now, and where the change found and left it, people's details in a table's rows included. Anyone else is refused before
  anything is read, and told what they may not open. The id of a conflict between two workspaces, in a release or beside a scheduled
  one, held a fingerprint of the values, which someone not given them could check a guess against. It no longer can be. No migration.
  `docs/permissions.md`, "What a workspace holds, and who is shown it".

  *Upgrading:* taking a change is as it was for an administrator, and for a token whose groups may open everything. One whose groups
  start at a folder takes only what keeps to it. Someone settling a conflict as the site is upgraded is asked once more.

- **The last lists and refusals that named what someone may not open (905).** Six more places looked at for people limited to part
  of a site. The list of relations of a type names each end only where the person may open it. `crombolo users groups access`
  names the pages below that they may open and counts the rest, `hidden` in `-o json`; a page above that sets the permissions, and that they
  may not be told of, is *a page you may not open*. A form entry, and the Inbox's *Page* filter, says *A page you may not open* for such a page; the filter
  still works. A workspace that can't be discarded, a type whose changes can't be undone, or one that can only be copied, says what uses it by
  name only for what they may open: *Article is used by News and 2 you may not open*. `crombolo media folder new` no longer says that a path outside
  the start folder is a file, or that two items there share a name. Nothing is refused or allowed that wasn't. No migration. `docs/permissions.md`, "What a person is told of".

## v0.115.0 — 2026-12-26

Tried beside 0.114.0.

- **A renamed member group keeps the pages it opens (850).** A page's access and a media item's name the groups they are for,
  and renaming a group changed only the group: its members were locked out of what it opened, and a new group given the old name
  opened it all. A rename now changes the name wherever this site keeps it, at once and on every server: pages and media, in Main
  and in every open workspace, the groups given to sign-in services in the back office, and a tester's copy of a member. What was
  approved, scheduled or marked stays so. `crombolo members import --update` does the same, and leaves a group as it is where
  another has the name. With members held by a live site, a group renamed on either is renamed in both. Settings, Health Check has
  *Member groups*, as `crombolo health` does: it names each page, media item, setting and route for a group that doesn't exist.
  No migration. `docs/data-model.md`, "A member group's new name".

  *Upgrading:* a group renamed before this release left its pages and media naming the old name, and the upgrade can't know the
  new one. Run `crombolo health --group Content` once upgraded: each line names a page or a media item and the group it is for.
  Choose the group again in its access. Do it before making a group with that old name, which would open them. The site's
  own code and settings are not rewritten: after a rename, change the group in templates that read `member.roles`, in routes, and in
  the config.
  A site whose config names a missing group in `members.groups` now starts, where it refused to: the log and health say so as an
  error, and the site's code can't add members to that group until it is right.
  While an older server runs beside this one, a group renamed on it still leaves its pages behind: rename groups once every
  server is on this release, and the live site too where it holds the members.

- **People and access from the command line (166).** `crombolo users new` makes a user who can sign in at once, with a
  password it makes and prints once, or one piped in. `crombolo users groups access show|set|clear` is what a group may do
  on a page and those below, `crombolo members groups rename` renames a member group with its members and pages, and
  `crombolo api-client list|new|remove` looks after API clients. These, `users invite` and `api-client rotate` take
  `--profile` and `--dry-run`. Each needs the rights the back office asks for, and a CI job may do none of them on a live
  site. No migration. `docs/operations.md`, "Running a site from the command line".

  *Upgrading:* `crombolo users invite` prints a link that signs in as the person, so someone who is no administrator can now
  invite only people who would have no more access than they have. `crombolo api-client rotate` prints the secret alone on
  stdout, and its words on stderr: a script that read the second line of its output should read the first, or `secret` in
  `-o json`. An older live site says it needs a newer crombolo.

- **Content is changed on a hosted site from the command line (831).** Every command that makes, changes, publishes or removes
  content now takes `--profile` and `--env`: `crombolo content new`, `update`, `copy`, `move`, `sort`, `delete`, `publish`,
  `unpublish`, `unschedule`, `bring-back` and `check`, `content block`, `content menu`, `content blueprint`, `media move` and
  `delete`, `dictionary` and `recycle-bin empty`. Each does there what it does in a site's own folder, as the person signed in
  to that site, with the same words, exit codes and `-o json`. `--workspace` names a workspace there, and `--to-main` works
  there too. A connection lost part-way is asked again once where that is safe, and makes nothing twice; otherwise the command
  says which command shows whether the change went in. A CI job is refused every change. No migration.
  `docs/operations.md`, "Changing a hosted site's content"; for people who host Crombolo, `docs/remote-protocol.md`, "Changing
  content".

  *Upgrading:* the hosted site needs this release; an older one is told apart before anything is sent. In a site's own folder,
  for someone signed in, these commands now keep to what the back office lets them reach:
  - A page, media item or Library item outside someone's start folders is *not found* (exit code 5), and never named. It was
    refused as not theirs to change (8). Someone whose groups have no start folder for pages reaches none: give the group one.
  - `content sort`, `content block` and `content blueprint new` need *Pages*, and `content menu` *Library*.
    `recycle-bin empty` needs a start folder at the top of what it empties.
  - A CI job could save, publish or take down a page of a hosted site by sending `publishing/{action}` itself, though no
    command did. It is now refused. A pipeline still publishes a workspace.
  - `--dry-run` publishes nothing of a Library item. `content publish library:/… --dry-run` used to publish it.
  - `media delete` and `recycle-bin empty` say when a media item could not be deleted, and exit with 8. They said it was.
  - A workspace that `--workspace` names and nobody has opened is opened only by a change that passes its checks. A refused
    change and a dry run used to leave an empty one open.

- **Media is imported to and exported from a hosted site (845).** `crombolo media import` and `crombolo media export` take
  `--profile`, so a folder of photos goes straight to a site elsewhere, and its library comes back as files in folders, with no
  local copy of the site. Every option works as it does here, files named for a language included. An import asks the site about
  each file first and sends only what it has not got, one at a time, so run again after a stop it goes on from there. A file
  over the site's upload limit is listed, and the rest go on. Where Main takes changes only from a workspace, or a workflow
  covers media, add `--workspace <name>`. What the person may do and the folder they start at hold, and an export has only what
  they may open. A site too old for it is told apart before anything is sent. No migration. `docs/operations.md`, "Media in
  bulk".

  *Upgrading:* on this site too, both commands now do as the back office does:
  - An import runs as whoever is signed in, held to their permissions and start folder, and each item is in the audit log and
    tells webhooks. Links in the folder are listed under `links` in `-o json` and no longer followed, and a file type the back
    office refuses is listed under `unsupported`.
  - An export fetches only what is missing or differs, with `skipped` in `-o json`. Two items of one name are both written, the
    second as `hero-2.jpg`, where the later one used to take the place of the first.

- **Search settings are changed on a hosted site (852).** `crombolo seo show`, `set` and `unset` take `--profile` and
  `--env`, and answer and refuse as they do in a site's own folder. They need *Settings* there, of a person or a CI job's
  group, and that site's audit log names who it was. A page or image is named by its path or key on that site. Each now says
  which site and environment it was on, `where` in `-o json`. The site name, title suffix, sharing image, not-found page and
  holding page go into a workspace with `--workspace`; whether the site is indexed, the sitemap and the robots file are saved
  at once. No migration. `docs/seo.md`, "From the command line".

  *Upgrading:* a hosted site takes these changes at `CROMBOLO_REMOTE_ACCESS=content` or above. In a site's own folder too, a
  site whose content is locked now refuses the values that travel between sites from these commands, and with `--workspace`
  they show the workspace's values instead of Main's. The first line of text is now the site, for a script that reads it.

- **A change sent while a site is being upgraded is refused, not left as a conflict (860).** Staged on a server still behind
  its database, or while editing is paused, each of a change's pages used to come back as a conflict, *could not be made
  here*. It is now refused with a 503 that says to try again shortly, or gives the reason editing is paused, and leaves nothing
  behind: a workspace that was there before is as it was. A whole-site push, and the content an extension's install adds, are
  refused the same. `crombolo push`, `changes stage`, `workspace push`, `workspace pull` and
  `workspace resolve` end as `unavailable` (9), with `server-behind` or `editing-paused` in `-o json`. A page that fails for a
  reason of its own is still a conflict, and is now logged with the change, the page and the step. No migration.
  `docs/changes.md`, "A server that may not write now".

  *Upgrading:* a script that stages changes should try again on exit code 9, or on a 503. An older command line ends
  `changes stage` and `workspace push` as `refused` (8) there, with the same sentence.

- **A notice's link is a button (858).** The address a host leaves with a notice was put on the end of its words, where it
  couldn't be followed. The notice now has a button, *Open* or the words the host gives as `linkLabel`, and stays until it is
  closed. A back office path opens there, asking first about unsaved changes; anything else opens in a new tab. A host may also
  give the heading, as `headline`, in place of *Live* and *Not live yet*, and leave a notice of the kind `info`, for what is
  neither a success nor a failure. A path a browser could take for another site is refused. A notice sent as before without a
  link looks as it did. No migration. `docs/changes.md`, "A host leaves the person a notice".

- **An extension says its site no longer needs attention (859).** The badge beside the site's name stayed for up to five
  minutes after a person had seen to it. An extension's screen can now raise `crombolo:live-site-changed` on `window`
  (`LIVE_SITE_CHANGED` in `@crombolo/crombolo/workspace`), and the badge is read again within 2 seconds, without a reload. No
  migration. `docs/extensions.md`, "The live site".

### Security

- **A CI job can't change a page through the publishing request (831).** A CI job signed in to a hosted site, whose group may
  publish, could save, publish, schedule or take down a page by sending `publishing/{action}` itself, though no command did and
  every other change to a page refused it. It is now refused with a 403, `needs-person`. A pipeline still publishes a workspace.

- **A blocked file type stays blocked however its name is written (845).** An upload named `page.aspx ` with a space after it, or
  with another character that storing it drops, passed the check and was kept as `page.aspx`. The back office, forms and
  `media import` now read the name as it will be kept. Nothing on a Crombolo server runs such a file.

## v0.114.0 — 2026-12-26

Tried beside 0.113.1.

- **The language screens can be read (844).** In the list of languages beside the name of a page, a media item or a Library
  item, the names were white on white in the light theme and as hard to read in the dark one. They take the text colour now,
  and *Open in split view* is always there, after the language's name instead of over it. The button that opens the list says
  *Languages*; with two languages side by side, each side names its own. A field shared by every language always says
  *All languages*, not only under the pointer. In a type's design, each property that varies says *Varies by language*. An
  item with no name in the language ends its breadcrumb with its default language's name, in brackets. No migration.
- **A language in use can be deleted with what it holds (839).** An administrator who deletes one is shown how many pages,
  Library items, media items and files, dictionary words, host names and schedules go with it, which pages are live in no
  other language and so are taken down, and which user groups are left with no language. *Delete* takes all of it for good,
  earlier versions, the recycle bin and open workspaces included, and leaves every other language as it was. It is refused
  while a workspace waiting for approval, approved or scheduled holds changes in it, naming them, and shown again where
  something was added meanwhile. What a type that no longer varies still keeps in the language now counts as using it.
  `crombolo languages remove` does the same with `--accept deleted`, here and with `--profile`; `--dry-run` and `-o json`
  say what would go. Without it, one in use now ends with the exit code for something to confirm (7) instead of refused (8).
  No migration. `docs/data-model.md`, "Deleting a language".

  *Upgrading:* delete a language only once every server is on this release. On a site whose files can't be written, take it
  out of `schema/languages.ts` too, or the next deploy adds it back, empty.

- **Media can be rolled back to an earlier file (846).** Replacing or clearing a media item's file used to delete the old
  one. It now stays with the version that had it. A media item has a *History* tab in place of the box on *Info*: each
  version's picture, who saved it and when, and one beside the current one. *Restore* brings back its file, crops, focal
  point, name and words, for one language or all, and *Delete this version* deletes it for good, with its file where nothing
  else has it, for someone who may delete the item. Undoing a workspace or an import puts the file back too. An earlier file
  is not served to visitors or members, only to someone signed in who may open the item. `crombolo media history`,
  `media history compare`, `media rollback` and `media history delete` do the same, here and with `--profile`, and
  `media storage` says how much earlier files take. No migration. `docs/data-model.md`, "A media item's history".

  *Upgrading:* media takes more disk space from now on, as replaced files stay until their version goes. Version clean-up is
  off unless `CROMBOLO_VERSION_CLEANUP` is `true`; when it is on it now removes media's old versions too, with their files, by
  the same days as pages'. A file replaced before this release is gone, and its version says so. While an older server runs
  beside this one it still deletes the files it replaces, and still serves earlier ones to visitors. A store with a public
  address, such as a bucket behind a CDN, goes on answering at an earlier file's address: where a file must not be reachable,
  delete its version. Code that relied on a replaced file being deleted has to delete the version.

- **An approver accepts what a workspace takes away (842).** A workspace that removes a property, a type or a language can be
  sent for approval, and an approver accepts each thing it takes away. It used to be refused until whoever sent it accepted
  them. The request lists each under *To accept*, "12 pages lose their subtitle, 2 edited, 2 deleted", and the number opens
  the list of those pages. *Approve* waits until each is accepted. Accepted once, it is not asked again at a later stage,
  unless more pages would lose something by then. Rejected, the workspace is sent back, and *Undo change* undoes every change
  to that type, or to the languages. Where every approval is skipped, whoever sends it is asked. A page counts when its live
  version loses something, even if its draft does not. `crombolo approvals approve --accept <item>` does the same,
  `approvals show`, `workspace status` and `workspace publish --dry-run` list the pages, and `crombolo workspace send` no
  longer needs `--accept-lossy`. No migration. `docs/workflows.md`, "What a workspace takes away".

  *Upgrading:* a request already waiting asks its approvers for anything its sender did not accept. A script that runs
  `crombolo approvals approve` on a workspace that takes something away is refused, *N still to accept*, until it names each with
  `--accept`. While an older server runs beside this one, it may refuse to publish what an approver accepted here: approve
  again once every server is on this release. A script that reads the words of what is to accept, "12 pages, 9 live", should
  read the numbers in `-o json`.

- **A rejection is a conversation (849).** *Reject* opens the Comments panel beside the request, to say why, or not. The
  person who sent the workspace answers there, so the approver reads the answer as they look at it again. Every rejected item
  can have a thread: a page, media, a Library item, a type, a file, or something the workspace takes away. Each item in the
  request, the review bar and the *Sent back* view shows how many comments it has and how many are new, "2 comments, 1 new";
  one rejected with none has *Comment*, to ask why. Accepting the item, or undoing the change, resolves the thread. Answers
  reach the Inbox, and e-mail for those who turned it on, with a link that opens the request at them. Publishing keeps the
  threads, read only: a page's in its History, and all of them with the published workspace. The approver's note on the whole
  workspace is as it was. `crombolo workspace comments` lists a workspace's comments and `crombolo workspace comment` answers a
  rejection, here and with `--profile`; `crombolo approvals mark --reject --note` starts one. `docs/comments.md`, "A
  rejection's thread".
- **Migration 174** (`AddRejectionThreads`) only adds: `item_kind`, `item_key` and `item_name` on `page_comment_thread`, and
  `comment_id` on `workspace_mark`. Each note already on a rejection becomes the first comment of its thread, by whoever made
  it, when they made it.

  *Upgrading:* a program that reads or sets `note` on a mark goes on working. Until every server is on this release, one on
  0.113 shows a page's rejection among its comments as an ordinary thread, lets it be resolved, and does not open or close
  one as an item is marked. The two new commands need the site on this release.
- **Types and forms, and Approvals, are no longer permissions (854).** *Code* now opens and changes types, forms and blueprints,
  and *Members* opens and changes member types. A request for approval is shown to the people it involves, whatever their
  group holds: who is asked to decide it, who decided it, who sent it and who works in its workspace, and to administrators.
  So someone a workflow names always finds it in their Inbox, and nobody else sees it. *Form entries* is a switch, with *See
  sensitive answers* below it and *Approve, reject and delete* below that. `crombolo types` and `crombolo forms` ask for
  *Code*, and for a member type *Members*; `users groups sections` no longer lists `types` or `approvals`. No migration.
  `docs/permissions.md`, "The Inbox" and "Names from before 0.105".

  *Upgrading:* no group is given anything. `crombolo upgrade check`, before, and `crombolo upgrade` name each group that loses
  something:
  - A group with *Types and forms* and not *Code* no longer opens types and forms, and one without *Members* no longer opens
    member types. Give it *Code* or *Members* only if you want its people to have all that those open: *Code* runs on the server.
  - A group with *Approvals* sees only the requests that involve its people.
  - A group that approves, rejects or deletes form entries without *See sensitive answers*, the built-in *Editors* among them,
    now only reads them. Someone also in a group with sensitive answers, such as *Sensitive data*, may still do both.

  A group file or an extension naming `types`, `structure`, `approvals` or `workflow` is still read, without it, and
  `crombolo upgrade check --fix` takes them out of the group files. An extension's screen for *Types and forms* is shown to those
  with *Code*, and one for *Approvals* to those who see the Inbox. A server still on 0.113 beside this one goes on as it was.
  It gives a group saved here only what it holds now.
- **An import can delete files the repository no longer has (837).** `crombolo site apply` and `crombolo site import` take
  `--delete-file <path>=<sha256>` with a workspace, here and with `--profile`, once for each file, and so does the import an
  AI agent asks for. Only files under `components/` can be named, and not a type's definition. Each is deleted in the workspace
  like any other: it is in its changes, can be undone, and publishing asks about it. One changed on the site since it was sent
  is kept and listed, as is a template that pages use; one another file imports refuses the import, naming that file. Without the
  list an import deletes nothing, as before. Publishing any workspace that deletes a type's template now says who uses it, "12
  pages lose their template, 9 live", on the publish screen, to an approver, and in `crombolo workspace status` and `workspace publish --dry-run`.
  A site too old for it is told apart before anything is sent. `site apply --profile` no longer ends with an internal error
  where the site could not stage the import; it says why. No migration. `docs/content-transfer.md`, "Files an import deletes".

  *Upgrading:* `crombolo site import` now refuses to run where `CROMBOLO_PROFILE` or `--profile` names a hosted site and there is
  no `--delete-file`; it used to ignore the variable and import into the site in the folder. Unset it, or use `site apply --profile`.

- **`--keep-edits` works on a workspace nobody has opened (843).** `crombolo changes stage --keep-edits` was refused while the
  workspace was locked, which it is until someone opens it to work in. There is nothing to keep then, so it is replaced, as without
  the option, and stays locked: *replaced*, in words and as `replaced` in `-o json`, and `--dry-run` says so too. One opened
  meanwhile is merged into or refused, never replaced. A locked one is still refused, saying why, where it was sent for approval before, has
  comments, is in a release or holds other changes, and where whoever stages does not own it. No migration. `docs/changes.md`,
  "Keeping edits as a source is staged again".

  *Upgrading:* a script that keeps the workspace's key should read it from each answer, as a replaced one has a new key. People
  it was shared with have to be given it again, as when it is staged without the option.

- **Undo says what it can't put back, and can keep a new page as a draft (840).** Before a published workspace is undone, the
  dialog lists what won't go back, by name: a schedule it replaced and, where the undo is made in a workspace, a draft that
  was on top of a live page. Someone who may publish and unpublish but not delete can undo one that made pages: those are
  unpublished and stay as drafts, and lose any schedule it gave them. Someone who may delete still has them put in the recycle
  bin. The published workspace's page lists them under *Kept as drafts*. `crombolo revert` says and does the same, here and
  with `--profile`, with `notBack` and `drafts` in `-o json`. No migration. `docs/changes.md`, "What a revert leaves".

- **A tab goes back to Main when its workspace has gone (841).** Where someone else published or deleted the workspace a tab
  was in, or stopped sharing it, the tab's pages opened empty. It now goes to Main, opens the same page there and says what
  happened, naming the workspace; a page Main does not have opens Content. The message stays until it is closed. Unsaved
  changes stay on screen, with *Go to Main* for when the person is ready, and nothing begun in the workspace is ever saved to
  Main. The preview does the same. No migration, and nothing new for `crombolo`, which already says a workspace was published.
  `docs/workspaces.md`, "A tab whose workspace has gone".

- **A page's history says no draft in a workspace (851).** A workspace holds no drafts, but the *History* tab of a page or a
  Library item still spoke of one there. In a workspace the newest version is now *Current*, and the buttons say *Restore*,
  *Restore German*, *Restore all languages* and *Restore selected properties*. In Main, which has drafts, the words are as
  they were, and what restoring does is unchanged. `crombolo content history` and `content rollback` with `--workspace` say
  the same. No migration.
- **The header can be read in High contrast (847).** Its logo was dark brown on navy, and the current section outlined in
  terracotta. The logo has cream lettering there now and the outline is white, on both sides, as soon as the theme is chosen.
  The other themes are as they were. No migration.

- **Click to edit on a site's own front end (827).** *Preview in app* now opens the app inside the preview window, with *Page tools*
  beside it: click a heading, a picture or a block in a Next.js or single-page app and its field opens there, in each language and
  in a workspace. *Data* and *Head* work too, and saving draws the app's page again. *Preview in app in a new tab*, in the button's menu,
  opens it on its own as before, and so does an app that cannot be shown in another site's page. The app adds one script:
  `<PageTools>` from `@crombolo/next-integration/components`, or `placePageTools()` from `@crombolo/delivery-client`. It does nothing
  on the live site. An app previewing in a workspace now reads that workspace's drafts; it was sent Main's. On a site whose languages
  have host names, the app is sent the page's path without the host. No migration. `docs/delivery-api.md`, "Click to edit in an app".

  *Upgrading:* until an app has the script, *Preview in app* opens it as before, after about two seconds. To have it in the preview window:
  - Take the new `@crombolo/next-integration` or `@crombolo/delivery-client`, add the script, and deploy the app.
  - Where the app sends `Content-Security-Policy: frame-ancestors`, name the back office's address in it, and its address in `script-src`.
    Send no `X-Frame-Options` in a preview.
  - An app that turns Draft Mode on itself, without `previewHandler`, sets its cookies `SameSite=None; Secure; Partitioned`. Someone
    previewing as the app is upgraded should leave the preview, or close the browser, once: the old cookie shows drafts in their other tabs.
    Where the back office and the app share a domain, such as `cms.example.com` and `www.example.com`, it goes on doing so.
  - Safari needs 26.2 and Firefox 141. In an older one the app opens in the window itself.

- **A user group says what is for trusted people only (853).** On a group's *Access* tab, *Settings*, *Code*, *Form entries*,
  *Members*, *Custom tables*, *Releases* and *Users* are marked *Trusted people only*, on or off, each with a line saying what
  someone with it can do. *Insights* now says it is the site's analytics, not only its searches. `crombolo users groups sections` and
  `users groups permissions` say the same, with `trustedOnly` in `-o json`, and `remote trust add` and `remote trust groups` say
  when a CI job's group holds one of the seven. Who may do what is unchanged. No migration. `docs/permissions.md`, "For trusted
  people only" and "What Settings reaches".

- **Releases says who makes and schedules a release (856).** The permission only showed the tab. Anyone with *Site* could
  make, rename or delete a release, and whoever could publish every workspace in one could publish or schedule it, from the
  command line without the tab. Each of these now needs *Releases*, in the back office, from `crombolo release` and on a live
  site looked at from another copy. It gives no right to publish: publishing and scheduling a release still need the right to
  publish every workspace in it. Without it, a workspace is still added to a release and taken out by whoever may publish it.
  An administrator may do all of it. A release already scheduled goes live at its time, whoever scheduled it. On a new site
  *Writers* and *Translators* start without *Releases*. No migration, and the upgrade changes no group.
  `docs/permissions.md`, "A release".

  *Upgrading:* a group *Releases* was taken from can no longer make, publish or schedule one: give it back where its people do.
  A CI job that makes or publishes one needs a group with *Releases*: `crombolo remote trust groups`. A server still on 0.113
  beside this one goes by the old rule.

### Security

- **A sensitive field of a member type is the Sensitive data group's to change (854).** Someone who could change member types
  could unmark a sensitive field and so read what members had put in it. Only the *Sensitive data* group now changes, unmarks
  or removes one, deletes a type that has one, or removes a composition that brings one: in the back office, through the
  Management API, in the type's file, from the command line, on another copy and from CI. Anyone else still changes the rest.
- **Reviewing form entries needs seeing their sensitive answers (854).** Someone who could not see them could still approve,
  reject, delete or add entries holding them. Each is now refused, in the back office, from the command line, and on a live
  site looked at from another copy.
- **Looking after users no longer lets someone sign in as them (857).** Someone with *Users* who was not an administrator could
  set or reset the password of anyone but an administrator or a service account, change their e-mail address or user name, reset
  their two-factor or send their invitation again, and so sign in as a person with more access than they have: with *Code*, for
  one, which runs on the server. Each now needs everything that person has, or an administrator. It is refused in the back
  office, which no longer offers it, in the Management API (`403`, `HasMoreAccess`), by `crombolo users reset-password`,
  `reset-2fa` and `update`, and on a live site changed from another copy. A refused attempt is in the audit log, naming who
  tried and whose account. A client in `users.managedBy` goes on as before. No migration. `docs/permissions.md`, "Changing how
  someone signs in".

  *Upgrading:* a help desk group, with *Users* and little else, can no longer reset the password or two-factor of anyone with
  more than it has, change their e-mail address, or send their invitation again. It still sees them, changes their name and
  language, and disables, enables, unlocks and removes them. People reset their own password with *Forgot password*; where the
  site sends no e-mail, and for a lost authenticator, an administrator does it. To see whether *Users* was used this way, look
  in the audit log for *Reset password* and *Changed password* by people who are not administrators.
- **People's details in the site's own tables are hidden from whoever may not see them (855).** In a site's own back office,
  anyone given *Data* saw every column of the tables the site's own code and its extensions keep, such as the names and
  e-mail addresses in orders, whether or not their group had *See hidden columns*, and nothing recorded it. On a live site
  those are its visitors'. Someone with *Site* saw them too, in a change or a workspace holding rows of a table made on that
  copy. The columns the site's `anonymise` rules name now say *Hidden* there, are not in what the server sends, and can't be
  sorted or filtered by. Administrators, the *Sensitive data* group and a group with the toggle see them, and each time is in
  the audit log, *Personal details shown*. A table with no rule is as it was: every column here, its count from another copy.

  The permission and its section are now **Custom tables**, and the toggle is **See personal details**: `tables` and
  `tables:personal` on the command line, `section/tables` in the back office. The names from before are read until 1.0.
  `docs/permissions.md`, "Names from before 0.105". Migration 173 gives each group and CI rule holding an old name the new one
  beside it, and nobody anything else.

  *Upgrading:* someone who relied on seeing these details in their own site's back office needs *See personal details* on
  their group: `crombolo users groups update <group> --permission tables:personal`, or its *Access*. Check that each table with
  personal details has a rule under `database.anonymise`: one with none shows them to anyone with *Custom tables*. What was seen
  before was not recorded. A server still on 0.113 beside this one goes on showing every column. `crombolo upgrade check --fix`
  rewrites the names in the site's group files.

## v0.113.1 — 2026-12-26

Tried beside 0.113.0 and 0.112.0.

- **A language in use is not deleted (838).** Deleting one in the back office that only media used took every item's name and
  file in it for good, without saying so, and one that a page or a user group used failed with a server error. Now it is
  refused, saying how many pages, Library items, media items, dictionary words, host names and schedules use it, and which
  user groups; earlier versions and the recycle bin count. `crombolo languages remove` refuses for the same things, before
  it writes the site's file. No migration.

  *Upgrading:* until every server is on this release, delete no language that media is in: its files can't be brought back.
- **The Harbourstone demo's shop shows its bottles (848).** On a site made from any of its three templates and not joined to a
  Shopify store, every product was a coloured square. Each now has a picture, and so has its line in a cart. What is sent to a
  Shopify store is unchanged. `crombolo commerce stock` on the sample shop, as on Shopify, leaves a product's picture alone
  when the catalogue names none. No migration.

  *Upgrading:* a site made before keeps its squares. Copy `shop.ts` from a new one over its own, and for the single-page
  template `web/components/shop.tsx` too.

## v0.113.0 — 2026-12-26

Tried beside 0.112.0.

- **A site staged again can keep edits made in its workspace (834).** `crombolo changes stage --keep-edits`, and
  `keep-edits=true` on `changes/from-site`, merge a source's next staging into the workspace it was staged into, instead of
  replacing it. What was edited there and the source left alone is kept; what the source no longer changes goes back to
  Main's. Where both changed the same thing, or the workspace is locked, waiting for approval, approved or scheduled, nothing
  is staged and each conflict is listed. `--dry-run` says which it would be. Without the option the workspace is replaced, as
  before. The command refuses, before sending anything, a site that needs upgrading for it. A workspace staged before this
  release can be staged into the same way. No migration. `docs/changes.md`, "Keeping edits as a source is staged again".
- **Deleting a page restricted to members (816).** A page with Public Access can be deleted, and its restriction goes with it; it
  failed with a server error. A page that another uses as its sign-in or no-access page is neither deleted nor moved to the
  recycle bin until that page is given another, and the refusal names the pages that use it: in the back office, the API and the
  command line, in a workspace, and as one is published. The recycle bin is not emptied while it holds one that a page outside it
  uses, and a restricted page is not restored before its sign-in and no-access pages. Undoing an import, replacing the site's
  content and removing an extension follow the same rule. `crombolo recycle-bin empty` deletes all the pages it chose or, refused,
  nothing at all. No migration.

  *Upgrading:* a sign-in page that is in the recycle bin already, with a page outside the bin using it, stops the bin being
  emptied: restore it, or give the page another.

- **A draft in Main no longer stops a scheduled workspace unsaid (817).** Saving a page in Main that a scheduled
  workspace publishes asks first, in the words publishing over one does: *Save anyway* or *Cancel*. Saved anyway, the
  workspace can't be published until someone settles it, and whoever scheduled it is told. You are asked once for a page,
  and again after a new time or a publish. A draft in a language the workspace does not publish no longer stops it.
  Agreeing, as you schedule, to publish a page's draft in Main covers that draft as it is: edited after, it stops the
  workspace. `crombolo content update` says the same, with `--accept scheduled` to go ahead. No migration.
  `docs/workspaces.md`, "In the way".
- **Breaking: a program saving a draft in Main can now be refused with a `409` (817).** While a workspace is scheduled,
  saving a draft of a page it publishes, in a language it publishes, is refused with `409` `ScheduledChange` in the
  Management API, the remote protocol and the command line, as a change in its way is since 789. Send
  `Crombolo-Accept: scheduled`, or give `--accept scheduled`, to go ahead. Saving and publishing in one request is not
  refused for it. An agreement to publish a draft made as a workspace was scheduled before this release stands until that
  draft is next edited.
- **A restart leaves no finished process behind (818).** Each restart with a workspace open left one finished process on the
  container's list, which grew for as long as the container ran. A server now waits for its workspaces' and extensions'
  processes to end before it leaves, and kills any that has not within two seconds. `docs/operations.md`, "Restarting".

- **What is shown of the live site stays current (829).** Where a site names its live site, the label between the two
  sites, why the live site isn't answering and the live side's Inbox count are read again as the tab is shown, as
  anyone publishes or unpublishes a page (Publish to Main and a schedule firing among them), as the Inbox changes, on
  moving to another section, and every five minutes; never while the tab is hidden, and at most once in 30 seconds. Each is the read the
  back office loads with, which sends the live site nothing, so a live site that sleeps is not woken. An extension's
  `liveSite` handlers are asked each time (`docs/extensions.md`, "The live site"). No migration.
- **Whoever may publish a change may undo it (833).** Undoing a change was an administrator's alone. Now anyone who holds the
  rights to publish everything in it may, and a published workspace's page has *Undo*, which says first what goes back, what goes
  to the recycle bin and what was changed again since. Where a workflow covers any of it, or Main takes changes only from a
  workspace, the undo is put in a workspace to send or publish; an administrator chooses. `crombolo revert` follows the same rule,
  shows what it would do without `--yes`, and has `--in-workspace`; `--to-workspace <name>` now gives the workspace that name.
  Undoing a change also puts back where pages were, their order, and pages since deleted for good, which it left as they were
  without saying so; it is refused where one was moved, deleted, restored or sorted since. No migration.
  `docs/changes.md`, "Reverting".

  *Upgrading:* **editors gain this as you upgrade,** with no setting to turn it off: an editor who may publish a page, a
  stylesheet or a content type may undo a change to it. Check who holds Publish, Delete and the Code permissions if that
  matters on your site. An import's own undo (`runs/{id}/revert`) no longer undoes a change made on the site, except for an
  administrator.

- **A host can say that this site needs attention (830).** Where a site names its live site, a `liveSite.attention`
  handler, in the site's own `backoffice.liveSite` or an extension's, answers a short message and a link. The switcher
  shows it as a badge straight after this site's name, on either side, and the badge opens the link; it is read when
  the label between the sites is, and appears, changes or goes without a reload. The site's own code is asked first,
  then extensions in install order, and the first answer is shown. An extension built with an earlier toolkit carries
  on as before. `docs/extensions.md`, "The live site". No migration.

- **A publish says how many pages each removal affects, and how many are live (832).** Removing a type, a field, a data type
  or a language, changing a field's editor, and making a field shared by every language each say "12 pages, 9 live. 140 media
  items.", or "No pages.". A page counts once, and a value inside a block counts for its page. The publish screen lists these
  changes under *To accept*, to tick with the rest; before, they were named only once the publish was refused.
  `crombolo workspace status` lists what there is to accept, and `crombolo workspace publish --dry-run` says those accepted
  too; both have them in `toAccept` with `-o json`. No migration. `docs/schema-as-code.md`, "What a change costs".

  *Upgrading, for a program that reads the plan* (`GET …/workspaces/{key}/publish`): `files.items[].pages` is there for
  every such change, and its value can differ. It counted every item with a saved value: it is now pages alone, those
  holding the value inside a block among them, with `livePages`, `media`, `members`, `libraryItems` and `liveLibraryItems`
  beside it. For a field no longer varying by language or environment it is the pages that lose something, not all that hold
  the field. The refusal's words "N page(s) hold a value for it" are gone. `findings` in `workspace status -o json` counts
  the changes to types and files as well.

- **The server takes less memory to load (821).** The assistant's tools, Tailwind and the checks of a signature made in CI are
  loaded when they are first needed, and stay loaded. In a 512 MB container a quiet site holds about 12 MB less, and one
  whose back office is in use about 20 MB less. One that cannot be loaded fails the request that needed it, not the server, and a
  signature that could not be checked is refused, as before. No migration. `docs/operations.md`, "The memory a site needs".

  *Upgrading:* restart the server as part of an upgrade of its packages, as ever. One left running on replaced packages now
  answers `503`, saying it needs a restart, to an agent or the template editor's class list where it had not loaded that part,
  and refuses a package signed in CI with the same words.

- **Click a part of the preview to edit it (582).** The preview's panel is now *Page tools*, and is for everybody who works on
  pages. *Edit* is the page's own editor beside the page: a click on a text or a picture opens the field it came from, in the page or
  in a block however deep, and saving draws the page again. Text from the site's settings, another page or the Library is named, with
  a button that opens it there. *Data* and *Head* show an editor each field's value and where it came from, and what search
  engines and sharing sites are told, with links to the fields. The tools for developers still need Code, and an editor is sent
  none of what they show. Templates need no changes. A field is found by its exact words or picture: `crombolo components
  check` notes each one a template alters as it writes it. No migration. `docs/rendering.md`, "Page tools".
- **The preview fits a narrow window (582).** Where its bar has no room for every button, it keeps *Page tools*, and "…" opens the
  others. The page is as wide as the window: under 920 pixels it was cut off.
- **The preview's visitor button is announced by what it says (582),** such as *Visitor: Signed out*, where a screen reader or voice
  control was given only *Visitor*.
- **A preview shows Library items, and values taken from the pages above (582).** A page's preview left out a Library item it
  picked, and a value its template takes from a parent page (`fallback: 'ancestors'`). The published page always had them.

  *Upgrading:* Page tools is what the developer tools were called. `CROMBOLO_DEVELOPER_TOOLS` and `developerTools` keep their
  names, and decide on the tools that need Code alone: *Edit*, *Data* and *Head* are there on every site.

- **A first start and a whole-site import take less memory (819).** On 512 MB, a site of 1,000 pages holds about 95 MB less
  as it first starts, 95 MB less at each start after, and 50 MB less in an import. Media files are hashed a piece at a time
  rather than all held at once, so an import with a large media library needs little more memory than one without. An
  import's files are read once rather than up to three times, and each media file is held to what was checked as it is
  placed: one changed in between is refused. Files exported before still import, and their signatures still hold. No
  migration. `docs/operations.md`, "The memory a site needs".
- **Media in each language (581).** A media type can say its items vary by language, with `variesByCulture: true` in its file, and
  each property that varies says so too. An item then has its own name, file, alternative text and crops in each language, and
  is picked once: a page shows the one in its language, in pickers, rich text, links, blocks and `site()`. Where a
  language is missing, the default language's is shown whole, or, with `leaveOutWhereMissing: true`, the item is left out there.
  `crombolo types update --leave-out-where-missing` sets the same. The Delivery API's media answers in
  `Accept-Language`, with `cultures` naming the languages an item is in, and `404` where it is left out. A user limited to some
  languages changes only those. Image, File, Folder and every type you have stay as they are.
  `docs/data-model.md`, "Media by language".
- **One language for Content, Media and Library, chosen under Site (581).** The picker has moved from the page tree to the end of
  the menu under Site, and the trees, lists and open item follow it in all three. The menu's order is Content, Media, Library,
  Components, Translation. The name of an open media item has its language beside it, with a list of the others, and choosing one there moves the picker. A
  field every language shares is tagged *All languages*, where it said *Shared*. A site with one language has no picker.
- **Media in each language moves between sites (581).** Site exports, transfer packages, `pull`, `push`, `media fetch`, changes and
  staging carry every language's file, names and values, and content files hold them as `hero.de-DE.jpg` beside `hero.jpg`.
  Exports and packages made before still import, their signatures too, their media in the default language where a type now varies. One
  holding media in languages is refused by a site before 0.113.0, and by one whose type does not vary or that lacks a language, rather
  than losing a file. Without such media, files are written as they were, for older sites too.
- **`crombolo media` commands take a language (581).** `list`, `find`, `show`, `update`, `import` and `export` have `--culture`, and
  the first three say which languages an item is in. `update` also has `--set property=value`, and `--remove` to take a language away.
  All but `import` and `export` do so with `--profile` too, which refuses a site before 0.113.0.
- **Content files keep a media type its file's extension does not imply (581).** `crombolo content export` left it out, so the item
  came back as another type.
- **Media among a new site's content files is committed to git (581).** The `.gitignore` a new site starts with ignored
  `content/media/` as well as the uploads in `media/`, so a site deployed from its repository went without it.
  *Upgrading:* where a site keeps media in `content/media/`, change `media/` to `/media/` in its `.gitignore`, then add the
  folder: `git add content/media`.
- **A language added to a page keeps its name when the change is staged on another site (581).** It arrived with none.
- **Replacing a file in a workspace no longer deletes the live site's (581).** The file Main still showed was removed from the
  store as the workspace was saved. It now stays until the workspace is published and nothing needs it.
- **`crombolo languages remove` is refused while media is in the language (581),** as it is for pages.
- **Migration 172** (`AddMediaLanguages`) only adds: `leave_out_where_missing` on `content_type`, and `media_file`, each language's
  file of an item. An older server beside this one carries on.

  *Upgrading:* there is nothing to do for media that does not vary. A media type whose file already said `variesByCulture` was
  neither refused nor honoured before: its items now show each language's name and file, and one named in no language
  becomes the default language's. A media type or property that says `variesBySegment`, and a member type that says it varies at
  all, are now refused:
  `crombolo schema check` says where, and no change to the site's types is applied until the line is taken out.

## v0.112.0 — 2026-12-25

Tried beside 0.111.1.

- **A new logo (823).** The mark is now three layers, cream, gold and cream, that read as a *C*. It is in the back office, the
  browser tab, the getting-started page, the built-in holding page and a new site from the starter. A site's own images do not
  change.
- **Signing in looks like Crombolo (808).** The sign-in page is a dark sky with circles rising from the bottom of the
  window, and the dialog shown when a session ends is a dark card over the page you were on, which stays in view behind
  it. Both are the same in the light, dark and system themes; High contrast has plain colours and no circles. In a short
  window, or zoomed in, the fields go on one line.
- **The approval pages match it (810).** The pages where you allow a command-line sign-in or an agent, or approve a push,
  have the same dark sky and circles, with what is asked on a dark card. What they say and do has not changed.
- **Signing in again without a pop-up (809).** When a session ends, the dialog asks for the password, and a two-factor code
  where there is one, and the page carries on as it was, unsaved changes included. Someone who signed in with an
  identity provider gets that provider's button, which opens a pop-up. *Not you?* goes to the sign-in page, and asks first when
  something on the page is unsaved. Refusals, lockout and the audit log are the sign-in page's.
- **A workspace someone looks at takes less memory (822).** The process that draws a workspace's changed templates no longer
  loads sign-in, the database's migrations, the back office's API or the rest of the server, none of which it used. As many
  workspaces are shown at once as before.
- **What drew a page (799).** `crombolo content inspect <page>` lists the components that drew a page's draft, nested as they
  sit on it, each with its file, what it was given and how long it took, here, in a workspace (`--workspace`) and on a hosted
  site (`--profile`). It needs the Code permission. Values named as passwords, tokens, secrets or credentials are withheld. On in
  development; a production site turns it on with `CROMBOLO_DEVELOPER_TOOLS=true`. `docs/rendering.md`, "What drew a page".
- **Developer tools in preview (800).** A switch in the preview's toolbar opens a panel, at the side, at the bottom or in its own
  window, with the components that drew the page: point at one to outline it, or pick one from the page, to see its file,
  props, what it drew and its time. For whoever has the Code permission, in development and where a production site turns the
  tools on as above. A preview link, a workspace's site and the live site never carry it. `docs/rendering.md`, "Developer
  tools in preview".
- **The data a page was given (801).** *Data* in the developer tools lists each of the page's properties with its value and where
  it came from: its language, a fallback or a default. Below are the language, the visitor, the settings read and each dictionary
  item, marking those with no words in the page's language. A block selected in the tree shows its own values. `crombolo content
  inspect <page> --data` prints the same. `docs/rendering.md`, "What drew a page".
- **What a preview's posts did (802).** *Activity*, in the developer tools, lists each form and action you posted from the preview:
  what it was sent, what it answered and which fields it refused, what was not performed, and the temporary records and jobs it
  made. `crombolo content inspect <page> --activity` prints the same. Only your own, only while the tools are on, and gone with
  the preview's temporary records. A password is never kept, and a sensitive answer reads *Withheld* to someone who may not
  see one. No migration. `docs/actions.md`, "What a preview's posts did".
- **What a page and its actions logged (803).** *Logs*, a tab of the developer tools, lists what a page's code and the posts from
  its preview wrote with `console`, with Crombolo's warnings and errors of them, each by the component or the post that wrote
  it; *Show everything* adds Crombolo's information lines. `crombolo content inspect <page> --logs` prints the same, with
  `--everything` for those. The log and the server's output are as they were. In a site folder, what the page's
  code prints goes to stderr, so that `-o json` is only the answer. No migration. `docs/logging.md`, "What a preview logged".
- **What a page's head says (807).** *Head*, a tab of the developer tools, lists a page's title, description, canonical address,
  the addresses of its other languages, sharing tags and structured data, each with the component that wrote it, and first what is
  missing: any of the first three, a language with no link to it, and structured data that does not parse, with the line it stops
  at. `crombolo content inspect <page> --head` prints the same. `docs/rendering.md`, "What a page's head says".
- **What a page cost to draw (804).** *Timing*, a tab of the developer tools, lists each component with its time, slowest first, the
  lookups it made and how long each took, and the page's total: reads through `site()`, named queries and searches. `crombolo
  content inspect <page> --timing` prints the same. `docs/rendering.md`, "What a page cost to draw".
- **How an address was answered (805).** The developer tools' Route tab, and `crombolo content inspect <page> --route`, say which
  domain, language and template a page's address was matched to, the middleware that ran in order, and a redirect with the
  component that made it; and what a visitor is sent: whether the copy is shared, for how long, and which files make it each
  member's own. `docs/rendering.md`, "How an address was answered".
- **A page's problems in one list (806).** *Problems*, a tab of the developer tools, lists what is wrong with a page's code:
  type errors in the files it used, blocks with no component and gaps, and dictionary items with no words, each with its
  component, outlined when selected. `crombolo content inspect <page> --problems` prints the same and exits 20 for any, for a check
  in CI. Types are checked in development alone, and both say when they were not. `docs/rendering.md`, "A page's problems".
- **The type check runs again when a type changes (806).** In development it ran as components changed, and not when a
  definition was applied.
- **An extension's changed settings reach every server (825).** Saving them, in Settings, with `crombolo extension settings` or
  from a host, or publishing a workspace that changed them, starts the extension again with them on every server of the site,
  with no restart. It answers throughout, and requests in hand are finished first. One that cannot start with its new settings is
  off and says why, and the settings are kept. An extension that the site's config imports still waits for a restart. No migration.
  `docs/bundles.md`, "Extensions run once granted".
- **The Marketplace installs through your host (824).** On several servers, or on servers whose disks do not last, a site's
  config can name the host's own code, `installsThrough`, and the Marketplace and Installed then work as they do on one server. The
  host puts the files in place; Crombolo checks that what arrived is what was agreed to, and grants it. The screens show
  what the host is doing, since when it has not answered, and why something was refused. A removal deletes the files first, and
  loses nothing if that fails. `crombolo extension install`, `upgrade` and `uninstall` with `--profile` wait for the host, and `extension
  jobs` and `extension give-up` are new. Both screens fit a phone. `docs/bundles.md`, "The Marketplace through the host".
- **A refused removal takes nothing away (824).** On a site that adds and removes extensions elsewhere, asking the server to
  uninstall one took back its permissions and settings, and put its content back if asked to, before refusing. The back office
  shows no *Uninstall* there, so only a request made another way did it.
- **Migration 169** (`AddDeveloperReports`) only adds: `developer_report`, which holds a report for five minutes.
- **Migration 170** (`AddSessionSignedInWith`) only adds: `signed_in_with` on `user_login_session`, how a session was signed in. For a
  session from before the upgrade it is empty, and its dialog opens the sign-in page as it did.
- **Migration 171** (`AddExtensionJobs`) only adds: `extension_job`, what a site's host is asked to install, upgrade or remove.

### Upgrade notes

- **Three migrations, 169, 170 and 171,** run as the server starts. All only add, so an older server beside this one carries on.
- **The developer tools are off on a production site** unless `CROMBOLO_DEVELOPER_TOOLS=true` is set, and then only people with the
  Code permission have them.
- **A session from before the upgrade** still opens the sign-in page in a pop-up when it ends. One signed in afterwards has the
  dialog's own fields.

## v0.111.1 — 2026-12-25

Tried beside 0.111.0 and 0.110.0.

- **`crombolo restart` no longer runs a small site out of memory (814).** On 512 MB, with a workspace open, the command
  could take the site down with it: it loaded the whole server only to signal the one running. It now takes about 45 MB in place
  of 170 MB.
- **An action can be saved again after the connection drops (815).** *Save* stayed off until the screen was left, and what
  was typed was lost.
- **A refused change gives its reason in more places (811).** On a site whose content is locked, or for an item a
  workflow covers, some back office screens said only that it could not be done; they now say why.
- **Google Analytics (625).** A site that uses Google Analytics connects it as Plausible is connected: name
  `googleAnalytics({ key: process.env.GOOGLE_ANALYTICS_KEY })` from the new `@crombolo/google-analytics` in
  `analytics.tools`, and give its Measurement ID and Property ID in Settings, Analytics. Nothing is fetched from or sent
  to Google, and none of its cookies is set, until the site's banner allows it. With a service account's key, as Google's
  JSON or as base64, each page's Analytics tab and Top pages show Google's figures, and `crombolo analytics` works for it with
  `--tool google-analytics`. The tab says so where Google leaves out small numbers. `docs/analytics.md`, "Setting up Google
  Analytics", has the steps, a setting of the data stream that a Next.js or single-page site must turn off, and the
  addresses for a content security policy. `@crombolo/google-analytics` is published for the first time with this release.
- **A tool of a site's own says what figures need (625).** What its `missing()` answers now stands where its figures would, in
  place of *Figures need an API key*, and a page's figures can carry a `note`.

### Upgrade notes

- No migration, and nothing to do for a site that does not use Google Analytics.
- On 512 MB, upgrade the site's own packages for the `crombolo restart` fix: the command runs the site's copy.

## v0.111.0 — 2026-12-24

Tried beside 0.110.0.

- **A workspace is scheduled, and published at its time (788).** *Publish* asks *Go live*: *Now*, or *At a scheduled
  time*. All of the workspace goes live together then, its pages, media, types and code, as whoever set the time and on
  the rights they have at that moment. Until then it is read only. It is checked while it waits: when something comes in its way it says
  so within five minutes and tells whoever scheduled it, in the Inbox and by e-mail. If it still can't be published at its
  time nothing of it is live, and it waits to be published by hand or given a new time. A site that was down publishes it
  up to an hour late. *Change time* and *Unschedule* are for whoever may publish it; an administrator may always unschedule.
  New: `crombolo workspace publish --at`, `workspace unschedule`, `workspace list --scheduled`, `goLive` in `workspace
  status`, `publishWorkspace(key, { at })`, the Inbox items *Can’t be published* and *Not published*, the events
  `Crombolo.WorkspaceScheduled`, `WorkspaceUnscheduled`, `WorkspaceCannotPublish` and `WorkspaceNotPublished`, and
  `workspace-schedules` on the remote protocol. `docs/workspaces.md`, "Scheduled".
- **A time on a request for approval is the whole workspace's (788).** Approved before it, the workspace waits and goes live
  whole at that time; before, everything but its pages went live at the approval. `crombolo workspace send --at` to a site on an earlier release is
  refused.
- **A page in a workspace is no longer scheduled on its own (788),** in the back office, the API, the command line or a
  site's own code: schedule the workspace. Times already set in an open workspace are kept, and set in Main when it is published.
- **A server stopped while it publishes a workspace leaves all of it live or none of it (788),** its files included. What it
  was writing is noted in `.crombolo/publishing` in the site's folder, and finished or put back by the next server to start there.
- **Migration 166** (`AddWorkspaceGoLive`) only adds: the time and its state on `workspace`, `approved_holds` and `stands_in` on
  `workspace_request`, and `go_live_at` on `approval_notice`. Each request waiting with a time is marked so that a server on the
  release before cannot publish it at once.
- **To do when upgrading (788):** keep at least one `all` or `api` node running at the times you schedule, as they publish
  workspaces and `web` and `worker` nodes do not; `CROMBOLO_JOBS=off` does not stop it. The site's folder must be writable
  there, as for any publish. Do not schedule a workspace until every server is upgraded: a server on the release before does not show
  the time, and an administrator who publishes without approval there still publishes at once. A request already waiting with a time will go live whole
  at that time, not at its approval.
- **Breaking: a program that writes to Main can now be refused (789).** While a workspace is scheduled, a change in Main to
  something it changes is refused with `409`, saying what and when: in the Management API, the remote protocol, an import, a push,
  site code acting for someone and the command line. It is the same for an administrator and a service account. To go ahead, send `Crombolo-Accept: scheduled`, or give
  the command `--accept scheduled`; whoever scheduled the workspace is told. With nothing scheduled nothing changes.
- **Scheduled workspaces are checked against each other, and a change in their way is warned of (789).** Two may change the
  same page in different fields and both go live. Where they change the same field, the one scheduled later
  chooses which value goes live as it is scheduled, and is asked again if the other's value changes. In the back office, publishing or
  saving something in Main that a scheduled workspace changes asks first: *Publish anyway* or *Save anyway*. So does publishing
  another workspace, a last approval, undoing a change and rolling back. Someone who may not open the scheduled workspace is told who scheduled it and when, not its name.
  New: *Settle* on a workspace that can't be published, `--accept scheduled` on the commands that write to
  Main, `crombolo workspace publish --settle`, and `inTheWay` and `scheduledConflicts` in its JSON. `docs/workspaces.md`, "In the way".
- **Migration 167** (`AddScheduledClashes`) only adds: `go_live_main`, `go_live_answers` and `go_live_about` on `workspace`.
- **To do when upgrading (789):** have scripts, CI jobs and API clients that write to Main expect the `409`, and decide which should
  go ahead. Until every server is upgraded, one on the release before neither warns nor settles.
- **Workspaces go live together in a release (790).** *Releases*, a new tab at the end of the row, puts workspaces together
  by name. Each keeps its own people and approvals; the release says what it waits for, and once every one is ready it is published now
  or at a time, all of it or none, as one change. A workspace is in one release at most, and is not published alone while it is
  in one. Two that change the same thing differently are settled by picking a value, which is written into the other
  workspace; that one needs approval again if it was approved. Whoever may publish a workspace adds it and takes it out;
  publishing the release needs the right to publish all of it. Someone who may not open a workspace in it sees whose it is, not its name.
  New: `crombolo release`, *Add to release* on a workspace, `releases` on the remote protocol, `release` and `mayRelease` on a
  workspace, and the events `Crombolo.ReleaseMade`, `ReleaseChanged`, `ReleaseScheduled`, `ReleaseUnscheduled`,
  `ReleaseCannotPublish`, `ReleasePublished` and `ReleaseNotPublished`. `docs/workspaces.md`, "Releases".
- **Migration 168** (`AddWorkspaceReleases`) only adds: `workspace_release`, `release_id` and `release_added_at` on `workspace`, and
  the *Releases* section for each user group that has *Site*.
- **To do when upgrading (790):** take *Releases* from any user group that should not see the tab. Make no release until
  every server is upgraded: one on the release before does not show them.
- **What is scheduled is listed (791).** *Releases* opens on *Coming up*: what was not published or can't be, then each
  release and each workspace scheduled on its own, by day in your own time zone, then the releases not scheduled. Publish, schedule, change a
  time or unschedule from there. The tab counts what needs attention, of those you may act on, and changes as things do.
  *Published* lists releases and workspaces published by schedule, newest first. A workspace you may not open is listed by whose it is.
  `crombolo release list` now has the workspaces scheduled on their own too (`scheduled` and `publishedWorkspaces` in its JSON), and
  `crombolo workspace list --scheduled` those you may not open (`others`). `docs/workspaces.md`, "What is listed".
- **A toast says where a change was saved (792).** Where a change made in Main goes into a workspace, *Saved in
  <workspace>* shows in place of *Document saved*: *Save as new workspace*, *Save into workspace*, a change a workflow
  covers, and a publish kept because it could not go live. After a site's own button leaves its change in a workspace,
  the tab stays in Main and the toast has *Open*. A site's own code that listens for `crombolo:published` now also hears a
  refusal whose work a workspace keeps (`keptIn`).
- **A workspace is published, not merged, in every name and word (794).** The back office, the command line, the
  e-mails and the audit log say *Publish* for making a workspace live, and so does every name a program meets: the
  routes, the events, the fields and states answered, the permission, the command, the flag and the settings. The old
  names are not kept, so read "Names that changed" below. A change still passes between a site on 0.110.0 and one on this
  release, both ways, by push, by staging and between linked workspaces. New: `workspace-publish` among a site's
  capabilities, in place of `workspace-merge`, which says that it answers the new names. The two halves of a file are
  still merged, and so is `crombolo translation merge`.
- **Migration 165** (`AddPublishedNames`) only adds: beside each stored grant of `Crombolo.Workspace.Merge`, in a group
  or a CI rule, `Crombolo.Workspace.Publish`, and beside each old event on a webhook its new name. Nobody gains or loses
  a right. The old ones are read as the new, and stay for the release before while it still runs.
- **A workspace is published whole (793).** Every page in a workspace goes live when it is published: one made there,
  and a live one changed there. A page taken down in Main stays down, with its changes, until it is brought back; one
  taken down in the workspace comes down. Each language follows the same rule by itself, and Library items are as
  pages. No page is left live with a newer draft behind it. In a workspace a page has *Save*, *Save and preview* and a
  menu with *Unpublish* or *Bring back*; *Save and publish*, *Publish with descendants* and
  *Schedule publish* are Main's alone. Publishing says first what goes live, comes down and stays down, and
  afterwards what did; `crombolo workspace publish --dry-run` and `workspace status` say the same (`goesLive`,
  `comesDown`, `staysDown`, `scheduled`). New: `crombolo content bring-back <page> --workspace <name>`, `bringBack(page)`
  in `@crombolo/crombolo/publishing`, `publishing/bring-back`, and `stays` and `scheduled` on each page of a workspace's
  plan. Where Main can be changed directly, *Save* there keeps a draft as before. `docs/workspaces.md`, "What goes live".
- **What was not live on another site arrives not live (793).** A change or a whole site staged into a workspace keeps
  every page: one not live where it came from stays down and is named, a page's schedule keeps its times, and a live page
  with a newer draft arrives as it was live, the draft left where it was. A site file made with `--drafts` now carries
  what is live too.
- **An export to content files writes what is live (795).** `crombolo content export` wrote a live page's unpublished
  edits as if they were live, and a page live in one language as live in all, so applying the files published them. A
  live page or Library item is now written as it is live, and the export names each file edits were left out of
  (`leftOut` in its JSON). A content file's `published` also takes the languages it is live in: `published: ['en-US']`.
  Files exported before are read as they were: check them for edits you did not mean to publish.
- **Migration 164** (`AddWorkspaceNowLive`) only adds: `now_live` on `workspace`.
- **An approved workspace can wait to be published (787).** Whoever sends a workspace, or any approver at any stage,
  can hold it: *Hold once approved* in *Send for approval* and in the Inbox, `--hold` on `crombolo workspace send`
  and `approvals approve`. Its last approval then leaves it approved and read only, with nothing in Main, until
  someone who may publish it presses *Publish*, or `crombolo workspace publish`; it is published as its sender. Where Main
  has changed in its way nothing is written and it stays approved. *Change it*, or `crombolo workspace reopen --yes`,
  opens it again and takes its approvals away. Its sender and whoever held it are told it is ready, in the Inbox and
  by e-mail. A request approved after the time set on it now waits in the same way, where it was published at once.
  New: the event `Crombolo.ApprovalReady`, the request state `approved`, `approvedAt` on a workspace,
  `crombolo inbox --kind ready`, and `workspace-holds` on the remote protocol. In *Send for approval*, *Publish* is
  now *Go live* and *At a time* is *At a scheduled time*.
- **Migration 163** (`AddWorkspaceHolds`) only adds: `held_by`, `approved_at` and `passed_at` on
  `workspace_request`, and `kind` on `approval_notice`. Requests waiting at the upgrade are decided as they were sent.
- **A site's own code publishes as the back office's buttons do (785).** `@crombolo/crombolo/publishing` exports
  `saveDraft`, `publish`, `schedule`, `unpublish` and `publishWorkspace`. Each is one request, taking the route the
  site's buttons take: in Main, from a workspace where Main takes changes only from one, or in the tab's workspace, and
  sending what a workflow covers for approval. A page open in the editor beside it is saved first with what is
  typed. Each answers `done`, `sent`, `needs-approval` or `refused`; `dryRun` writes nothing. The calls may change
  in a minor release until 1.0, marked `mayChange` in `docs/api/surface.json`. The server's request is
  `POST <backoffice>/crombolo/api/publishing/{action}`, and `publishing/{action}` on the remote protocol;
  `--to-main` on `content publish`, `content unpublish` and `content update` now uses it, with the same words and
  exit codes, and `content publish` and `content unpublish` gain `--dry-run`. *Publish to Main*, its menu and a page's
  *Save as new workspace* make it too, looking and saying as before, so a tab closed halfway no longer leaves a
  workspace open. A time sent for a whole workspace is refused, saying why. No migration.
- **A page leads back to your own drafts of it (784).** A page, media item or Library item says at the top of its
  screen which of your workspaces change it, latest first, with *Open it there*, and who else changed it in the last
  week, naming their workspace only where you may open it. *Save as new workspace* says when you have one already.
  `crombolo workspace list --page <page>` lists the same. `GET workspaces/touched/{item}` adds `mine` and, on each
  item, `at`. No migration.
- **A merge asks no question of an extension's or the site's own (786).** `mergeChoices`, in an extension or
  `crombolo.config.ts`, is gone with nothing in its place, so publishing a workspace, *Send for approval*, the Inbox,
  *Publish to Main* and *Schedule publish* no longer ask it. *Publish to Main* always has that name, and shows on a
  site that declared several questions too. `crombolo status` now also names each setting the site still has that is
  no longer read. No migration.
- **A published workspace's event says what became of each page (783).** `Crombolo.WorkspacePublished` carries `Pages`: each page that
  publishing it published, unpublished, scheduled, changed without publishing, moved or deleted, with its languages and the
  times it set, in UTC, up to 1,000, and `PagesMore` when there are more. Several workspaces published together each name
  their own. Nothing it carried before changes, and an event queued before the upgrade is sent as it was. No migration.

### Upgrade notes

- **What breaks (793): a page saved and not published in a workspace now goes live with it.** Run `crombolo upgrade
  check` first: it names each open workspace holding such pages (`nowLive` in its JSON). Each says so once in the back
  office, and a waiting request shows its approvers. Take out what is not ready with *Undo change* before publishing.
- **Publishing a page in a workspace is refused (793),** through the Management API, the remote protocol, an API client,
  a site's own code, `publish()` and the command line: `content publish --workspace`, and `--publish` with `--workspace`
  on `content new`, `update` and `rollback`. Take it out of your scripts, as saving is enough, and use `content
  bring-back` for a page that is down. `--at` and `--until` are refused there too (788): schedule the workspace. So is
  taking down a page made in the workspace.
- **Publishing needs Publish on each page it makes live (793),** and Unpublish on each it takes down. Someone who may only
  update works in the workspace, and someone who may publish its pages publishes it. A workflow's approval lets it through as before.
- **A whole site staged in place of this one from a file of drafts made before 0.111.0 is refused (793)** where it holds
  live pages, as it cannot say what was live: export it again.
- **Reading a request's state (787).** An integration that reads `state` from a workspace's request may now find
  `approved`: approved, and not published yet. Without a hold or a time that passed, the last approval still publishes.
- **What breaks (786).** An extension or a site's code that read an answer finds none: `Choices` is gone from
  `Crombolo.WorkspacePublished`, and `choices` from a change, its bundle, the audit log and every answer of the API and
  the command line. Gone too are `--choice` on `workspace publish` and `send`, `content publish`, `unpublish` and
  `update`, `site import` and `apply`, and `translation merge`; `crombolo approvals choose`;
  `GET workspaces/choices`; the remote protocol's `merge-choices`; and, from the packages, `MergeChoice` and the
  `choices` option of `importStager`.
- **What to remove (786).** `mergeChoices` from `crombolo.config.ts` and from your extensions, and `--choice` from
  scripts, which is refused as an unknown flag. A `mergeChoices` left behind stops nothing: it is ignored, and
  `crombolo upgrade check`, `crombolo status` and the start-up log name it.
- **Workspaces waiting for approval (786)** are approved and published as any other, their answers unused. Answers
  already recorded stay in the database and are no longer shown.

#### Names that changed (794)

**What breaks: every name that said merge of a workspace says publish, and the old one is not answered.** A route's old
path answers `410` with the new one and does nothing; the old command and flags are usage errors that name the new ones.

| Where | Before | Now |
|---|---|---|
| Command | `crombolo workspace merge` | `crombolo workspace publish` |
| Flag, on `content publish`, `unpublish` and `update`, `site apply` and `site import` | `--merge` | `--to-main` |
| Flag, on `content comments` | `--merged` | `--published` |
| Setting: **the site does not start with the old one**, whatever its value | `mainMergeOnly`, `CROMBOLO_MAIN_MERGE_ONLY` | `mainWorkspaceOnly`, `CROMBOLO_MAIN_WORKSPACE_ONLY` |
| Setting: the same | `mergeWithoutApproval`, `CROMBOLO_MERGE_WITHOUT_APPROVAL` | `publishWithoutApproval`, `CROMBOLO_PUBLISH_WITHOUT_APPROVAL` |
| Event | `Crombolo.WorkspaceMerged` | `Crombolo.WorkspacePublished` |
| Event | `Crombolo.MergedWithoutApproval` | `Crombolo.PublishedWithoutApproval` |
| The same, by plain name to `crombolo webhooks` | `workspace-merged`, `merged-without-approval` | `workspace-published`, `published-without-approval` |
| `Outcome` in `Crombolo.ApprovalFinished`, and `State` of a `Workspace` in a payload | `merged` | `published` |
| Permission | `Crombolo.Workspace.Merge`, `workspaces:merge` | `Crombolo.Workspace.Publish`, `workspaces:publish` |
| Routes, of the back office and the remote protocol | `workspaces/{key}/merge`, `workspaces/merge` | `workspaces/{key}/publish`, `workspaces/publish` |
| | `comments/merged` | `comments/published` |
| Address in the back office | `?workspace=<key>&view=merge` | `view=publish` |
| Capability in a site's discovery | `workspace-merge` | `workspace-publish` |
| A workspace, and its request | `state: "merged"`, `mergedAt`, `mayMerge` | `"published"`, `publishedAt`, `mayPublish` |
| What may be done with a request | `can.merge`, `can.mergeWithoutApproval` | `can.publish`, `can.publishWithoutApproval` |
| `GET workspaces/mine` | `mainMergeOnly` | `mainWorkspaceOnly` |
| Publishing a workspace, the pages; `workspace publish -o json` | `merged` | `published` |
| `content publish` and `unpublish -o json` | `merged` | `published` |
| `content update`, `site apply` and `site import -o json`, and an import's answer | `merged` | `publishedToMain` |
| An import's request | `merge: true` | `toMain: true` |
| Turning workflows off | `merged` | `published` |
| A change's `kind` | `merge` | `published-workspace` |
| A page's history | `merges`, and `merge` on a version | `workspaces`, and `workspace` |
| A thread kept from a published workspace | `merge` | `workspace` |
| A page's change | id `merge-…` | id `workspace-…` |
| How a workspace's link ended | `how: "merged"` | `how: "published"` |
| A workspace's check | code `at-merge`, `takesEffect: "at merge"` | `at-publish`, `"at publish"` |
| A write Main refuses | `covered.mergeOnly` | `covered.workspaceOnly` |
| The audit log's new entries | *Merged*, *Merged on approval*, *Merged without approval* | *Published*, *Published on approval*, *Published without approval* |

The audit log's entries from before stay as written, and its filter finds both by either name.

**Before upgrading:**

1. Run `crombolo upgrade check` with this release. It fails on a setting by its old name, and names each webhook the
   upgrade will move to a new event.
2. Have whatever receives a webhook accept the new event names and values beside the old ones. The upgrade moves the
   webhook; it cannot change what receives it.
3. Rename the settings in `crombolo.config.ts` and the environment **as part of the upgrade, not ahead of it**: this
   release does not start with an old name, even beside the new one, and 0.110.0 does not know the new one, so a site on
   it with only the new name would leave Main open to direct changes.
4. Change scripts, CI jobs and API clients to the new names, to go out with the upgrade.

**After upgrading:**

1. Upgrade the command line and any other copy of the site. Until then a change still passes between the two, but a
   command that publishes a workspace on a site on the other side is refused, writes nothing and says which to upgrade.
2. Take the old events and values out of what receives your webhooks.

## v0.110.0 — 2026-12-24

Not tried beside 0.109.0: 0.110.0 declares breaking migrations.

**A site's own server code is kept with its components (stories 767 to 773).** Routes, the addresses a site answers
with code of its own, are files in `components/routes/`, no longer a list in `crombolo.config.ts`. Middleware can be
kept in `components/middleware/`. Both change on every server as they are saved, with no restart, are listed in
Components beside Actions, and are held by a workspace, so a route and the page that calls it are tried and merged
together. `after()` runs a few lines once a visitor has their answer. Whoever has the Code permission can now change
routes and middleware in the back office, as they can templates and actions: `CROMBOLO_CODE=locked` keeps a server's
code as it was deployed.

**Before upgrading a site that has routes:**

1. Install this release where the site's code is kept, and run `crombolo upgrade check`. It names the file each route
   becomes, or why one is left and what to write.
2. Run `crombolo upgrade check --fix`, write by hand what it leaves, and run it again until nothing is left: a site with
   `routes` in its config does not start.
3. Move any other code out of `components/routes/` and `components/middleware/`: every export there is now a route or a
   middleware.
4. Try the site there, and commit the result. Then deploy it and run `crombolo upgrade`.

A site with no routes does step 3 alone, and one with a form called `add`, `all`, `delete`, `entry`, `forms`, `retry` or
`state` step 2 as well. *Upgrade notes*, below, say more, and what else this release asks for.

- **Save offers a workspace where Main can be changed directly (777).** On an item no workflow covers, a menu beside
  *Save*, and beside *Save and preview* on a page, holds *Save as new workspace* and *Save into workspace*: on pages, new
  ones too, media, Library items, types and code and settings. A click on *Save* does what it did.
- ***Publish to Main* schedules, publishes the pages below and unpublishes (778).** Where Main takes changes only by a
  merge, its menu holds *Schedule publish*, *Publish with descendants* and *Unpublish*, each reaching Main in one step.
  *Schedule publish* asks the site's merge choice beside the times. `crombolo content unpublish <page> --merge`, with
  `--choice`, does the same. *Publish with descendants* works in any workspace, where it was refused, and
  `content publish --merge --descendants` takes the drafts the pages below hold in Main.
- **The workspaces list is at the workspace you open (762).** Opened by a link, from an approval or with Back, its page of
  the list is shown and it is marked there. One that is not yours turns the list to *All* for that visit, and a search that
  hides it is cleared.
- **A change that only publishes a page publishes it where it is taken (782).** It arrived with nothing in it: the
  site taking it answered 200, published nothing and told nobody, unless the change was an approval's. It now publishes
  the page, in the languages the change published, or is a conflict where that site holds another draft. A merge
  that changes nothing says so: `nothingToDo: true` in the remote protocol, and in `crombolo workspace merge`. Both
  sites need this release for a page that was live before with a newer draft; for one never published, the site the
  change is taken from is enough. A change merged with no effect before is held as applied, so publish its page there by
  hand. `docs/changes.md`. No migration.
- **Walkthroughs and a guide for a site's own server code (773).** Two more for developers on the demo's Walkthroughs page,
  *An endpoint of your own* and *Send an old address on*; a guide, *Server code*, on when to use an action, a route,
  middleware or `after()`; and a *Server code* page among the features. In English and Spanish.
- **What the old forms left in the database is dropped (765).** Their handlers' queue and secret headers, and which form
  a content type was made from. Entries are untouched. A site with a Library form of before 0.109.0, or a form's handler
  still waiting or running, is refused the upgrade before anything is changed or backed up, and told what to do.
  `docs/packaging-and-upgrades.md`, "What 0.110.0 refuses".
  - `crombolo forms entries …` is gone: use `crombolo entries list`, `show`, `export`, `approve`, `reject` and `delete`.
  - `crombolo jobs drop` takes the site's and its extensions' jobs alone.
  - `crombolo upgrade check -o json` has no `forms.library.forms`.
- **Seven names no form can have (780).** `add`, `all`, `delete`, `entry`, `forms`, `retry` and `state` are addresses of the
  remote protocol, so a command could list or export the wrong thing for a form called one. New ones are refused, and
  `crombolo upgrade check --fix` renames one a site has, keeping its entries. `docs/forms.md`, "Names a form cannot have".
- **The list of forms gives each form's key (781).** `crombolo forms list -o json`, `forms show -o json` and the back
  office's list have `key`: what a form's entries are kept under and a page's picker stores.
- **The remote conformance suite checks entries and jobs (780).** A remote that names `form-entry-reads` or
  `background-job-drops` is asked for them. For people who host Crombolo.
- **Tests that only read the source are removed, or run it (775).** Nothing changes on a site.
- **The command line's tests share a start (776).** Nothing changes on a site.
- **A site's routes are kept in `components/routes/` (767).** Each named export made with `route()` is a route, read with
  the components: a save changes what every node answers, with no restart. Components has a Routes row that lists every
  address the site answers, an extension's too, with who may call it, what it turns off and the page it hides; the
  site's own are made, edited, renamed and deleted there with the Code permission, and a save that turns a protection
  off or hides a page asks first. Where two routes match one address the more exact answers, and two where neither is
  are refused. `crombolo components new routes/<name>` writes one, `crombolo components list --routes` lists them, and
  `crombolo components check` names what would be refused. `docs/rendering.md`, "Route handlers". No migration.
- **A site's routes move out of its config (768).** `routes` in `crombolo.config.ts` is no longer read.
  `crombolo upgrade check` names the file in `components/routes/` each becomes, or why it is left and what to write;
  `--fix` moves them, with the code only they use, and rewrites the imports. `docs/packaging-and-upgrades.md`, "Routes in
  the config". No migration.
- **A site's middleware can be kept in `components/middleware/` (770).** Where the config lists `componentMiddleware()`,
  every middleware there of that stage runs in its place, lowest `order` first, and a save changes what every node runs
  with no restart. `defineRequestMiddleware`, `definePageMiddleware` and `defineMiddleware`, from
  `@crombolo/crombolo/middleware`, make one. Components has a Middleware row that lists what runs, in order, the config's too; the site's own are
  made, edited, moved, renamed and deleted there with the Code permission. One is turned off and on there or with
  `crombolo components middleware disable` and `enable`, on every node within seconds and while code is locked, and
  `CROMBOLO_COMPONENT_MIDDLEWARE=off` turns all of them off. `crombolo components new middleware/<name>` writes one, and
  `crombolo components list --middleware` lists them. A new site's config has the entry for `request` and `page`.
  `docs/rendering.md`, "Middleware kept with the components". No migration.
- **A workspace holds and answers its own routes (769).** It takes a copy of `components/routes/`, listed and changed in
  the Routes row with the workspace chosen, and its site and previews answer from it: a route added, changed or taken
  away there is so there alone, and pages a route writes are the workspace's changes. A workspace that cannot answer
  says so with a 503, and never answers with Main's routes. The merge view, `crombolo workspace diff` and
  `workspace merge --dry-run` list the addresses it adds, takes away or changes first, with each protection turned
  off. One that nothing will answer stops the merge, naming the files that may still call it: the back office asks, as
  it does when a route is deleted, and the command line wants `--accept-lossy route-removed`. No migration.
  `docs/workspaces.md`, "Components, stylesheets and scripts".
- **A workspace runs its own middleware (771).** It takes a copy of `components/middleware/`, listed, changed and moved
  in the Middleware row with the workspace chosen, and its site and preview run it in place of Main's. One that
  throws, overruns or cannot load answers the error page there; no page is served without it, and the live site is
  untouched. One turned off on the live site is off in a workspace until it is turned on for that workspace alone,
  from the list or with `crombolo components middleware enable <name> --workspace <name>`, and a merge leaves it off.
  The merge view, `crombolo workspace diff` and `workspace merge --dry-run` list what is added, taken away or changed
  and the new order, and say of one that it runs on every page or stays off. No migration. `docs/workspaces.md`, "Its
  middleware".
- **`after()` runs code once the answer is sent (772).** Called in a middleware, a route handler or a server
  action, `after(run)` from `@crombolo/crombolo/server` runs a few lines when the visitor has their answer, so
  nobody waits for them. It is not a background job: it runs once, and one that throws, overruns, is dropped or is
  cut off as the server stops is logged with the request's reference and counted, in `crombolo status` and the
  status checks. A stopping server gives them up to five seconds of its ten. `CROMBOLO_AFTER_TIMEOUT_MS`
  (10,000) and `CROMBOLO_AFTER_LIMIT` (1,000 waiting on each server) set the limits. There is nothing to do on
  upgrade.

### Upgrade notes

- **This release is breaking:** its migration drops tables an older server reads. On several servers, run
  `crombolo upgrade` once with the new release: it has the older ones step aside first, and they show their holding page until
  each is replaced. Do not replace them one at a time while the older ones serve. Once it has run, 0.109.0 cannot run on that
  database: going back is restoring the backup.
- **A site whose forms are still `.form.ts` files, or that has Library forms of before,** installs 0.109.0 first, runs
  `crombolo upgrade check --fix` and `crombolo upgrade` there, and then upgrades to this release. Let a form's handler
  that is waiting finish, or drop it on 0.109.0 with `crombolo jobs drop <id>`.
- A script that runs `crombolo forms entries` uses `crombolo entries`.
- **A post to `/crombolo/forms/<key>`** is still told that the page has changed. The 0.109.0 notes said that this ended here.
- **Migration 162** (`DropOldForms`), a contract: drops `form_handler_run`, `form_handler_secret` and
  `content_type.form_key`, and retires the content types forms made for their Library forms.
- **A site with `routes` in `crombolo.config.ts` does not start (768)** until they are moved. Run `crombolo upgrade check`
  where the site's code is kept, then with `--fix`, write by hand what it leaves, and commit the result before deploying.
  A bundle, a site's export or a change made before that carries such a config is refused: upgrade the site it came from,
  and make it again.
- **A site with a form called `add`, `all`, `delete`, `entry`, `forms`, `retry` or `state` does not start (780)** until it is
  renamed. Run `crombolo upgrade check` where the site's code is kept, then with `--fix`, and commit the result before
  deploying. Merge any open workspace that changes such a form first, on the release before.
- **Ordinary code in `components/routes/` has to move (767).** Every export of a module there is now a route, so a site
  with any other export in that folder does not start, and `crombolo upgrade check` names each file. Move that code
  elsewhere under `components/`, to `components/shared/` say, and change what imports it.
- **Ordinary code in `components/middleware/` has to move (770).** Every export of a module there is now a middleware, so
  a site with any other export in that folder does not start, and `crombolo upgrade check` and `crombolo components check`
  name each file. Move that code elsewhere under `components/`, to `components/shared/` say, and change what imports it.
- **To keep middleware in `components/middleware/` (770),** add `componentMiddleware()` to the config's `middleware`, for each
  stage it may run in: an upgrade does not. A change there clears the pages the site has kept, but not a CDN's, which
  its operator clears, and a permanent redirect (`301`, `308`) stays in a visitor's browser whatever is done after.
- **A route called on a workspace's site writes that workspace's pages (769),** where it wrote Main's.
- **The more exact of two routes answers (767),** where the first listed did: `/api/records/new` now answers before a
  `/api/records/:id` listed above it, in an extension too.

## v0.109.0 — 2026-12-23

Tried beside 0.108.0.

**Forms are written a new way (stories 740 to 753).** A form is three parts of a site's code: a form's type,
`formType` in `components/content-types/`, says what it asks; a component in `components/forms/`, made with
`defineForm`, draws it in the site's own markup; and an action made with `formAction` says what sending it does,
or, without one, its entries are kept. E-mails, posts to another service and pages made from an entry are calls in
that action (`site().email.send`, `site().http.post`, `site().content.create`), and what approving or rejecting an entry
does is `onApproved` and `onRejected`. *New form* in Components and `crombolo forms new --type` write the component; the
type designer and `crombolo types property` make the type. Entries are read in the Inbox, a table for each form, and
with `crombolo entries`. An editor picks a form with a form picker and writes the words around it in an element of the
site's own. The forms designer, its handlers, Library forms' own types and `.form.ts` files are gone.

**Before upgrading:**

1. Let the forms' handlers finish: a run still waiting stops the conversion (`crombolo jobs drop <id>` takes one out).
2. Merge or discard every workspace that changed a form, its component or a handler.
3. Where a form has an extension's field, install and grant a release of the extension made for 0.109.0. An extension
   that still declares `forms` is not started, and a site whose config imports one does not start.
4. Install 0.109.0 where the site's code is kept, on a copy with its content, and run `crombolo upgrade check`, then
   `crombolo upgrade check --fix`. Write what it leaves, and run it again until nothing is left: a site with a
   `.form.ts` file or anything in `handlers/` does not start.
5. Deploy, run `crombolo upgrade`, and clear a CDN: a page left open since before is told to load the form again.

*Upgrade notes*, below, say what a converted form does differently, and `docs/packaging-and-upgrades.md`, "Forms as
they were before", walks through it.

- **The forms of before are gone (752).** A form is a component over a type and an action, and there is no other kind.
  Convert the site's forms first (*Upgrade notes*, below): a site with a `.form.ts` file or anything in
  `handlers/` does not start. What went:
  - **In a site's code:** `form()` and the `.form.ts` format, with its field types, pages, groups, columns and
    `stepPages`; `formHandler` and `formValidator`; the built-in handlers `sendEmail`, `sendToUrl` and
    `saveAsContent`; `<Form>`'s `submission`, `components`, `className`, `layout` and `layoutProps`, and `submission`
    among a page's props; `FormLayoutProps` and the parts of a form's component; `SchemaForm` and the types beside
    it; `element(form, …)` in a content file. `formAction` from `@crombolo/crombolo` was a form's address, and code that
    calls it no longer compiles: `formAction` from `@crombolo/crombolo/server` is another function. `docs/api.md`,
    "Forms as they were written before", lists every name and what is in its place.
  - **In the back office:** the forms designer, its Template tab, its handlers with their secret headers, and its
    *Move to…*. The list of forms has no *Entries* column: they are counted in the Inbox and in a form's own panel.
  - **On the command line:** `crombolo forms field`, `group`, `page`, `handler`, `workflow` and `update`. Asked for,
    each says what does its work. `crombolo forms new` without `--type` asks which type, fields and action, and is
    refused where there is no one to ask. `crombolo components new forms/<name>` is refused in its favour;
    `forms/default` writes the markup shared by the forms with none of their own. `crombolo forms list -o json` has no
    `fields`, `handlers` or `libraryForms`, and has `elements`, the Library's elements that show each form.
  - **Over HTTP:** the Delivery API's older answer for a form, and posts to `/crombolo/forms/<key>`, which only say
    that the page has changed, until 0.110.0.
  - **A Library form's type,** made for each form. A Library form is an element of a type of the site's own (751).
  - **A bundle made in the Bundle Editor** carries a form, with the action and other modules it uses, only as a site
    bundle, and installing it needs the permission to install code. The Forms tab offers no form for an extension.

  `crombolo forms entries …` still works, and says to use `crombolo entries …`. `crombolo site show` lists the forms
  there are, and a workspace's merge asks before a form's field is taken away, as before any property is, whether or
  not an entry holds an answer to it. Migration 160 (`EmptyFormHandlerRuns`) deletes the copies of entries' answers that
  finished handlers were run with, sensitive ones among them; the entries themselves are untouched.

- **An extension's fields and functions for forms (750).** An installed extension offers fields, drawn and
  checked in its own process: a form's type names one with its settings, `extensionField('acme-forms/postcode',
  { country: 'AU' })`, and the markup draws it as any field. What it stores is a built-in kind, so entries read,
  filter and export with the extension gone. An answer its check does not take in five seconds is refused, never let
  through, and while the extension is off its form is offered to no visitor and takes no post. An action calls an
  extension's function, `site().extension('acme-crm').handoff({ … })`, which runs in the background once the action has
  answered, tried five times, and is listed and not run off the live site. `crombolo extension show` lists what an
  extension offers, the type designer and `crombolo types property add --type acme-forms/postcode --set
  country=AU` name a field, `crombolo types check` refuses one no extension offers, and turning an extension off or removing
  it names the forms that use it and asks, unless `--yes`. An app is told of the field over the Delivery API.
  `docs/forms.md`, "A field from an extension" and "A function of an extension". No migration.

  **For whoever writes or wires a bundle:** `forms`, with its `fields`, `handlers` and `workflows`, is gone, and a bundle
  that still declares it is refused by name. An installed extension is left off; **a site whose `crombolo.config.ts`
  imports one does not start.** `crombolo upgrade check` names each, with what to declare in its place: `fields` and
  `functions` (`docs/forms.md`, "What a bundle adds"). `crombolo extension disable` now asks where forms use the
  extension: pass `--yes` in a script.

- **A site's forms are converted at the upgrade (751).** `crombolo upgrade check` lists each form in a `.form.ts` file
  with the files it becomes, or why it is left and what to write in its place, and changes nothing; `--fix`
  writes them after its backup: a type, a form with the markup it had, and an action for what it did once it was
  sent or approved. A form is converted whole, or left with every file of it as it was. An extension's field becomes the
  field of that name an installed extension offers now; a form with an extension's handler is left, with the call to
  write where an extension offers a function of its name. The site's own handlers
  become background jobs, `jobs/forms.ts`, their code unchanged, and a Library form an element of a type in the
  site's code. Entries, those waiting for approval and what a page's picker holds stay as they are. A site with a form
  or a handler left does not start, and says which. A bundle, a site's export, an extension or a change from before
  that holds one is refused by name. `docs/packaging-and-upgrades.md`, "Forms as they were before". No migration.
- **`crombolo jobs drop <id>` (751)** takes a waiting background job, or a form's handler still waiting from before, out
  of the queue, here or with `--profile`, audited. One that is running is refused.
- **A page left open across the upgrade is told so (751).** Its form's post is answered 410, "This page has changed
  since you opened it. Load it again to send your form.", with a link to the page, and nothing is run or kept.

- **An app on another site draws and sends a form (748).** The Delivery API answers a form made by
  `defineForm` by its key or alias: its fields in order, with their words, choices, limits and conditions in the
  request's language. `POST forms/{key}` checks what a visitor answered and runs the form's action, as a page's post
  is, and answers `{ ok, entryId }`, or `422 { errors }`. It is somebody's only by a member token, never by a cookie, and is
  taken only from the Delivery API's allowed origins. In a preview or a workspace it says what was not done.
  `crombolo generate --delivery` types each form's answers and the form picker's value, and
  `@crombolo/delivery-client` and `@crombolo/next-integration` have `checkForm` and `sendForm`. A pre-flight allows the
  `Crombolo-Workspace-Link` header, so an app in a browser can show a workspace. Both Harbourstone apps'
  contact forms are sent this way. `docs/delivery-api.md`, "Forms". No migration.

  **An app that draws a form from before has these to change:**
  - `pages`, groups and columns are gone: draw `fields`, in order;
  - a field's `type` is `input`: `shortAnswer` is `text`, `longAnswer` `textarea`, `singleChoice` `radios`,
    `multipleChoice` `checkboxes`, `dataConsent` `checkbox` and `fileUpload` `upload`; `helpText` is `help`,
    `options` `choices`, and `pattern` and `patternMessage` `regex` and `regexMessage`;
  - a condition's `is`, `isNot` and `doesNotContain` are `equals`, `notEquals` and `notContains`;
  - `submitLabel`, `messageOnSubmit`, `redirectTo`, `placeholder`, `defaultValue`, `rows`, `types` and a Library
    form's heading and introduction are gone: the app has words of its own, and the answer to a post has `message` and
    `redirectTo` where the action gives them;
  - post to `submit.action`, now the Delivery API, with `submit.fields` as they come. To check a step, send
    `submit.check` once for each field, by name, in place of `submit.page` with a page's index;
  - a refusal's words are in `message`, or `detail` where the post was no post of the form, and no longer in
    `error`. A full form is a 422, no longer a 409.

- **`entry.accept({ message })` (748)** gives a form's thank-you words of its action's, `sent.message` in its markup.
  No migration.

- **A form is a component over a type and an action (741).** `defineForm`, in a file of
  `components/forms/`: a form names its type and the action it is sent to, and draws its fields with
  markup of its own, `{fields.email}`, whole or in parts, typed from the type. It is exported by name,
  `export const TableBookings`, and a page shows it as any component, `<TableBookings />`. Without markup it is drawn a field to a row, or by
  `components/forms/default.tsx`. `<FormStep>` draws one in steps, each checked by the server before the
  next, one whose fields are all hidden skipped. Over a page, block or member type it names the
  properties a visitor may fill, with a visitor's words beside them, and over a member type it may ask
  for a password. What a form says is read and never run; `crombolo components check` names what is wrong
  with one at its line, and `crombolo forms list` and `crombolo forms show` say each form's type, fields
  and action. `docs/forms.md`, "A form as a component". No
  migration.

- **A form is sent to its action, checked first (742).** `formAction`, from
  `@crombolo/crombolo/server`, makes an action that is given a form's entry checked and typed:
  `entry.values`, `entry.files`, `entry.accept()`, which stores it and shows the thank-you or sends the
  visitor on, and `entry.refuse({ email: '…' })`, shown at the field. It runs only for a post of a form that
  names it, and is given only what that form asks for, whatever else is posted. A form that names no action
  keeps its entries. `maxEntries` and spam are judged before the action's code: what looks like spam is stored
  with its mark for review and the action is not run. An upload is written nowhere until the entry is accepted, and an
  entry whose action goes on to refuse or fail is taken back. Over a member type a password is
  `entry.password`, kept nowhere. From a workspace's site the workspace's action runs, over its type, and
  the entry is a temporary record. `crombolo components intercept <action> field=value` tries one, with `--form
  <alias>` where several forms name it. `crombolo components list --actions` says "Store an entry" of an
  action that keeps one, so one that only stores can be tried too. `docs/forms.md`, "Sending a form to its
  action". No migration.

- **An action sends an e-mail and tells a service something in one call (746).** `site().email.send({ to,
  subject, entry })` sends through the site's own provider: a plain list of the entry, text, or a template
  with `props` of its own, uploads attached when asked. `site().http.post(url, entry)` posts JSON, with headers. Both
  work from an action, a route, a job and an event handler, and nothing leaves until that has finished without
  refusing or failing, so a refused form sends nothing and a job tried again sends once. They are sent in the
  background, five tries over 81 minutes, a 4xx not tried again; one that fails for good is in Background jobs, under
  `crombolo:sends`, to be run again, showing nothing of what was sent. Sensitive answers are left out unless asked for,
  a password always. From a workspace or a preview they are listed and not sent, with nothing to wrap, and
  `crombolo components intercept` shows what each would be. A page's render that calls either is refused.
  `docs/forms.md`, "What a submission does". No migration.

- **What runs when an entry is approved, or rejected, is a function (745).** A form's type may say
  `requiresApproval: true`: its entries wait in the Inbox, and `onApproved(type, fn)` and `onRejected(type,
  fn)`, exported from `components/actions/`, run once one is decided, whichever form of the type it is of,
  or none. They run in the background from what the entry holds, five tries in all, and never for an entry
  marked as spam. Neither has an address, or can be given to a form. Once the tries have run out the entry
  says so, *Approved, but the next step failed*, with the reason where the code answered one and *Try
  again*, and is tagged *Failed* in its form's table. `crombolo entries show` says a failure and `crombolo
  entries retry <id>` tries it again. `crombolo components check` reports one whose type asks for no
  approval, and `crombolo components intercept` tries one. One that registers a member needs
  `members.actAs`, as any job does.
  `docs/forms.md`, "What runs when an entry is decided". No migration.

- **Reviewing the live site's entries from a working copy needs the permission to (745).** On a site with
  `liveSite` set, someone who may read form entries and not review them could approve, reject or delete the
  live site's from the working copy. They are refused now, as they are for the working copy's own.

- **`site().members.register` takes the type's properties (742),** `{ email, name, password, properties:
  { tradingName } }`, those the type lets a member edit, so a sign-up form registers a member in one call.
  No migration.

- **New form writes a form's file (747).** *New form*, on Forms in Components, asks for a name, a type and an
  action, writes `components/forms/<name>.tsx` with each field drawn in the type's order, and opens it in the code
  editor. The types offered are the forms' types, then the member and page types, whose fields are ticked one by
  one, none to begin with; the actions are those written for the type and those written for none, after *Keep the
  entries*. Forms are listed in Components' tree by their files. The editor fills its column, with a panel naming
  the form's type and action, its entries and its fields, any the markup leaves out marked *Not placed*, which follows
  the file as it is typed. `crombolo forms new <alias> --type <type> [--action <id>] [--field <name>]…` writes the
  same file, and `crombolo forms remove` takes one away unless something draws it. **A form's e-mails are no longer
  set in the back office:** its action sends them, with `site().email.send`.
  `docs/forms.md`, "New form". No migration.

- **A form's type is made and edited in the type designer (747).** *New content type…* offers Form: its fields are a
  list, each opening its settings: its choices or limits, *Sensitive*, *Autocomplete* and *Show it when*, with only
  the data types a visitor can fill in. `crombolo types property add|update` takes the same,
  `--choice`, `--min`, `--max`, `--accept`, `--autocomplete`, `--show-when "guests>1"` and the rest, and
  `--mandatory-message` for any type; `crombolo types update` takes `--minimum-submit-seconds`, `--max-entries` and
  `--requires-approval`.
  `docs/forms.md`, "In the type designer". No migration.

- **The code editor knows every type a component may import (760).** `Product`, `Money`, `Customer` and the
  others only `@crombolo/core` held are typed, and so are the parameters they type, where each was
  underlined in red. In a form's file `fields.` completes with its type's fields, and one it does not have
  is underlined. A React island's markup is checked too. An editor's first opening fetches 404 KB gzipped,
  113 KB more than before, and keeps it until it changes. No migration.

- **A page shows the form an editor picked, with their words around it (749).** A form picker lists the
  forms of `components/forms/` and stores the form's key, or its alias where it has none; `<Form
  form={content.value('form')} />` draws it, on a page, in a block or in a Library element. The words around it are
  fields of an element type of the site's own, handed over by name: `values={{ button:
  content.text('button') }}`. The form lists those it takes, `values: ['button', 'recipients']`, and its markup
  is given them, with the page's `dictionary` for one left empty; its action has them as `entry.given`. They
  are sealed in the form, so an address in one cannot be read in the page or changed. `crombolo forms show`
  says which a form takes, `crombolo content update --set form=contact` picks one by its alias, and `crombolo
  components intercept --given name=value` tries an action with them. A picker's value is typed
  `PickedForm | null`. An alias that is no form's is now refused by `crombolo content`. No
  Library type is made for a form that is a component. `docs/forms.md`, "A form an editor picks". No migration.

- **Form entries are filtered by the page they were sent from (749),** in the Inbox, where they were filtered by
  Library form, and by `crombolo entries list --page` and `entries export --page`. An opened entry says its page;
  one from before keeps its Library form's name. No migration.

- **A page renamed in a workspace is found by its new name (766).** With `--workspace`, a path was read by
  the names pages have in Main, so `crombolo content update /Two` said nothing was named "Two" just after
  the page was renamed that. Every `content` command now reads the workspace's names, those above a page
  too, and says them. A page's name in Main still finds it there while no other page has taken it. The
  `path` that `content update --name` answers is the new one, in Main as well, and `content sort --dry-run`
  takes a page made in the workspace, as the sort does. No migration.

- **A new site's first visitor sees its pages.** On a busy server, someone who came just as a new site's content
  was first published could be told *Nothing is published yet*. They now wait for the pages. No migration.

- **A command prints only its answer (763).** `crombolo workspace …`, and every other command that
  works through the site itself, such as `changes`, `inbox`, `search` and `webhooks`, began standard
  output with the site's log, `… INF crombolo·server Crombolo 0.108.0 started on node …`, so what read
  `-o json` could not parse it. A command's log now goes to standard error; `crombolo start` logs as
  before. The same commands warned "Background work is waiting" on every run, as did each `web` node
  beside an `api` node that runs the jobs, with nothing wrong. Now only a node with
  `CROMBOLO_JOBS=off` says so, when no worker is running. No migration.

- **Every component's code opens the same way (759).** An action module, a type's Template and its
  Source fill their column edge to edge, as shared code does, with the name above and Save below. What
  stood beside the code is in one panel at the right: an action module's *Actions*, and a template's
  *Properties* with *Actions it uses* below them. It opens and closes, from the keyboard too, and stays
  as it was left in that browser, whichever component is opened next. On a narrow window it opens
  over the code. *Actions* follows the code as it is typed. No migration, and no command: it is a
  layout.

- **Walkthroughs for server actions (736).** Three more for developers on the demo's Walkthroughs page,
  each going on from the one before, the first from *Members-only pages*. *Your first server action*
  saves a member's note from a page. *Change an action in a workspace* tries a change to it on the
  workspace's site, then merges it. *Try it without sending anything* has a sign-up form make nobody
  and send nothing away from the live site. Each is in Spanish too. `docs/actions.md` has a new
  opening. No migration.

- **What a form asks is said as a type (740).** `formType`, beside `pageType` in
  `components/content-types/`: every property is a field, with its choices, its limits, when it is asked
  (`showWhen`, `hideWhen`), `sensitive` and `autocomplete`, and on the type `minimumSubmitSeconds` and
  `maxEntries`. It is read and never run, checked by the compiler and `crombolo types check`, listed
  with the content types as a *Form*, held by a workspace and carried by a change.
  `crombolo types new <alias> --kind form` writes one, and `types list --kind form` and `types show`
  list and show them. `docs/forms.md`, "A form's type". Migration 158 (`AddFormTypes`) adds two columns, null for every type there is.

- **An action stores an entry in one call (743).** `site().entries.store(callbackRequest, form)` takes
  a posted form whole, or values, reads only what the type asks, converts and checks each answer, and
  answers with the entry or with what is wrong with each field. A page, block, media or member type's
  entries keep the fields named, under a name given. A password is never kept. The entry is in the
  Inbox, with the page it was sent from and its language. Off the live site it is a temporary record of
  the visit, on the card and in the *Temporary records* tab, the action wrapped or not.
  `crombolo entries add <type> field=value …` stores one, here or with `--profile`. `docs/forms.md`,
  "Storing an entry from an action". No migration. `entry` is one of Crombolo's own kinds of temporary
  record now: a site whose `whenIntercepted` keeps its own under that kind has to name another.

- **Entries are listed and opened in their form's own words (744).** Whichever way a form is made, the
  Inbox and the new commands know its entries by its name: two forms over one type
  apart, and an entry an action stored that no form sent. With one form chosen its entries
  are a table, of its first four short answers, *State* and *Received*, and a row opens the entry on a
  screen of its own; *Back to the list* keeps the filters and the page. With every form the Inbox is as it
  was. The live side shows the live site's the same way, once that site runs 0.109.0 too: until then it says
  that the live site needs a newer release. `docs/forms.md`, "Entries".
- **A sensitive answer is in no list (744).** Not even for someone with *See sensitive answers*, who reads
  it in the entry opened: the Inbox's list, `crombolo forms entries <form>`, `crombolo inbox` and the
  remote protocol's lists gave it to them before. Each answer is now marked as it is stored, so that it is
  still held back once its field, its form or its type is deleted or no longer marks it; an answer in an
  entry from before the upgrade is held back once nothing says what it was, as in 0.108.0. Migration 159
  (`MarkSensitiveAnswers`) adds a column to `form_entry_value`, null for every answer there is.
- **`crombolo entries list|show|approve|reject|delete|export` (744),** beside `add`. `crombolo forms
  entries …` works as it did for a release more, and says on standard error what to use. A script that
  read sensitive answers from `crombolo forms entries <form> -o json` reads them from `crombolo entries
  show <id>` or `crombolo entries export <form>`.

- **An action may import a member type (743).** `schema/member-types/` is outside `components/`, so an
  action that imported one at run time did not load. No migration.

- **An email address data type is built in (740). `email` is on every site at its next start; a site
  with a data type of that alias keeps its own. A form's answer to it is checked as an address.

- **`sensitive` on a page's or block's property no longer compiles (740).** `crombolo types check`
  refused it already.

- **The forms walkthroughs and guide are written for the new forms (753).** *A contact form* and its pair in the back
  office are rewritten, and *A sign-up form* and *An application form* are new: the second's applicants become
  members once someone approves them. *Try it without sending anything* sends its e-mail with `site().email.send`, in place
  of a mail service called by hand. Each is in English and Spanish, and so is the forms guide. No Spanish
  speaker has read the Spanish yet.

- **What runs on a decision can be tried where it reads or changes members (753).** `crombolo components
  intercept` and `intercept()` ran an `onApproved` or `onRejected` as a visitor's post, so `site().members`
  answered "Nobody is signed in." They run it as its job does, as the API user `members.actAs` names, and
  refuse it, saying so, where there is none. Nothing is stored. No migration.

- **A workspace merges on a site with a sign-up form (753).** Where a form or an action imported a member type, a
  merge that changed any component was refused, "A component would break", as the member type's file was
  not found. No migration.

- **The command line reference shows each command's examples (753),** as its `--help` does, in `docs/cli/commands.md`
  and on the Crombolo demo's command line pages.

- **A member with no password is said to have none (753).** `crombolo members list` and `members show` said
  that they sign in through a provider. `show` says so only of one whom a provider has signed in, and
  otherwise "no password yet". `signsIn` in the JSON is as it was. No migration.

- **In development an e-mail is printed in full (753),** its text and any link in it, where only the address and the
  subject were. With `logEmail()` in a production site's config, the log no longer holds the text, which may have
  a reset link in it. No migration.

- **The demo sites' forms are written in the new structure (753).** A new site from Harbourstone, Plain Signal or
  the Crombolo demo has forms to copy from: a type, a component that draws its fields in the site's own markup and,
  where sending one does more than keep it, an action. The demo's contact form e-mails each message to the addresses
  in *E-mail entries to*, and Harbourstone's reminder on a bottling is a form whose entries are kept. No migration.

### Security

- **Deleting a form entry deletes every copy of its answers (764).** It deleted the entry alone. **0.108.0 and
  every release before it kept two copies:**
  - **every answer sent to a form with a handler,** the sensitive ones too, stayed in the database, in
    `form_handler_run`, after the handler had run and after the entry was deleted, by `crombolo forms entries
    delete --all-forms` as well. No screen or command showed them. Whoever could read the database could;
  - **an entry's uploads** stayed in the media store, at an address the site does not answer.

  The upgrade deletes the first, every run of a handler that has finished (migration 160, story 752); one still to run
  goes with its entry, or once the server on 0.108.0 that queued it has finished it.

  Now what was queued with an entry, an e-mail, a post, an extension's function, a job of the site's or what its
  approval runs, is deleted with it, and nothing still waiting is sent. So are its uploads, but for one that a page, a
  media item or another entry has too. A job that is done keeps nothing of what it was given, one that failed keeps it
  while its entry is there, and an e-mail or a post that failed and is no entry's is dropped after a week. The audit
  log no longer quotes what a job of an entry's failed with when it is tried again, nor names a file of an entry's
  that another site adds to its Media. A page, a member or a row that the site's own code made from an entry is not
  deleted: `docs/forms.md`, "Deleting an entry", says what is not and how to have a job go with its entry. Migration
  161 (`AddEntryWork`) adds a table and a column to `job`, both empty.

  *Upgrade notes:* **a backup taken before the upgrade still holds those answers,** those of deleted entries too, the
  one the upgrade itself takes among them. Where someone asked for theirs to be erased, delete such backups or let
  them run out. The upgrade does not find the uploads of entries deleted before it, and audit entries already
  written stay as they are.

### Upgrade notes

- **Convert the site's forms (story 751).** Before upgrading, let the forms' handlers finish, and merge or discard
  every workspace that changed a form: the upgrade is refused while either is in the way, naming it. Then run
  `crombolo upgrade check`, and `crombolo upgrade check --fix`, where the site's code is kept, on a copy with its
  content, write what it leaves, and deploy that. Where a form has an extension's field, install and grant a release of the
  extension that offers it first. `docs/packaging-and-upgrades.md` walks through it.
- **Whoever imports what went from `@crombolo/crombolo`** gets a type error naming it (story 752): a bundle or shared code
  that reads a form's definition, or a script that runs `crombolo forms field` and the like. The conversion changes the
  site's own code.
- **Clear a CDN at the upgrade.** A page it kept has a form that is no longer taken.
- **Stylesheets that name a field by its kind have class names to change:** `crombolo-form__field--shortAnswer` is
  `--text`, `--longAnswer` `--textarea`, `--singleChoice` `--radios`, `--multipleChoice` `--checkboxes`, `--fileUpload`
  `--upload` and `--dataConsent` `--checkbox`; in a form in steps `crombolo-form__page` is `crombolo-form__step` and
  `crombolo-form__page-caption` `crombolo-form__step-title`. An extension's field is `crombolo-form__field--extension`.
  `crombolo upgrade check` lists where each is.
- **What a converted form does differently:**
  - a handler of the site's own is tried five times, first after 30 seconds, and one that said not to try again is
    tried again too. What it is handed is at most 64 KB;
  - what runs on approval is `onApproved`: it does not run for an entry marked as spam, nor again for one approved
    already, as an approve handler did;
  - a page made from an entry is made at once, as the API user `content.actAs` names, which has to be allowed to; one
    that cannot be made is not tried again;
  - an e-mail's template that fails is not tried again;
  - a number written into an e-mail's subject or text is the number, `4.5` for `4.50`, and an answer that was not asked
    for is left out, where `{alias}` showed as written;
  - a validator is given an upload's file name, as nothing is kept until it passes;
  - a box of an extension's that is left unticked is checked by the extension, which may refuse it;
  - a Library form's heading and introduction stay above its thanks;
  - every form has the hidden field for spam, and an address in code may be any, a private one included.
- **An app that draws a form from the Delivery API** has changes to make, listed above (story 748).

## v0.108.0 — 2026-12-23

Tried beside 0.107.0.

- **A guide to server actions (736).** `docs/actions.md` goes from an action and its form to changing
  both in a workspace, `interceptable` for what should happen only on the live site, a tester's journey
  through a wrapped action, a rule of your own for where to intercept, and trying an action from a test or
  the command line. What `docs/rendering.md` said of actions is there now. No migration.

- **Walkthroughs for the command line and for the back office (737).** The demo's Walkthroughs page
  has two groups, *For developers* and *In the back office*. Nine are new, done in the back office:
  a workspace, the four about approvals, a contact form, members-only pages, a site in several
  languages and webhooks. Each links to its command-line half, which now keeps to commands. *Work
  in a workspace* covers keeping up with Main, settling a conflict and discarding. Every
  walkthrough's Spanish page is in Spanish; until now it was the English under a Spanish title.
  Only the site about Crombolo has them: `demo/crombolo` ships without. No migration.

- **A command run beside a running site no longer makes its pages answer 404 (386).** A
  `crombolo workspace …` command, `components intercept`, an import that stages a workspace, or a
  change to rights that moves workspaces, run in the folder of a site that is running, cleared the
  copies of its templates the site was serving from. Its pages could answer 404 until the command
  had made them again or, where the site's files had changed since, until the site took its new
  templates. The command now leaves them. No migration.

- **A shop previewed in an app checks out to a temporary order (756).** In Next's Draft Mode,
  `@crombolo/next-integration`'s `cart` was read and changed as the live site's, so its checkout
  was the shop's payment page. It is now a preview's, as the pages are. The checkout address the
  Delivery API gives an app previewing drafts, or a workspace by its link, carries a pass that
  works once within 10 minutes and lets that browser in to the order it makes and nothing else, so the
  order shows on Crombolo's address without a sign-in there; until now that address was a 404 to
  the app's visitor. "Back to the shop" goes to the app. Any app using
  `@crombolo/delivery-client` with `preview` has it. No migration. *Upgrade notes:* update
  `@crombolo/next-integration` with the site. An app that kept a preview's `checkoutUrl` rather
  than reading the cart as its page is drawn should read it again, as the pass runs out.

- **A page made, renamed or moved beside one of its name takes a free one (739).** Two pages at one
  place could have one name, so one address, and the change that made the second was refused on a
  copy of the site holding the same history. The second is now called "Team (1)", as a copy is: in
  the back office, which says so in a message, through the Management API, in `crombolo content`,
  from a site's own code, restored from the recycle bin, rolled back, in a workspace, and at a
  merge, where Main gained a page of that name since. A page in languages is compared in each.
  Saving a page without changing its name never renames it. A live page renamed by a move has the
  name published with it, where it held nothing unpublished and whoever moved it may publish it.
  `content new` takes a free name where it refused a name taken; `content update --name` answers
  `name`; `workspace merge` prints each page renamed, with `warnings` in `-o json`. An import no longer
  asks about a page beside one of its name (`name-collision`): it takes a free name, and a replace
  keeps what the file holds. A change that brings a page beside one of the same name is still a
  conflict, now for one renamed or moved too, and the page waits in the workspace rather than being left
  out: the merge is refused until one of the two has another name. `crombolo upgrade check` lists
  the pages a site already has beside another of the same name (`sameNames` in `-o json`). No
  migration.

  *Upgrade note:* nothing is renamed by the upgrade. Run `crombolo upgrade check`: for each pair it
  lists, rename one page, and stage the change that renamed it together with the older change
  where that one is refused on a copy. A script that relied on `content new` refusing a name
  taken should look for the page first (`crombolo content show`).

- **Islands work on a workspace's site once it changes a component (755).** Until now a page with a
  `'use client'` component was an error there, and an `<Island>` never mounted. They are now built
  from the workspace's components with each save, and mount on its site, in its preview and through
  its preview link; their actions run in the workspace. Their files are served to someone let into
  the workspace, and nowhere else. A component that does not build leaves its fallback on the page,
  and the log names it and why, as it now does for Main's too. Where Vite builds the site's islands
  (`islands.manifest`, or `islands.devServer`), a workspace uses those until it changes a browser
  component or something one imports; Crombolo then builds all of its islands, without the site's
  Vite plugins. No migration. *Upgrade notes:* nothing to do. A build takes some 30 MB for about a
  tenth of a second, one at a time.

- **A workspace's site shows a change at the next look.** Where a site's pages took longer than a
  twentieth of a second to read, a page just made or changed in a workspace could be shown as it was
  before, or as not found, for a moment on its site and in its preview. A request there now waits
  for the change. The live site is as it was: its visitors never wait. No migration.

- **A form works on a workspace's site where the site is closed (758).** With the back office at
  `/crombolo`, its default, someone let into a workspace by a link was refused `/crombolo/forms.js`,
  `deferred.js` and `bundle.js`, and what they ask for: a form's conditions and steps did nothing
  there, it could not be sent, and a deferred part never came. They are now the workspace's site's,
  as they already were with the back office at another path, so on an open site a deferred part
  there is the workspace's rather than Main's. A form sent there is still a real entry. On a
  workspace's own address a stranger is refused them, as its pages. No migration.

- **A workspace started from another site's Main in one command (732).** `crombolo workspace open
  <name> --from <site> --yes` brings the changes merged on that site that this one lacks, as
  `workspace pull --from` does, then opens the workspace here and an empty one of the same name
  there, open to work in, and links the two: `workspace push` then needs no `--to`. A name taken
  at either site, no right to stage changes there, or a site there that does not list
  `workspace-links` refuses it before anything is brought. A change that meets a conflict here
  stops it (exit code 22), naming the workspace that holds it, and nothing is opened. Without
  `--yes` it says what would be brought. `-o json` adds `from`, `changes`, `applied`, `workspace`,
  `conflicts`, `linked` and `partner`, the key of the one there. `workspace open` without `--from`
  is as before. A `workspace pull --from` that is refused by either site on the way now fails with
  that site's words, saying how many changes were brought, rather than ending as a conflict with
  none named. No migration.

- **Someone who opened a preview link can leave the preview (757).** While the link lasts, every
  page has a small label at the bottom left, "Preview", or "Preview of Spring" from a link into a
  workspace, with *Exit preview*. It ends the preview at once, destroys the visit's temporary
  records, and goes to the same page on the live site, or to the home page where that has none. It needs
  no script, and is in no page of the live site, no cached page, and not in an editor's own
  preview. *Exit preview* in the back office now ends a used link into a workspace as well as one
  into Main. The address `/crombolo/preview/exit` is Crombolo's. No migration. *Upgrade notes:*
  nothing to do.

- **An import's check says every item whose name is taken.** Of several media or Library items in one
  folder that each met another of their name, only the first was listed, by `site check` and before
  an import.

- **`crombolo workspace address` gives an address that opens.** In a site's folder it answered
  `http://localhost/…`, with no port. It is now at the site's application address, or, with none
  set, at the port `crombolo start` took on this machine. With the site not running it gives the
  address it will have, and warns that nothing serves it yet. A hosted site's address was right,
  and is unchanged. No migration.

- **`interceptable` takes a stand-in that answers a promise without being told the type.** The types
  refused a `whenIntercepted` that answered one, as `scratch.put` and `scratch.get` do, unless the
  call said `interceptable<Promise<…>>(…)`. The type is now the operation's alone. Code that says
  it still compiles. No migration.

- **The code editor knows what an action imports.** In the back office,
  `@crombolo/crombolo/routes`, `/server`, `/client` and `/testing` were underlined as not found.
  They are now served to the editor, so an action's context, `Outcome` and `ok` are completed and
  checked. It adds 43 KB to the 1.6 MB of types the editor fetches when they change. No migration.

- **A write refused from the command line no longer says it was made first.** `crombolo content
  new … --publish` with a required value missing printed `made  /Profile` before failing with
  "Nothing was changed", which was the truth: no page was kept. `content new`, `update`, `block`,
  `menu` and a Library element's `copy` now say what they did once it is done. No migration.

- **Off the live site, a checkout makes a temporary order in place of the shop's (738).** On a
  workspace's site, in its preview and in Main's preview, every checkout address a cart gives
  (`cart().checkoutUrl`, an island's cart, the Delivery API's `commerce/cart`) is Crombolo's own.
  Following it makes an order from the cart in the visit's scratch store, empties the cart, and
  shows it: the items, the subtotal, the discount codes and what they took off, and the total.
  Nothing is paid and the shop is not told. An item sold out since it was added refuses the
  checkout, naming it. The page is drawn by a site's
  `components/content-types/commerceCart/temporaryOrder.tsx`, which `crombolo components new
  commerceCart/temporaryOrder` writes, or by Crombolo's plain page. The order is on the card, on
  the *Temporary records* tab under *Orders* and in `crombolo workspace records --kind order`,
  and goes with the visit. On the live site a checkout is the shop's, as before. A site with no
  shop is unchanged. No migration. *Upgrade notes:* nothing to do. A test that followed a
  workspace's or a preview's cart to the shop's checkout now reaches the temporary order.

- **A preview link into Main is a preview to the site's code (738).** A browser that used one was
  the live site to `interceptable` (725, 726), so an action posted from the draft it opened was
  performed. It now intercepts, on every page that browser opens, until the link's 30 minutes are
  over or *Exit preview*, which ends it too; middleware's `context.preview` is `true` there. A
  link into a workspace is as it was. A form on a not-found or error page posts from where that
  page was drawn too: in a preview, the back office's included, it was the live site's. *Upgrade note:* whoever opened a link and then wants the
  live site in the same browser presses *Exit preview* on any of its pages (757, above).

- **`@crombolo/delivery-client` says an app is previewing on cart changes too (738),** as it did on
  reads, and the Delivery API takes a preview token for a cart as it does for a page. A preview
  whose token has run out is refused a cart, with a 401, as it is a page.

- **A tester follows a journey of several posts off the live site (733).** On a workspace's site,
  in its preview and in Main's preview, a member a wrapped action registered signs in with the
  site's own form, for that visit alone: `member` is them in pages and actions, members-only
  pages open, and the session ends with the visit's store. Their password reset works too: the
  e-mail is not sent, and "Intercepted, not performed" offers *See the email*, which opens it
  beside the page with its links working. `whenIntercepted` is handed the visit's `scratch`, with
  `put`, `get` and `list` by a kind of your own, uploads included; those records are on the
  *Temporary records* tab and in `crombolo workspace records --kind <kind>`. An update or a delete
  of a temporary record from an action that is not wrapped changes it in the store, and a page, a
  member or a job that would refer to one is refused, naming it. The card has its Close at the
  top. No migration. *Upgrade notes:* nothing to do. On a workspace's own host,
  `/umbraco/members/` now answers only those let into the workspace, as its pages do. A
  custom e-mail port may say its sender as `from`, for the card to show.

- **What each action has intercepted is shown, and one can be tried (728).** Actions, in
  Components, now lists every action rather than every module: what uses it, what it has
  intercepted off the live site ("Site and cart" for one wrapped whole, each operation by what it
  does, or "Nothing"), and whether its rule is the default or its own. A module's panel says the
  same of its actions, and the tree marks a module with something intercepted. It is read from the
  action's code and what it imports. `crombolo components list --actions` prints the same
  columns, with `-o json`. In a site's tests, `intercept(action, form)` from the new
  `@crombolo/crombolo/testing` runs an action as anywhere but the live site would and answers its
  result, what was intercepted and its scratch store, which the next call can run against
  (`{ scratch }`), signed in as a member of it (`{ member }`); `crombolo components intercept
  <action> field=value` does it from the command line, with `--scratch <file>`, `--member
  <e-mail>` and `-o json`. Neither stores or sends what is wrapped, or anything written through
  `site()`; an action with nothing intercepted is refused by the command. No migration.

- **A workspace is linked to its copy on another site (730).** The first `crombolo workspace push
  <name> --to <site>`, or `pull <name> --from <site>`, links the two workspaces, and every one
  after updates the one at the other end with what changed since the two last agreed, rather than
  opening another. A linked workspace's `push` and `pull` need no `--to` or `--from`; either end may be
  renamed. `push --to` another site sends it a copy that is not linked, leaving the link as it was,
  and `pull --from` another is refused. It works however the workspace there stands,
  locked or opened to work in. What both ends changed differently is a conflict in the workspace it
  arrived at, named for the other site: in its merge view, and as `linked:<item>` in `workspace
  conflicts` and `resolve`. A workspace waiting for approval there takes nothing, and the push names
  who sent it, with the `workspace withdraw` command where that is you (exit code 6). Once either end
  is merged or discarded, the next push or pull says so and the link ends; a push after that is never
  skipped as held. A workspace's page shows "Linked to", with how many changes each side has that the
  other lacks, what the other side has being as of the last push or pull; `workspace list` and
  `status` ask the other site, with `linked` in `-o json`. A push now carries where a page was moved
  to. The remote lists `workspace-links`; a site without it takes a push as before, unlinked.
  Migration 157, `AddLinkedWorkspaces`.

- **A copy of a site holds the changes its source holds (731).** A site export lists the key of
  every change its site holds in a new `changes.json`, anonymised or sealed alike, and its import
  holds them, however the copy is made: `crombolo pull --from`, into an empty folder or over a
  site, `start --from`, `site import`, or a push. So `crombolo workspace pull --from <source>` on
  a fresh copy brings only what was merged there since, and says "Nothing to bring" when there is
  none. `site export` says how many it holds (`changes` in `-o json`); `site import`, `start
  --from` and `pull --from` into a folder say "changes  holds the N change(s) …", or "changes  not
  known" for a file from an earlier release, which imports as before (`bundle.changes` and
  `changes` in `-o json`, `null` then). An import a workflow sends for approval holds them at its
  merge. Reverting the copy takes away what it brought. No migration.

  *Upgrade note:* a copy taken before this release holds none of its source's changes, and
  `workspace pull --from` the source offers them all and stops at the first older one as a
  conflict. Take a fresh copy with this release's `crombolo pull --from`; nothing brings an
  earlier copy level.

- **The rule for where to intercept can be replaced (727).** `interceptIn`, a function told
  `preview`, `workspace`, `workspaceKey` and `workflows` (the aliases of the workflows covering
  the workspace; in Main none of the last three) and answering `true` to intercept, can be given
  to one operation (`interceptable(does, run, { interceptIn })`), to a whole action
  (`interceptable(action, { interceptIn })`) and for the site, as a top-level `interceptIn` in
  `crombolo.config.ts`; the nearest wins, and the default still intercepts everywhere but the
  live site. A rule is asked on the live site too: an operation it intercepts there is a
  warning in the log each time, the visitor answered as if it had been performed and shown
  nothing. A rule that throws or answers anything but true or false intercepts and is logged.
  At a start, at each new generation of the views and in `crombolo components check`, the
  config's rule and each action's are asked as the live site would ask them, and one that would
  intercept is a warning naming it; `crombolo status` names them too, with `interceptOnLive`
  in `-o json`. No migration. Upgrade notes: nothing to do; a site that sets no rule is
  unchanged.

- **A workspace's page lists the temporary records a tester's visit made (734).** Under a
  workspace's details, its page has two tabs, *Changes*, as before with *Undo change*, and
  *Temporary records*, each with its count; the address holds the tab. *Temporary records*
  lists the members and pages the signed-in person's own visits to the workspace's site kept in
  the scratch store, each by its name and kind, with a toggle per kind and its count, and
  *Clear*, which asks first, destroys them. Nobody else's are listed, an administrator's view
  included, and a link holder's are on no page. `crombolo workspace records <name>` lists them,
  `--kind member|page` one kind, `--clear` destroys them, `-o json`; for MCP clients it is
  marked destructive. Migration 156,
  `AddScratchRecordPeople`.

- **An action wrapped whole writes to a scratch store off the live site (726).**
  `interceptable(action)` from `@crombolo/crombolo/server` wraps a whole action, which stays an
  action by its export. On the live site it is unchanged. On a workspace's site, in its preview
  and in Main's preview, what it writes through `site()`, pages, members and jobs, is kept in a
  store of the tester's visit's own, never in the live tables or the workspace: each write is
  checked as the real one is and listed under "Intercepted, not performed", a later post of the
  same visit reads it back by key, and that visit alone sees the page changed, made or taken
  down at its address; lists, navigation, counts, search and named queries answer the live
  site's. The cart still changes, and the site's own tables are written. The visit is a signed
  session cookie, `crombolo-scratch`; its store ends an hour after its last request, at Exit
  preview, and at its workspace's merge or discard. `site().members.register({ email, name,
  password? })` is new, everywhere. Migration 155, `AddScratchRecords`: the `scratch_record`
  table. No new command.

- **A pushed workspace keeps its name, and can land open to work in (729).** `crombolo workspace
  push <name> --to <site>` opens a workspace there under the workspace's own name, and any staged
  change opens one under the change's own name: the "Change:" prefix has gone. A name an open
  workspace there already has is refused and nothing is sent, pointing at the new `crombolo
  workspace rename <name> <new-name>`, which renames a workspace as its owner does in the back
  office. Renaming, there or in the back office, now refuses a name another open workspace has.
  `push --editable` lands it open to work in, for someone holding *Apply changes* (and *Install
  code* for code); without it, it lands locked as before. Without `--yes` the push says the name
  it would have and whether it would land open. The remote's `changes` route answers `name` and
  `nameTaken`, takes `editable=true`, and its discovery lists `changes-named`. No migration.

- **An operation wrapped in `interceptable` happens only on the live site (725).**
  `interceptable(does, run, { shows, whenIntercepted })` from `@crombolo/crombolo/server` wraps
  one operation of a site's own, an email or a payment: on the live site it runs, and on a
  workspace's site, in its preview and in Main's preview it does not, answering
  `whenIntercepted({ preview, workspace })` instead, which the types require where the answer is
  read. Where it is comes from the request, so a helper wrapped once is safe in every action,
  route handler, middleware, template and content event handler that calls it. A page whose
  template intercepted something lists it in the page and is never kept or shared. A job queued
  by such a post carries its `preview` and `workspace`, and intercepts what it wraps as the post
  would have; one queued on the live site, by a schedule or by nothing, performs. The page a post
  returns to lists each operation under "Intercepted, not performed", with what it `shows`, to whoever
  posted and once, carried in a signed cookie for a minute and never stored; an island's call is
  answered with the list beside its result. Each is one info line in the `crombolo.intercepted`
  log, never with what it `shows`. **Main's preview changes for code that wraps:** a form tried
  in Main's preview of a draft no longer sends what its action wraps, where before it ran for
  real, and a template that wraps an operation no longer performs it there. An action that wraps
  nothing is untouched everywhere. Migration 154. No new command.

- **A post is run by the workspace whose page drew the form (724).** A form on a workspace's
  site, or in its preview, now posts to the workspace's own action, run where its templates are
  drawn: in its own process, or as Main's where it changed no component. Every action form a
  workspace or a preview draws carries a signed hidden field, `__place`, and an island's action
  carries it too, saying where it was drawn; the post is run there, never chosen by a cookie, so
  a live page's form posted from a browser holding a workspace's cookie still runs Main's
  action. A field that does not verify, or that names a workspace the browser was not let into,
  is refused. An action's context now has `preview` and `workspace`. Pages a workspace's action
  makes, changes, publishes or deletes through `site().content` are the workspace's changes,
  made as the `content.actAs` user and audited "Through action <id>"; a workspace waiting for
  approval or holding a staged change refuses them in its own words. Members, jobs, the shop,
  the cart and the site's tables stay Main's, for real. Anyone let into the workspace's site or
  preview may post, and each post is audited as `ActionPosted` on the workspace, a link's holder
  as the link. A workspace that is stopped for the site's memory, ends on its own or runs over
  its time answers 503 naming itself, and never falls back to Main's action. Main's preview now
  shows what an action answered, and its forms tell the action `preview: true`. No migration;
  nothing for an operator to do. A draft action that does something real, an email or a
  payment, does it from a workspace's site too: stories 725 and 726 let a developer have it
  intercepted.

- **A workspace's actions merge with it (723).** An action a workspace changed, made or removed
  is now merged with the rest of its changes, by line as any other component, a conflict
  settled in the conflict view; one Main changed and the workspace did not is left as Main has
  it. The merge's preview lists them first under Actions, "Anyone can send to these from the
  site.", as a staged change's are. The merge is refused, naming the file, where Main's actions
  would not load after it: a module that does not compile, an export that is not a function,
  two modules on one id, or a template still importing an action the workspace removed. The
  diff, the Inbox's comparison, the change a workspace is exported as and that change staged on
  another site carry them. Merging one needs the Code permission; a workflow covering *Types
  and code* sends a workspace of actions for approval, one covering only pages lets them ride
  along, and *Save without approval* carries them. `crombolo workspace merge` (with `--dry-run`)
  and `workspace push` print a workspace's actions as `action` lines, as `workspace diff` does,
  and staging a change (`PUT changes?stage=true`) answers its `actions`. The note "…is not
  merged: actions are changed in Main." is gone. *Merge into Main*, in the bar and on the
  Workspaces page, now counts a workspace's files with its pages, so a workspace holding only an
  action or a template is no longer shown as having nothing to merge. No migration.

- **A workspace holds its own copy of the site's actions (722).** A workspace now copies
  `components/actions/` as it opens. In it the Actions row lists the workspace's modules, made,
  opened, saved, renamed and deleted there as a template is: with the Code permission, never while
  code is locked, compiled first and audited. One the workspace has not changed follows Main's, as
  its types do; one it changed keeps its own and is marked *Changed in Main* when Main moves on,
  with *Update from Main*, *Undo change*, *Copy to another workspace*, the diff and the conflict
  view as for any other file. Folders of actions are made in Main. A workflow covering *Types and
  code* covers a workspace's actions. Its preview renders with its own modules; a post from its
  site runs its own (724). The greyed row and
  "Actions are changed in Main." are gone. `crombolo components new actions/<name> --workspace
  <name>` writes one into a workspace. Migration 153.

- **A preview from a workspace shows the workspace's draft (721).** *Save and preview*, and every
  preview opened in a workspace, shows the workspace's draft of each page reached from it, with
  its templates, views and stylesheets; a page it has not changed shows Main's draft. 716's *Save
  and preview* into a new or chosen workspace opens that workspace's draft. A preview in Main is
  unchanged. Only those who may open the workspace see its preview, and once it is merged or
  discarded the preview answers as a page that is gone. A preview link asked for with a
  `workspace` now shows the workspace's draft on the site's own address instead of opening the
  page on the workspace's site. The workspace's site still shows what would go live. A new
  cookie, `crombolo_preview_workspace`, sits beside `UMB_PREVIEW`. No migration, no new command.

- **A covered page says on its buttons that it saves to a workspace (716).** On a page a workflow
  covers, open in Main, *Save* and *Save and preview* each hold **Save as new workspace** and
  **Save into workspace**, so the *New workspace* dialog no longer follows a button that promised
  something else. *Save into workspace* lists the workspaces the person may change, and refuses
  one already changing the page, with **Open it there**. An administrator keeps a plain *Save*,
  which keeps the draft in Main, publishing nothing, recorded in the audit log as *Saved as a
  draft in Main, which "<workflow>" covers*. **Publish without approval**, with *Schedule
  publish*, *Publish with descendants* and *Unpublish* in its menu, takes the place of *Save and
  publish* only for those who may use it; nobody else sees a publish button. Where Main takes
  changes only by a merge, *Save* holds the two choices for everyone. The command line is
  unchanged: `--workspace <name>` makes or uses the workspace. No migration.

- **Media, Library items and kinds say on their buttons that they save to a workspace (720).**
  Media, a Library item, and the types, code and settings a workflow covers by kind, open in
  Main, have the same *Save* as a covered page: **Save as new workspace** and **Save into
  workspace**, a workspace already changing the item refused. An administrator keeps a plain
  *Save* on a Library item, keeping its draft in Main, with **Publish without approval** in
  place of *Save and publish*; on media, types and code and settings, whose save is live, an
  administrator has **Save without approval** instead, asking a reason and recorded as `Without
  approval`. The server refuses a draft kept in Main on anything with no draft. The command line
  is unchanged. No migration.

- **A page is no longer sent for approval on its own, and what was left of that is gone (692).**
  A page's Workflow tab, the per-page items in the Inbox, and the routes and commands that took a
  page's request are removed. A page's Info tab shows the workflow covering it instead: its stages
  and who approves each, and **Edit this workflow** for whoever may change workflows.
  `crombolo approvals approve|send-back|withdraw` take a workspace only, and `--comment` is refused,
  naming `--note`. `crombolo approvals list` and the remote protocol's `approvals` list workspaces
  only: `items` is gone from their JSON. `approvals/pages/…` on the remote protocol, and the page
  and request routes of the back office's approvals API, answer `404`. A workflow's `onEdit` is no
  longer read or written; a file still carrying it is accepted, and its version does not change.
  `crombolo workflows update --on-edit` is refused. The e-mail to administrators about a page's
  request left with nobody to approve it went with them, and `Crombolo.ApprovalStalled` is raised
  by nothing. `crombolo upgrade check` names each page's request still open, with where it waits
  (`perPageRequests`, each with `stages`), and exits 21 while any is, whether workflows are on or
  off.

- **A page's History shows its merges, and its Info tab lists no changes (714).** A workspace merged
  into a page is one entry in its History tab: its name, who merged it, who sent it, and when it goes
  live. Choosing it shows every field before and after, and the comments it kept. A version opens
  compared with the one before it; the draft and any other can be chosen. The list has five
  entries a page, and the restore buttons are in the bar at the foot, in place of the saving ones.
  *Changes* is gone from the Info tab. `crombolo content history` names each version's merge, who
  merged it and who sent it, with `--profile` too; its JSON gains `merges`, and `merge` and `before`
  on a version, left out by a site from an earlier release. No migration.
- **An action is made from the Components tree (713).** The Actions row has the "…" menu and "+"
  Forms' has, on a site with no actions yet too: **New action**, **New folder…**, and on a folder
  or a module **Rename…** and **Delete**, naming the templates and components that use it first.
  Clicking the row selects it and opens the list of modules. A new action starts as a working one
  and is written when it is saved; a name an action cannot have, or one taken, is refused, through
  the components' file API too. Each needs the Code permission, in Main, never while
  `CROMBOLO_CODE=locked`. `crombolo components new actions/<name>` writes the same starter, a
  `.ts` file, in place of a component's; its output gains `action`. No migration.
- **A workspace's pages reach the site's services (717).** In a workspace that changed a template
  or a component, any page calling `site()` or `cart()` failed with "site() has no site services in
  this render.", and media picked on a page was missing. Both now show what Main's page would, as
  the same visitor. The checks of a workspace's pages, which failed such pages whether or not a view
  had changed, have the services too. No migration.
- **A site short of memory gives up what can wait, and says so (699).** Where a container limits its
  memory, or `CROMBOLO_MEMORY_LIMIT_MB` says what it may have, a site past 90% of it pauses previews
  of workspaces with changed templates and the background jobs that can wait (search indexing,
  clean-up, translation services), until it has been under 80% for a minute. Pages are still served,
  edits saved, and scheduled publishing, approvals and form handlers run. Still short five minutes
  later, a site with `CROMBOLO_SUPERVISED=true` restarts itself, at most once an hour and never when
  it was short from its start. Administrators see a banner; `/health` gains `degraded` and `memory`
  and stays 200; `crombolo status` gains `memory`; Health Check has a **Memory** check; and there are
  four webhook events, `Crombolo.MemoryShort`, `MemoryRecovered`, `MemoryRestart` and
  `MemoryRestartHeld`. **Set `CROMBOLO_SUPERVISED=true` where something starts the site again when it
  exits**, whatever its exit code: it leaves with 75. **In a container with a memory limit,
  `CROMBOLO_WORKSPACE_PROCESSES` now defaults to what half of it has room for** (1 on 512 MB, 10 from
  4 GB), and `CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB` to its share; a value of your own wins. With no
  limit known nothing changes. *When a site is short of memory*, in `docs/operations.md`. No
  migration.
- **A workspace's pages show all that Main's do (719).** In a workspace that changed a template or a
  component, a form picked on a page was missing, a shop product's own address was not found, the
  result of a form's action was not shown, and a "not found" or error page was not told the status
  or the message. All four now show as in Main. A not-found page chosen in the back office may also
  use `site()` and `search()`, in Main too. No migration.
- **A site runs within 512 MB (698).** 512 MB with no swap is now the smallest instance a site must
  run in, with everything it starts, and every release is tested in a container of that size: a
  site of 1,000 pages and 200 media items started, served, worked on in a workspace, imported again
  and shown from a changed workspace. Two changes make it fit: the process `crombolo start`
  supervises the server from takes about 20 MB rather than 100, and on an instance of 1 GB or less
  the server's heap is sized for half of the instance's memory rather than for the machine's
  (`BUN_JSC_forceRAMSize` chooses another). *The memory a site needs*, in `docs/operations.md`, has
  the figures. No migration.
- **`crombolo restart` fits a small instance (718).** A restart ran two servers at once for a moment,
  and a used 512 MB site has no room for both. On 1 GB or less the old server now finishes what it
  has in hand and stops before the new one starts, so the site is down for about two seconds. The
  same goes for `--profile` and SIGHUP. If the new server does not start, `crombolo start` exits,
  and the command says that the site is stopped and why. Larger instances restart as before, with
  no outage. No migration.

### Security

- **A return address written with dots no longer leaves the site.** `/.//other.example`, given as
  where to go after signing in, was read as a path on the site and sent a browser to the other host.
  It is now refused, as `//other.example` is. Found building 757, whose way out checks its address
  the same way.

- **A sensitive answer is held back from search, and once its form or field is gone (758).** Two
  ways round *See sensitive answers*, each open to someone with a back-office account that may read
  form entries and not see sensitive answers:
  - The entries' search matched sensitive answers too. The answer read *Withheld*, but the entry
    being found said that a guess at it was right. Since 0.5.0; since 0.96.0 in a site showing its
    live site's entries. A search now passes over what its reader may not see, in the entries and
    in the total.
  - A sensitive answer was shown once its form was deleted, or its field was taken out of the
    form. Since 0.5.0. Every answer whose form or field is gone now reads *Withheld* to someone
    without the permission, in the Inbox, `crombolo forms entries`, `crombolo inbox` and to an
    agent over MCP.

  Four narrower ones are closed with them. A sensitive field's file could be read at its address by
  someone who may read entries and knew that address (since 0.96.0). Someone who may review entries
  could tell whether a sensitive answer was a given one by deleting by it, a dry run included
  (since 0.87.0): `crombolo forms entries delete --where` on such a field, or one that is gone, now
  needs *See sensitive answers*. The audit log named a sensitive file that another site added to
  its Media (since 0.96.0). A *Send email* handler run as an entry is approved sent an answer to a
  field taken out of the form since (since 0.17.0): it is left out unless the handler includes
  sensitive answers. An extension reading entries as itself is held to the same. With the permission
  nothing changes. No migration.

  *Upgrade notes:* upgrade the site that holds the entries: a live site on an older release still
  answers another site's search as before. Give *See sensitive answers* to whoever reads the
  entries of deleted forms, or deletes entries by a sensitive field. Audit entries already written
  keep the file names they have.

- **A page is found by its name in the default language, then in any other.** A page saved in the back
  office in several languages could be known by whichever it sent first, so `crombolo content update
  /Home` and `crombolo translation status /Home` answered that there was only "Startseite". Pages saved
  before are found too, with nothing to do.
- **`crombolo types new member-type <alias> --at-root`** allows the type at the root, as `types update`
  does; the flag was ignored for member and media types.
- **`crombolo workflows update` and `workflows stage update`** no longer list `output text` among what
  they changed.
- **The languages screen says "A Crombolo site"**, not "An".
- **The workflow designer names the stages to connect** where more than one comes first; it said to
  add a stage.

### Migrations

- 152 `RemoveRequestsForOnePage` (story 692): every page's own request is deleted, with its
  stages and history; a workspace's are left as they were. It refuses while one is still open,
  naming each, its page and where it waits.
- 153 `GiveWorkspacesMainsActions` (story 722): every open workspace holding no staged change is
  given Main's action modules from the site's list, in place of any copy it held from before
  story 645, changed or not. One whose site keeps no list follows Main's on its next request.
- 154 `AddJobPlaces` (story 725): each job gains `preview` and `workspace`, where the post that
  queued it was made. A job already queued has neither, and performs what it wraps.
- 155 `AddScratchRecords` (story 726): the `scratch_record` table, the scratch store, empty.
- 156 `AddScratchRecordPeople` (story 734): each scratch record gains `person`, the back-office
  person whose post kept it. A record kept before it has none, and is on no workspace's page.
- 157 `AddLinkedWorkspaces` (story 730): the `linked_workspace` table, empty. A workspace pushed
  before it is linked to nothing.

### Upgrade notes

- **Finish every page's request before upgrading (story 692).** On the release before, approve,
  send back or withdraw each page's request still waiting or waiting for its time; `crombolo
  upgrade check` names them. The upgrade refuses to start while one is open. Decided requests are
  deleted with their notes; the audit log keeps who sent and decided each, and when.
- Scripts reading `items` from `crombolo approvals list -o json` or the remote `approvals` list
  read `workspaces`; those passing `--comment` pass `--note`, and those passing `--on-edit` drop it.
- **A change to an action hidden in a workspace goes (story 722).** A workspace opened before
  story 645 may hold a change to an action that was hidden and never merged; the upgrade replaces
  it with Main's. Copy any such change out before upgrading: the workspace's files
  (`GET <back office>/crombolo/api/workspaces/{key}/files`) list it.
- **Look for pages of one name (story 739).** `crombolo upgrade check` lists the pages a site has
  beside another of the same name. Nothing is renamed by the upgrade: rename one of each pair.
- **Pushing a workspace needs the site there upgraded too (story 729).** `workspace push` is
  refused, before anything is sent, by a site that does not list `changes-named`. Scripts that
  find a pushed workspace by "Change: <name>" find it by its own name. Two open workspaces with
  the same name keep them; only a rename or a staging is refused.
- **A workspace pushed before the upgrade is not linked (story 730).** Its next push needs `--to`
  and opens a new workspace there, so merge or discard the one pushed before first.
- **Code that wraps an operation in `interceptable` stops performing it in Main's preview
  (story 725).** Nothing to do for code that wraps nothing. Where an editor counted on a post
  from the preview being sent for real, or on a template's wrapped operation running there, it
  is now listed on the page instead.

## v0.107.0 — 2026-12-21

Tried beside 0.106.0.

- **A site's own choice on a merge (702).** `crombolo.config.ts` declares `mergeChoices` as an
  extension does (696): each a key, a label, two or more options and a default. Each is asked
  as `site.<key>`, after the extensions' choices, wherever theirs are: the merge, *Send for
  approval*, the Inbox, an import's staged workspace and `--choice site.<key>=<option>`, and is
  recorded on the change, `Crombolo.WorkspaceMerged` and the audit log. A bad declaration stops
  the server, naming why, as does an installed extension whose id is `site` while the config
  declares any. No migration.
- **A merge choice's default can follow who merges (704).** A choice, an extension's or the
  site's, may give `defaults`: user group aliases mapped to its options, such as editors to
  *Wait for the next release* and publishers to *Publish now*. Whoever merges starts at, and
  records when they leave it out, the option of the first of their groups listed, otherwise
  `default`. A workspace sent for approval keeps its sender's, taken at the send, whoever
  approves it last. An option not the choice's own stops the server, naming it; a group the site
  does not have is skipped, and named in the start-up log and by `crombolo status`, under its
  new warnings. No migration.
- **Publishing to a merge-only Main in one step (703).** Where Main takes changes only by a
  merge, publishing a page no workflow covers, which you could publish directly, goes straight
  to Main: it is saved and published in a workspace named after the page and merged at once, by
  you, and the tab stays in Main. With one merge choice declared the button is split, its menu
  the choice's options and its main click your default; with none it reads *Publish to Main*.
  *Save* alone, a covered page, one you may not publish and more than one choice still open the
  prompt, now titled *New workspace* with an info box giving the reason. A merge that fails
  leaves the change in its workspace and switches there, saying why. On the command line,
  `crombolo content publish <page> --merge` and `content update … --merge`, with `--choice`, do
  the same; refused, writing nothing, where a workflow covers the page or you may not merge it,
  and ignored, as `site import --merge` is, on a site whose Main is not merge-only.
  No migration.
- **A webhook belongs to the environment it is on (708).** Every webhook is kept in its
  environment's database, and nothing the CMS moves between copies of a site carries one: a
  push, a pull, a replace, a site or schema export or import, a workspace and a change each
  leave the target's webhooks as they were. No workspace holds a webhook, and neither a
  merge-only Main nor a workflow holds back making, changing or deleting one; `--workspace` on
  `crombolo webhooks` is gone. A header given as `env:NAME` is kept as the reference and read
  when a delivery is sent, so it needs no `CROMBOLO_SECRET_KEY`; a typed-in header still does,
  and without it is refused, naming the setting. The *Where it's kept* panel and
  `webhook()` in schema files are gone (`webhook()` stays exported, deprecated and doing
  nothing, so an old file still type-checks). `crombolo webhooks list|show|new|update|remove`
  work on the running site, locally or through `--profile`; a secret comes from stdin
  (`--secret-header`) or a variable (`--secret-env`), never an argument, and `--payload
  crombolo` asks for Crombolo's payload. The Next.js template's `dev.ts` makes its revalidate
  webhook once the CMS answers, in place of `schema/webhooks/nextRevalidate.ts`.
  Migration 151.
- **Analytics on a front end built apart (626).** A Next.js or single-page front end counts visits
  with the tool set up in Settings, Analytics. The Delivery API's new `GET analytics` answers the
  tool, its public ID, Crombolo's script on the CMS and consent, for the website `Start-Item`
  names, under the API's own access, and never a key. `<Analytics crombolo={crombolo} />` from
  `@crombolo/next-integration/components` places it in a root layout, and `placeAnalytics()` and
  `countPage()` from `@crombolo/delivery-client` in a single-page app; both Harbourstone examples
  use them, and a site made from either with `crombolo init` names Plausible as its tool in its
  `crombolo.config.ts`. Pages are now counted one way everywhere: the script turns the tool's own page counting
  off (Plausible loads `script.manual.js`) and counts on load and on each
  `crombolo.analytics.page()`. A front end with a content security policy allows the CMS's address
  in `script-src`. No migration.

### Migrations

- 151 `KeepWebhooksInTheDatabase` (story 708): `payload` and `header_references` on `webhook`,
  an open workspace's copy of each file in `schema/webhooks/` taken out (`crombolo upgrade
  check` names each workspace first), and word left for the server to move each
  `schema/webhooks/*.ts` into the database as it starts.

### Upgrade notes

- **Webhooks in `schema/webhooks/` move into the database (story 708).** On each environment
  the upgrade moves each file into its database as it is: its key, events, content types,
  workflows, payload and `env:` headers; one whose key the database already has is left as the
  database has it. Then delete `schema/webhooks/` from the repository: a file left there is not
  read, and `crombolo status`, `crombolo upgrade check` and the start-up log name it until it
  goes. Upgrade each environment before the files are deleted, so each takes them in. From
  then on a webhook made on one environment stays there: a site that relied on a push, pull or
  replace to bring webhooks across makes them on each environment, in Settings → Webhooks or
  with `crombolo webhooks new`.
- Scripts that ran `crombolo webhooks new|update|remove --workspace` drop `--workspace`, and
  those that gave a secret header as `NAME=value` give it with `--secret-header` or
  `--secret-env`.

### Fixed

- On Postgres, deleting a page for good or discarding a workspace while search was
  catching up could fail with a database error. The search indexer now steps
  around a page that is being deleted (701).
- On Postgres, two approvals given at the same moment on a workflow whose stages branch
  could leave a request waiting on a stage nobody could approve, and a workspace's last two
  approvals could merge it twice or not at all. Each decision now waits its turn (705). A
  workspace whose workflows had all approved but whose merge never finished can now be
  merged by an administrator with Publish without approval. No migration.
- A staged import, on a site whose Main takes changes only by a merge, opened two sets of
  database connections where an unstaged one opened one, so two imports at once could be refused
  by a host that caps a site's connections. It now opens one (707): `contentImport` borrows its
  stager's server. A host that already has a server passes it to both, and it is left open:
  `contentImport(config, { ...input, server, stage: importStager(config, { server }).stage })`.
  No migration.
- A change bringing a new page type that allows pages of its own kind under it, with pages of
  that type nested under each other, was refused at its merge, once for each nested page:
  *"A": "T" isn't allowed under "P".* Such a page is now placed as the type the change brings,
  so the whole section arrives in one go: merged from a workspace, staged from an import,
  taken from another copy of the site or imported from a site file. A site file staged into a
  workspace now makes a page's parent before it, and puts the pages it makes in the file's order. A page brought under a
  parent whose type doesn't allow it is still refused in the same words, and pages already
  under a type a change narrows stay where they are (709). No migration.
- A site file whose content is sealed with a passphrase, imported with its passphrase into a
  site whose Main takes changes only by a merge, was refused: *Its content is sealed: export it
  with its content open.* It is now staged into a workspace, and merged, as an open file is,
  its media files arriving opened (710). A wrong or missing passphrase is refused in the same
  words as before, with nothing staged, and the passphrase is kept nowhere: not in the
  workspace, its change, the audit log or the log. No migration.
- A front end previewing a workspace through Crombolo's own Delivery API address,
  `/crombolo/delivery/api`, as `@crombolo/delivery-client` and `@crombolo/next-integration` call
  it, showed Main's pages, settings, dictionary and analytics, where Umbraco's address on the
  same workspace host showed the workspace's. Both addresses now answer a workspace's site
  alike: on its host, and with its link, header or cookie, to a member or a link's holder,
  never kept or indexed (711). Main's host and the back office are as they were. No migration.
- On Next.js 15, the Harbourstone front end's shop, search and contact pages answered 500, to a
  visit as to a prefetch: a page built ahead may not read the request there. Their per-visit
  parts, the shop's listings as the address chooses, the search's results and the contact form,
  are now asked for in the browser from the app's own routes, `/api/shop`, `/api/search` and
  `/api/enquiry-form`, so the pages stay built ahead on Next.js 15 and 16 alike and look as they
  did (712). A Next.js app of your own that reads the request in a page under
  `generateStaticParams` does the same on 15. The Next.js smoke now fails on any 500 the browser
  is answered and on any `DYNAMIC_SERVER_USAGE` the app logs. No migration.

## v0.106.0 — 2026-12-20

Tried beside 0.105.0.

- **Where a workspace's approvals stand (697).** Whoever works in a workspace sent for approval
  sees, while it waits and once it is sent back, each covering workflow's stages drawn as its
  graph: approved stages green with who approved and when, the stage waiting now amber with how
  many have approved, stages still to come dashed with what they wait for. Below it, the items
  the workflow covers with a column per stage: accepted or rejected with who and when, passed,
  not yet, or still to come; a rejected item shows the approver's note and, once sent back,
  *Undo change*. Then what no workflow covers. `crombolo workspace status` shows the same, and
  `-o json` has it as `approvals`. Nobody outside the workspace, its approvers and administrators
  reads it. A workspace sent through a branching workflow is now tested end to end on both
  databases.
- **Analytics, Plausible first (602).** A site names its analytics tools in `crombolo.config.ts`
  as `analytics: { tools: [plausible({ key: process.env.PLAUSIBLE_API_KEY })] }`, from the new
  `@crombolo/plausible` package. Settings, Analytics has two tabs: *Connections*, a section for
  each tool with its IDs (the site in Plausible), the environment variable its key comes from
  marked set, refused or *Not set*, and Save and Check; and *Counting*, the connected tool that
  counts visits for every website, when it starts, and with several websites a checkbox to leave
  one out. Every published page then carries a small script from the site's own address, with no
  template changed, that loads the tool only once the site's cookie banner calls
  `crombolo.analytics.allow()`, or at once with `consent: 'always'`; none in a preview or a
  workspace's site, nor on a website left out. Each page has an Analytics tab: views and visitors
  for 7, 30 or 90 days against the period before, a chart by day, where visitors came from and
  their devices, for each language apart or together, its earlier addresses included. Insights
  lists the top pages, leaving out those a person may not open. A tool's key is read only from the
  environment: never typed in the back office, given to a command or kept. Figures are kept 15
  minutes. `crombolo analytics show`, `set`, `clear`, `check`, `count`, `leave-out`, `put-back`,
  `page` and `top`.
- Settings marks each card whose feature needs a secret that is not set, with the reason, as E-mail
  was marked already: Search ("Search needs an API key"), Commerce ("Commerce needs an access
  token"), Analytics ("Figures need an API key") and Trusted signers ("Signing needs a secret key").
  `crombolo status` lists the same. A Shopify store with a token not set now starts, its calls
  refused until it is (story 602).

- **An extension adds a choice to a workspace's merge (696).** An extension may declare choices
  for every merge, each a label, two or more options and a default ("Release: Publish now or Wait
  for the next release"). Whoever merges answers them: under *Publish* in *Send for approval* and
  in the merge view, and on the request in the Inbox, where its sender or an approver at its
  current stage changes them until the last approval merges it, the request showing who changed
  them last. An administrator's merge without approval and an import's staged workspace take them
  too, the defaults where none is given. The answers, defaults included and saying so, are
  recorded on the change the merge makes, and carried by `Crombolo.WorkspaceMerged` and its
  webhook (`Change.Choices`), the Management API's and the remote protocol's changes, a change
  bundle and the audit log's merge entry. A choice the extension changes while a workspace waits
  is settled at the merge: an answer still valid is kept, a new choice or a vanished option takes
  the default, a removed one is dropped. `crombolo workspace merge|send --choice <choice>=<option>`
  (also `site import|apply` and `translation merge`) and `crombolo approvals choose`; the
  Management API and the remote protocol take `choices: { "<choice>": "<option>" }`, refusing an
  unknown one with 400, and the remote protocol offers `merge-choices`. A site whose extensions
  declare no choice sees no change. Migration 150.

- **An import carrying a covered change is sent through its workflows (695).** A change from
  stories 669 and 684, which left what a workflow covers out of an import and listed it: an
  import carrying a page, media or Library item or file a workflow covers is now staged whole
  into a workspace, locked, and sent for approval, and Main is unchanged until the last approval
  merges it. This holds for `crombolo site import`, `site apply` (here and `--profile`), the
  Changes dashboard's import (*Workspace*, *Editable*, *Send for approval*, then *Sent for
  approval* and *Open the workspace*), `start --bundle` on a site that is not new, and a change
  applied as it came that a workflow here covers and none let through, locked site or not (it was
  refused before). `--workspace <name>` names the workspace,
  `--editable` opens it to work in, and `start --bundle` needs `--owner <user>` for a bundle a
  workflow covers. An administrator's `--skip-workflows` (*Skip the workflows*) still writes to
  Main, audited, never past Main merge-only, under which every import is staged and one nothing
  covers is left for its owner to merge. While locked, the import's rights ("Apply changes",
  and "Install code on this site" where it carries code) let its sender send it and have it
  merged, and a locked staged workspace can now be sent for approval. An import with nothing
  covered is written to Main as before.

  **Breaking:** `leftOut` is gone from `site import`, `site apply` and the remote's `bundles`
  answer, in text and `-o json`; they name `workspace` and `request` instead, and the remote
  answers a staged bundle with `staged: true` and no `runId`. **Upgrade notes:** no migration. A
  script that read `leftOut` reads `workspace` and `request`; a `start --bundle` whose bundle a
  workflow covers adds `--owner <user>` or `--skip-workflows`.

- **An unattended import lands in a merge-only Main (700).** Under Main merge-only, `--merge` on
  `crombolo site import` and `site apply` (here and `--profile`, `merge` on the remote's
  `bundles` route) merges an import's workspace into Main at once, as whoever ran it and with its
  `--choice` answers, when nothing in it is covered; a covered one is sent for approval as before.
  The merge needs the import's rights ("Apply changes", and "Install code on this site" where it
  carries code); refused, the workspace is left and the answer says why. `-o json`, the remote's
  answer and `contentImport`'s result add `merged` (`{ changeId }`) and `notSent`. Code stages an
  import with `importStager(config, { workspace, owner, editable, choices, merge })` from
  `@crombolo/cli` (and `@crombolo/crombolo/host`), passed as `contentImport`'s `stage`. Without merge-only `--merge` changes
  nothing; the Changes dashboard is unchanged. No migration.

- **The demo site sells approvals per workspace (694).** The Crombolo demo's home page point,
  *Publishing and approvals*, *The Inbox*, *Forms and workflows* and *History* say what approvals
  per workspace do, in English and Spanish, and a new feature page, *Approval workflows*, follows
  *Publishing and approvals*. Five new screenshots of the back office show a reviewer's Inbox, a
  workflow's stages, the workspaces in progress, the prompt that opens a workspace for a covered
  change, and a workspace sent back. A site made from the demo template before this keeps its own
  pages. No migration.
- **Walkthroughs for approvals per workspace (688).** The demo's *Editors and approvals*
  walkthrough is replaced by four: *Set up approvals* (an editors' group, a workflow of two
  stages, someone to approve), *Send a workspace for approval*, *Review and approve*, and *When
  the usual way won't do* (skipping, publishing without approval, imports, handing work over and
  turning workflows off). A walkthrough may now start from another that builds on a site; the
  list shows it under that site. `/walkthroughs/editors-and-approvals` is gone. The Inbox's
  picture shows a workspace waiting for approval, a form entry and a mention. No migration.

- **A workflow's page lists the workspaces in it (693).** For administrators, an *In progress*
  tab on a workflow's own page lists each workspace waiting at a stage of it, sent back by it,
  or approved and scheduled, with who sent it, its stage and how many have approved, its state
  and when it was sent, filtered by *All*, *Waiting*, *Sent back* and *Scheduled*; *Open* opens
  the workspace read only, as an approver looks round. The *Workflows* card's list gains an
  *In progress* column, the count, linking to the tab. `crombolo workflows show` lists them
  (`--json` as `workspaces`), and the remote protocol's new `workflows/{workflow}` route, offered
  as `workflow-workspaces`, carries them for an administrator's credential. No migration.

- **The workflow journeys are tested end to end (686).** Two integration files drive the real
  command line beside a started site, on SQLite and Postgres: every main journey of approvals
  per workspace, and a site with no workflow, never set up or turned off, working as before,
  approval webhooks silent. `crombolo workflows update --branch` and `--remove-branch` now take
  the branch's root page by its path as well as its key; a path was written as it was typed
  before and covered nothing. `crombolo workflows list` no longer prints a warning about its
  arguments. No migration.

- **Workflows are turned off, for the whole site or one at a time (687).** A toggle on the
  *Workflows* card, for administrators, turns approval workflows off with workflows set up and
  workspaces waiting: each workspace waiting or sent back is first accepted (merged without
  approval, or left to carry on under another workflow) or rejected (sent back), and the
  workflow configuration kept or removed, in one operation that a merge which cannot go ahead
  stops. Off, the site works as if no workflow were set up. Each workflow also has an *On*
  switch on its row, `enabled: false` in its file. `crombolo workflows off|on [<workflow>]`
  (`--accept`, `--reject`, `--keep`, `--remove`) do the same from the command line, and
  `workflows: false` in `crombolo.config.ts` or `CROMBOLO_WORKFLOWS=false` fixes it, the toggle
  then read only. *Create workflow* and *Edit* now open a workflow as a page of its own, with
  its name and alias in the header, *Details*, *Stages* and *Settings* tabs (*Everything in*
  is now *Also include*; the stages show the flow from *Sent* to *Merged*), and *Delete* and
  *Save* in the footer. A new workflow's alias follows its name in camel case. The remote
  protocol's `workflows-switch` routes are offered as `workflows-switch` in discovery. No
  migration.

  **Upgrade notes:** none. A hosted site from before this release refuses `crombolo workflows
  off|on`, saying it needs upgrading.

- **A page's access is changed in a workspace on a hosted site (683).**
  `crombolo content access set|clear --workspace <name> --profile <site>` now works, opening
  the workspace when none is named so, where it was refused; a page a workflow covers is
  changed this way, as on the site itself. The remote protocol's page access routes take the
  `Crombolo-Workspace` header and read and write the rule in that workspace; a site offering
  this says `public-access-workspaces` in discovery. No migration.

  **Upgrade notes:** none. A hosted site from before this release refuses `--workspace`,
  saying it needs upgrading.

- **A covered page or Library item is rolled back through a workspace (691).** Main still
  refuses rolling back a page or Library item a workflow covers; the back office now offers to
  make it in a new workspace, as for any covered change, and `crombolo content rollback` names
  `--workspace <name>`. In a workspace, *Rollback* lists Main's versions and the workspace's
  own, newest first, tagged *Main* or *This workspace*; picking one shows what *Rolls back*,
  each field's value now struck through beside the version's, a field Main changed since tagged
  *Changed in Main since*. *Roll back* brings the whole version back as the workspace's newest
  version, listed as *rolled back to <when>*, removing none; Main is untouched until the merge,
  where a change Main makes afterwards is a conflict. The History tab and
  `crombolo content history --workspace` list both histories. An uncovered item, and a site
  without workflows, roll back in Main as before. Migration 148 (`AddRolledBackTo`) adds
  `content_version.rolled_back_to`, the date of the version a rollback brought back, set by
  rollbacks from now on, in Main too.

  **Upgrade notes:** none beyond the migration, which runs at start-up. API clients that
  rolled back a covered item in a workspace were refused before and are now answered.

- **A site's file carries its workflows whole (689).** An export of a site with workflow files
  and no schema files of its own carried each workflow twice, and was refused on import as
  incomplete; it now carries each once, as the site wrote it, and the export no longer writes
  the database's copy over the site's own file. A whole-site replace keeps the site's workflows
  its file does not carry, and writes those it does; removing one stays an act of its own (the
  *Workflows* card, `crombolo workflows remove`). Workflows a file carries are synced as the
  import applies, an overlay's included, so a changed one's `onChange` reaches waiting pages
  and workspaces. No migration.

  **Upgrade notes:** a site file exported from a site with workflows and no schema files by
  an earlier release cannot be imported: export it again.

- **A deploy declares its import before the restart (690).** A host that places a bundle's
  files and restarts onto them before importing it runs `crombolo changes expect <bundle>`
  first, or `PUT …/changes/expected` `{ bundle }` with the bundle's id on the remote protocol.
  The start-up files what it finds into the run expected for that bundle, and the import fills
  the same run, so reporting its change served covers the files the restart found, rather than
  leaving a "Changed outside the back office" change holding pages back. `crombolo changes`
  lists the run as `expected` until the import, or `crombolo changes expect --cancel`, which
  leaves what it recorded as changed outside the back office. No migration.

- **The files an import brings with a restart are its change's (685).** An import or install
  stays pending until the next start-up, whose sync records the files it finds, the code the
  import brought, in that import's change rather than as "Changed outside the back office".
  So a host reporting the import served to `PUT …/changes/served` covers its types and
  templates, and pages of those types are no longer held back for ever. A bundle's change is
  now reported by the key the site's changes give it, its bundle's id, which was refused
  before. A file changed outside the back office with no import pending is still its own
  change, held back as before. No migration.

  **Upgrade notes:** a "Changed outside the back office" change an earlier restart recorded
  for an import's files still holds pages of its types: once the served copy has that import,
  report that change's key served as well.

- **Main refuses a change of a kind a workflow covers (684).** With a workflow naming media,
  the Library, *Types and code* or *Settings*, a change to them in Main is refused, naming the
  workflow (*Brand covers Media*), administrators included, on the Management API, the back
  office's own screens, the remote protocol and the command line; the back office offers to
  make it in a new workspace. An administrator may still make or change one with a reason, on
  the record. Bundles and imports leave such items and files out and list them;
  `--skip-workflows` writes them. Commands that change them take `--workspace <name>`, and
  `content … --library` now does too. No migration.

  **Upgrade notes:** on a site whose workflows name kinds, edits of media, Library items, types
  and code or settings made straight in Main (scripts and API clients included) are refused
  from this release: make them in a workspace. A site with no such workflow is unchanged.

- **Breaking: approval webhooks are per workspace request (676).** A workspace's request
  raises `Crombolo.ApprovalSent`, `ApprovalStageReached`, `ApprovalApproved`,
  `ApprovalSentBack`, `ApprovalWithdrawn` and `ApprovalFinished` once for the request, and two
  new events, `Crombolo.ApprovalSkipped` (a workflow its sender skipped) and
  `Crombolo.MergedWithoutApproval` (an administrator's merge with a reason), each naming the
  workspace, every workflow its request runs and the pages it touches:
  `Approval: { Request, Workspace, Workflows, Pages, Workflow?, Stage?, By?, At, PublishAt?,
  Outcome? }`. A webhook naming workflows hears a step one of them took, or one of the whole
  request when it runs one of them; one naming content types hears it when one of its pages is
  of them. Facts only: no note, comment or reason. A page's request from before still raises
  the page's events, `ApprovalStalled` among them, until it is decided.

  **Upgrade notes:** an integration reading approval webhooks reads `Approval.Workspace`,
  `Approval.Pages` and `Approval.Workflows` (and `Approval.Workflow` for the one that acted) in
  place of `Approval.Page` and `Approval.Action`, and expects one event per workspace rather
  than one per page. `ApprovalFinished` says `Outcome: "merged"` (with `PublishAt` when its
  sender chose a time), not `published`, `unpublished` or `scheduled`. Add
  `Crombolo.ApprovalSkipped` and `Crombolo.MergedWithoutApproval` to a webhook's events to hear
  them. Until the requests open at the upgrade are decided (`crombolo upgrade check` lists
  them), both shapes arrive.

- **What carries over to approvals per workspace (676).** A change a workspace's approval
  merged carries who let it through (`approvals` in its bundle: approved, skipped, or merged
  without approval), and a locked site (`CROMBOLO_CONTENT=locked`) with the same workflows takes
  it without asking them again, naming as covered only the pages those workflows cover; it
  records them on its own change. `crombolo workflows check` names each workflow stage nobody
  could approve, with what waits there, and exits 20 when there is one; sending a workspace
  through one is refused naming the stage, and the Content status check counts the workspaces
  waiting there. `crombolo approvals withdraw` takes a workspace by its name or key, as
  `approve` and `send-back` do; each takes a page only for a request from before, and the
  remote protocol gains `approvals/workspaces/{workspace}/withdraw`. The MCP server's Pages
  and media set offers `workspace_send` and `workspace_withdraw`.

- **Breaking: the workspace of one's own is removed (670).** `CROMBOLO_WORKSPACES_REQUIRED`
  (`workspacesRequired`) is no longer read: every edit naming no workspace goes to Main, and
  every workspace is opened by name. The one-page publish from an own workspace goes, and the
  `mine` workspace header value is now an unknown workspace. Migration 147 `NameOwnWorkspaces`
  makes each person's own workspace holding changes a named workspace of theirs,
  "<Name>'s changes, <date>" (the day of the upgrade), still open and theirs, shown by
  `crombolo workspace list`; an empty one is removed. Comments written in one stay Main's.
  Webhooks lose `Workspace.Personal` and `ChangePublished`'s `From: "own-workspace"`; the
  workspace list and remote protocol lose `personal`; `GET workspaces/mine` answers only
  `enabled`, `contentLocked` and `editedAt`. A site still setting the old setting starts,
  warns, and `crombolo upgrade check` names it (`retiredSettings` in its JSON).

  **Upgrade notes:** remove `CROMBOLO_WORKSPACES_REQUIRED` and `workspacesRequired` (to keep
  Main taking changes only by a merge, set `CROMBOLO_MAIN_MERGE_ONLY`, below). After the
  upgrade, people with unmerged own changes find them in a workspace called "<Name>'s
  changes, <date>", to merge or discard. Scripts using `crombolo content … ` that relied on
  the setting add `--workspace <name>`. Hosts filtering webhooks or workspace lists on
  `Personal`/`personal` or `From` drop that filter.

- **Main takes changes only by a merge (after 670).** A new setting, `CROMBOLO_MAIN_MERGE_ONLY`
  (`mainMergeOnly`), off by default, keeps what `CROMBOLO_WORKSPACES_REQUIRED` gave without the
  workspace of one's own: every direct write to Main of pages, media, the Library, types and
  code or settings is refused, as if a workflow covered it, administrators included, on every
  path (back office, Management API, plugin routes, remote protocol, API clients, command
  line), with "Main takes changes only by a merge: make this change in a workspace." (the
  problem's title *Main takes changes only by a merge*, `covered.mergeOnly: true`). No reason
  or skip gets past it. The back office offers 669's prompt, moving the change into a new
  workspace, with no *Publish without approval*; the command line takes `--workspace <name>`
  and API clients the `Crombolo-Workspace` header. A workspace is merged as today: directly
  where no workflow covers it, by approval where one does. Unchanged: a site's first start,
  syncing files already on disk, pushes, the site's own code and workflow files, the recycle
  bin, domains, and a staged change a workflow let through applied on a locked site. Imports
  (`site import`, `site apply`, bundles) are staged into a workspace (695). `crombolo upgrade check`
  and the start-up warning point a site still setting `CROMBOLO_WORKSPACES_REQUIRED` at it.

  **Upgrade notes:** a site that set `CROMBOLO_WORKSPACES_REQUIRED=true` (or
  `workspacesRequired`) sets `CROMBOLO_MAIN_MERGE_ONLY=true` (or `mainMergeOnly: true`) in its
  place to keep Main taking changes only by a merge.

- **An administrator publishes without approval, with a reason (672).** Where waiting is not
  possible, an administrator may go past every workflow covering a change, typing why: *Publish
  without approval* on a workspace waiting for approval (it lists each workflow *Not approved*
  and asks a *Reason*), in Main's prompt for a covered page where the publisher's skip is not
  offered (a *Reason* field beside it), `crombolo workspace merge <workspace> --without-approval
  --reason <text>`, and `--reason` beside `--without-approval` on `content
  new|update|publish|unpublish|unschedule` and `content block …` (the Management API's
  `Crombolo-Without-Approval-Reason`, beside `Crombolo-Without-Approval: true`). The merge
  rehearses as any other. The change records each workflow passed over as not approved, with
  who and why; the audit log has `Merged without approval`; the request's workflows say *Not
  approved*. Each passed-over workflow's approvers are told once, in a new *Not approved* Inbox
  item and by e-mail where the site's e-mail is set up (`crombolo inbox --kind not-approved`).
  Never CI, an API client or a sign-in through a provider. On unless a site sets
  `CROMBOLO_MERGE_WITHOUT_APPROVAL=false` (`mergeWithoutApproval`). Migration 146
  `AddApprovalNotices`.

  **Breaking:** `--skip-approval` on `content publish|unpublish|new|update|unschedule|rollback`
  and `content block …` is retired: it fails, naming `--without-approval --reason <text>`.

  **Upgrade notes:** scripts using `--skip-approval` change to `--without-approval --reason
  <text>`, run as a signed-in administrator. To keep anyone from publishing without approval,
  set `CROMBOLO_MERGE_WITHOUT_APPROVAL=false`.

- **Breaking: skipping a workflow is chosen each time (671).** `publishersMaySkip` is now off
  unless a workflow's file says `publishersMaySkip: true`, in the schema, the designer's new
  workflow and `crombolo workflows new`. Where it is on, a sender who may publish every page a
  workflow covers in a workspace may skip that workflow alone: *Skip this approval* on the send
  view, unticked (with every workflow skipped *Send* is *Merge*, and it merges at once by the
  sender's own permissions), `crombolo workspace send --without-approval <workflow>`, or the
  `skip` list on `POST workspaces/{key}/send`; every other covering workflow still runs. In
  Main, the prompt for a covered page offers *Publish without approval* to the same people, and
  `content new|update|publish|unpublish|unschedule` and `content block …` take
  `--without-approval` (the Management API's `Crombolo-Without-Approval: true`). A workflow
  that covers a kind has no publisher's skip. A skip not allowed is refused, naming why. Each
  skip is recorded on the change (`skippedBy`), in the audit log (`Skipped approval`, or
  *Skipped "<workflow>"* on a write to Main) and as *Skipped* on the request and the waiting
  panel. No migration.

  **Upgrade notes:** a workflow whose file does not state `publishersMaySkip` stops being
  skippable: its publishers' saves and publishes now go through a workspace and its approval.
  There is no setting that keeps the old value: run `crombolo upgrade check`, which names each
  such workflow and changes nothing, and add `publishersMaySkip: true` to each one whose
  publishers should still be able to choose to skip it. The value is part of a workflow's
  version, so a request waiting under one of these meets its `onChange` at the upgrade.

- **Workflows are set in Settings, in Main (674).** A *Workflows* card in Settings replaces the
  Workflows node in the Components tab, and its old addresses lead to the card; nothing of
  `components/workflows/` shows in the Components tab, its search or a workspace's changes.
  Workflows are no longer changed in a workspace: a save takes effect at once, whatever
  workspace is open, and a waiting workspace request is judged by Main's workflows when each
  decision is made; a workflow's *On change* now restarts or withdraws workspace requests as it
  does pages' (a withdrawn part withdraws the whole request). Deleting a workflow with requests
  waiting under it is refused (409) until `workflow-requests-withdrawn` is accepted. Reading
  workflows needs Settings, changing them Settings and Code; Types and forms no longer gives
  them. Without Code the card is read only. The group editor's lines now read *Content, media
  and member types, data types and forms.* and *Templates, components, stylesheets, scripts
  and workflows.* A workflow file written to a workspace, or carried by a change staged into
  one, is refused, naming it; a site staged as a change leaves its workflows out and names
  them. `crombolo workflows new|update|remove` and `workflows stage …` refuse `--workspace`,
  and need Code as well as Settings. Migration 145 `TakeWorkflowsOutOfWorkspaces`.

  **Upgrade notes:** the upgrade takes workflow changes out of every open workspace; run
  `crombolo upgrade check` first; it names each workspace whose workflow changes will go, so
  they can be made again in Main. Give Code to any group that set workflows through Types and
  forms. Scripts saving a workflow with a `Crombolo-Workspace` header now change Main's.

- **A workflow covers media, the Library, types and code, and settings (673).** A workflow's
  `appliesTo` takes `kinds: ['media' | 'library' | 'types' | 'settings']` beside its branches
  and types, and the designer's *Covers* box has *Everything in* with *Media*, *Library*,
  *Types and code* and *Settings*. A workspace changing a kind a workflow names is sent for
  approval to it, even with no page in it, its changes grouped under it in the request; a kind
  several workflows name needs each of their approvals. Types, data types, forms, templates,
  shared code, stylesheets and scripts are *Types and code*; webhooks and the Settings cards'
  values are *Settings*. `crombolo workflows new --kind`, `workflows update --kind|--remove-kind`,
  and `workflows show` and `list` name them. Requests and a workspace's review now list its
  changed files of these kinds, under no workflow where none covers them. No migration.

- **A person's open workspaces get a new owner when their rights are taken away (682).**
  Saving a user's groups, a group's permissions, start pages or languages, removing people from
  a group, deleting one or disabling someone, where it would leave a person's open workspace
  with a change they could no longer make, asks for one new owner from those who could make
  every change in all of them; *Reassign workspaces* saves the change and hands them over
  together, and *Cancel* keeps the rights as they were. A workspace waiting for approval is
  the new owner's request too, merged in their rights. Each handover is audited and is an
  item in the new owner's Inbox, under *Workspaces*. `crombolo users update`, `users disable`,
  `users groups update` and `users groups remove` take `--new-owner <user>` and refuse
  without it; `crombolo inbox --kind handover` lists them. Sign-in sync and directories are
  not asked: the last approval's check still sends back what a sender can no longer make.
  Scripts and API clients that take rights away may now be refused (409) until they name a new
  owner (`--new-owner`, `Crombolo-New-Owner` or `newOwner`). Migration 144 `AddWorkspaceHandovers`.

- **Approvers take part in a workspace's comments (675).** From when a workspace is sent until
  it merges or is discarded, after it is sent back too, its approvers read, write, answer,
  resolve and reopen its comments, can be mentioned and hear of replies; comments are written
  while the workspace is read only. The panel is each thread with one reply field, and a page
  with no thread has one field that starts it. The request and the workspace's Changes list
  show each page's count of comments, which opens the page with them beside it. An open thread
  no longer holds a merge back: the merge resolves it and keeps it with the page, read only,
  until the page is deleted for good; a discard deletes them as before. A page's Info tab has
  *General* at the top, with its link, and *Changes* below: each merge, with its fields before
  and after and the comments it kept, and each save or publish in Main, newest first, five a
  page, each read as it is opened. `crombolo content comments <page> --merged` lists the kept
  threads; `--workspace` works for an approver. `GET comments/counts`, `GET comments/merged`
  and `GET content/{key}/changes` are new. Migration 143 `AddMergedComments`.
- **`--accept open-comments` is taken and ignored (675).** A merge no longer finds open
  comments; the kind is accepted until 1.0 (story 619) so scripts that pass it keep working.

- **The workspace shows what was accepted and rejected (667).** Once a workspace was sent for
  approval, its trees mark each change accepted (a tick in a circle), rejected (a cross in a
  square) or changed and not marked (a ring), each with a label a screen reader says. *Look
  round its site* on a request opens the workspace in the back office, read only, with a review
  bar on each page the approver decides: its workflow, "N of M marked, K rejected", *Accept*,
  *Reject*, *Next* and a note, and *Back to the request*; a page under another workflow shows
  that workflow's state. Marks made there are the request's. A rejected page shows who
  rejected it, in which workflow, when and why above its fields, with *Undo change*, which is
  how a rejected take-down is undone. The Changes panel filters by *All*, *Rejected*,
  *Accepted* and *Not marked*, each row with its workflow, mark and *Changed since*, and the
  chosen item's mark with *Back to the request*; the sent-back view offers *Undo change* on
  each rejected item. Marks carry to the next round: an accepted item nobody touched stays
  accepted, one edited since shows *Changed since* beside its old mark, to the approver too.
  `crombolo workspace status` lists each change with its mark, workflow, note and whether it
  changed since (`-o json` too); `GET workspaces/{key}/marks` answers `review`. No migration.
- **A workspace's request in the Inbox, with each item marked (666).** A workspace sent for
  approval is one Inbox item for whoever decides one of its current stages, counted once. It
  shows who sent it, when and their note, *Look round its site*, each covering workflow with
  its stage and state, and the changes grouped under each workflow, with what happens to each
  and *Compare*; what no workflow covers is *Under no workflow*. An approver marks each item of
  their workflow *Accept* or *Reject*, a rejection with a note. A mark is the stage's: every
  approver there sees it, the latest standing, and it is kept with the workspace, so it
  survives leaving the page. Marks are optional; any rejection holds *Approve* back, which the
  server refuses too, and *Send back* carries the marks and notes to the workspace's owner,
  whose *Sent back* view lists them. An approver not in the workspace may look round it and
  compare its changes while it waits. On the command line, `crombolo approvals show
  <workspace>` and `crombolo approvals mark <workspace> <item> --accept|--reject [--note]`,
  through the remote protocol's `approvals/workspaces/{workspace}` and `…/mark`
  (`workspace-marks`); `crombolo inbox` lists the workspace (`kind: "workspace"`).
- **Sending a workspace from its bar (668).** Where a workflow covers a workspace, its main
  button is *Send for approval* in Merge's place, opening a view that lists who is asked and
  what each covers there, takes a note, and publishes when approved or at a time; anything
  that stops it being sent is listed there first. While it waits the switch says
  "<workspace> · Waiting for approval", every item in it opens read only under "Waiting for
  approval, so it can't be changed." with *View request*, and its sender can *Withdraw* it;
  the request view shows each workflow waiting, approved or skipped, who decided and when, and
  when its publishes go live. Sent back, it says who sent it back, why, and each workflow's
  state. The "Changed in Main" line on an item's screen gains *See changes*. The send check
  (`check: true`, `crombolo workspace send --dry-run -o json`) now answers each workflow's
  covered `items`, and a refusal carries `workflows`; the marks answer `sent`. No migration.
- **Undo change (677).** Any page or file a workspace changed is put back as Main has it, from
  the workspace's Changes panel, the Workspaces page, the item's own Actions or its tree menu,
  after asking; a page or file made in the workspace goes from it. It replaces *Drop this
  change*, which did pages only. Putting back a file clears its conflict with Main; a type
  pages in the workspace still use is kept, naming them; each is in the audit log. On the
  command line, `crombolo workspace undo <workspace> <page or path>` (`-o json`), through
  the remote protocol's `DELETE workspaces/{key}/changes`. No migration.
- **Copy to workspace (678).** Any page, file or other item a workspace changed is copied, or
  moved, into another open workspace of the site the person is in, from *Copy to workspace…*
  beside *Undo change* in the Changes panel, the item's own Actions and its tree menu. A type,
  block type or media item only the first workspace made comes along, named in the ask; a
  change the other workspace already made to the item is said, and replaced. A move undoes it
  in the first workspace, with what came along wherever nothing there still uses it. A new
  page keeps its key and merges once. Into or from Main, into a staged or merged workspace,
  code while the code is locked, and an item the person may not change are refused; both
  workspaces' audit history names the other. On the command line, `crombolo workspace copy
  <from> <to> <page or path>` (`--move`, `--yes`, `-o json`), through the remote protocol's
  `POST workspaces/{key}/changes/copy`; without `--yes` it refuses, listing what would come
  along or be replaced. For MCP clients `workspace undo` and `workspace copy` are now marked
  destructive, as an undo deletes what a workspace made and a copy can replace or move work;
  `domains undo` is unchanged. No migration.
- **Update from Main for one item (679).** A page or file a workspace changed is marked
  *Changed in Main* once Main has changed it since, in the Changes panel and as a line at the top
  of the item's own screen, and *Update from Main* there (and in the item's Actions) brings Main's
  changes into just that item: what only Main changed comes in at once; where both changed a
  field or the same lines, a view in the item's place asks each, *Keep mine* or *Keep Main's*,
  and for a file's block *Edit* by hand, side by side or combined. Nothing else in the workspace
  moves. The Changes panel is now a list of the changes beside the one chosen, with its actions
  and a card per field or block of lines it changed, Main's and mine. A read-only workspace shows
  the mark with the action disabled; a code file while the code is locked, and an item the
  person may not change, are refused; each update is in the audit log. On the command line,
  `crombolo workspace update <workspace> <page or path>` (`--keep mine|main`, `-o json`), through
  the remote protocol's `POST workspaces/{key}/changes/update`; where both changed something it
  refuses, naming each, unless `--keep` says whose. `workspace status` lists the items Main
  changed. For MCP clients `workspace update` is marked destructive. No migration.
- **A site's own member types no longer refuse its staging (680).** A whole site staged as a
  change (`crombolo changes stage`, `changes/from-site`) leaves out the member types its export
  carries, as a workspace's change does, and stages the rest, rather than refusing the site.
  Each is named in the answer's notes ("Member types can't be staged, so these were left out:
  …") and, for `-o json` and the API, as `memberTypes`. A packed change carrying one is still
  refused, as is any other file a change may not carry. No migration.
- **A workspace sent for approval as one request (664).** `crombolo workspace send <workspace>
  [--note] [--at]` sends everything a workspace changes through every workflow covering it, side
  by side, after checking it as a merge would. While it waits the workspace is read only; its
  sender takes it back with `crombolo workspace withdraw`. Approvers decide it by its name with
  `crombolo approvals approve|send-back <workspace> [--workflow] [--note]`, and `approvals list`
  shows it after the pages. Any workflow sending it back to its editor sends all of it back; the
  last approval checks it against Main again and merges it as its sender, with what it publishes
  live then or, with `--at`, scheduled for that time. The change it makes names each workflow and
  who approved it. A workspace a workflow covers is no longer merged directly: Merge, `crombolo
  workspace merge` and the remote's merge refuse it, *A workflow covers this workspace: send it
  for approval.* Remote protocol: `workspaces/{key}/send|withdraw|request` and
  `approvals/workspaces/{workspace}/approve|send-back` (`workspace-approvals`). The back office
  shows none of it yet (stories 666, 668).
- **An opened staged change merged on approval is recorded as applied (681).** A change from
  another site, staged, opened to work in and then sent for approval, merges at the last
  approval as a change of its own carrying its approvals, and the staged change it came from
  (and each change it includes) is recorded as applied, so staging it again skips it. While
  such a workspace waits, nothing is staged into it. No migration.
- **Approval stands in for Publish when a workspace is sent (665).** Anyone working in a
  workspace may send it, and needs each change's own permission except publishing and taking
  down a page a covering workflow approves, schedules on it included: a writer without Publish
  sends their own work. A page no workflow covers, or a take-down its workflow does not cover,
  still needs Publish or Unpublish. It is checked as it is sent and again at the last approval;
  a permission lost while it waited sends it back, naming each change. `crombolo workspace send
  --dry-run` makes the same checks and sends nothing; the remote's send takes `check: true`.
  Inside a named workspace, publishing, scheduling or taking down a page a workflow covers
  needs Update rather than Publish or Unpublish (a take-down only where the workflow covers
  take-downs), and a workspace holding only a schedule on such a page is sent for approval
  rather than merged. A page no workflow covers, and Main, are unchanged. No migration.
- **A covered change is made in a workspace, never onto Main (669).** Making, saving,
  publishing, scheduling, taking down, moving, copying, sorting, deleting, rolling back or
  changing who may see a page a workflow covers is refused in Main, administrators included,
  naming the workflow: from the back office, the Management API (`409`,
  `operationStatus: "Covered"`), the remote protocol, site code and the command line alike.
  In the back office, Save or Publish on such a page asks for a workspace, named as the page to
  start with; *Create workspace* saves the change there and switches to it. On the command line
  `--workspace <name>` opens the workspace when there is none, `content access set` and
  `clear` included. A merge that would publish or
  take down a covered page without its workspace's approval is refused, naming the workflow.
  A bundle install or site import carrying a covered page is staged into a workspace and sent
  for approval (695); an administrator may choose *Skip the workflows* on the Changes dashboard, or
  `--skip-workflows` on `crombolo site apply`, `crombolo site import` and `crombolo start
  --bundle`, to write them to Main
  without approval, recorded in the audit log each time. No page is sent for approval on its
  own any more: the per-page send answers `410`, and *Send for approval* and *Request
  unpublish* no longer show on a page. Story 656's rule, that a merge kept to a page's open
  request, is gone. No migration.
- A command run beside a SQLite site that is running no longer fails now and then with
  "database is locked" or "Someone else is changing this content right now": it waits for the
  site's write to finish, as long as `CROMBOLO_LOCK_TIMEOUT_SECONDS`. When the wait runs out it
  exits as a `conflict` (6), to try again, where it once said `internal` (1).
- Fixed in the back office: an approver whose approval merges the workspace they are in, or who
  publishes it without approval, goes back to Main, where they once stayed in the merged workspace
  and every screen said "Open another to go on working"; the merge screen no longer shows that
  error for a moment right after Merge now; after Withdraw, the workspace's controls update at
  once, where Withdraw could stay greyed out; the workspace menu scrolls when there are many
  workspaces, so its last items can be reached; and someone who can open only Settings now lands
  on Settings after signing in, not on "Not found".

**Migrations**

- 141 `AddWorkspaceRequests`: the `workspace_request` table; an approval request's page made
  optional, with `workspace_request_id`; a change's `approvals`.
- 142 `AddWorkspaceMarks` (story 666): the `workspace_mark` table, each item of a workspace
  sent for approval marked at a stage.
- 143 `AddMergedComments` (story 675): a comment thread names the change its workspace's merge
  made, so a merged workspace's threads stay with the page, read only.
- 144 `AddWorkspaceHandovers` (story 682): the `workspace_handover` table, each workspace given a
  new owner when its owner's rights were taken away, told in the new owner's Inbox.
- 145 `TakeWorkflowsOutOfWorkspaces` (story 674): an open workspace's copy of each workflow file
  is taken out, changed or not; `crombolo upgrade check` names each workspace it affects first.
- 146 `AddApprovalNotices` (story 672): the `approval_notice` table, the approvers told of a
  publish without approval.
- 147 `NameOwnWorkspaces` (story 670): each person's own workspace holding changes becomes a named
  workspace of theirs, "<Name>'s changes, <date>"; one holding nothing is removed.
- 148 `AddRolledBackTo` (story 691): `rolled_back_to` on `content_version`, when the version a
  rollback brought back was made.
- 149 `AddAnalyticsFigures` (story 602): the `analytics_figure` table, the answers asked of a
  site's analytics tool, kept 15 minutes and removed after 30 days.
- 150 `AddMergeChoices` (story 696): `choices` on `content_transfer_run` (the choices a merge
  recorded) and on `workspace_request` (those a waiting request holds, and who changed them).

**Upgrade notes**

- **`--for-approval` is retired (story 669).** `crombolo content publish|unpublish
  --for-approval` now fails, saying what to use: make the change with `--workspace <name>`,
  then send it with `crombolo workspace send <name>`. Scripts that use it need changing.
  `--skip-approval` no longer gets a covered page into Main either.
- Requests for a single page still waiting or scheduled at this upgrade finish as they were
  sent, decided in the Inbox or with `crombolo approvals`; `crombolo upgrade check` lists them.
  Story 619 will refuse the 1.0 upgrade while any is still open.
- Scripts that write covered pages to Main through the Management API or the remote protocol
  now get `409`: send the `Crombolo-Workspace` header naming a workspace.
- Nothing is counted until a site names an analytics tool in `crombolo.config.ts` and connects it
  in Settings, Analytics (story 602). For figures, set the tool's key in the server's environment,
  `PLAUSIBLE_API_KEY` for Plausible, and pass it: `plausible({ key: process.env.PLAUSIBLE_API_KEY })`.
  A site with a content security policy must allow the tool's address (`docs/analytics.md`), and its
  cookie banner must call `crombolo.analytics.allow()`. `@crombolo/plausible` is published for the
  first time with this release.

## v0.105.0 — 2026-12-19

Tried beside 0.104.0.

- **Every area and permission has one name (663).** The group editor, the command line, a
  group's file and the API now say the same thing for each. Two pairs were swapped before:
  the name `content` opened what the editor called Site while the editor's Content was
  `pages`, and `components` opened Code while Components was `structure`. Each changed name
  is one that was never used, so no old name means something new:
  - Areas: `content` is `site`; `structure` is `types`, shown as **Types and forms** (was
    Components); `components` is `code`; `workflow` is `approvals`, shown as **Approvals**
    (was Page approvals). The area shown as Content is now **Pages**, still `pages`.
  - Section aliases: `Crombolo.Section.Structure`, `.Components` and `.Workflow` are
    `Crombolo.Section.Types`, `.Code` and `.Approvals`. `Umb.*` aliases are unchanged.
  - Permissions: `content:read` … `content:recycle-bin-restore` are `pages:…`;
    `form-entries:view` is `form-entries:read`; `remote:apply-structure`
    (`Crombolo.Remote.ApplyStructure`, `--may apply-structure`) is `remote:apply-types`
    (`Crombolo.Remote.ApplyTypes`, `--may apply-types`); the verb behind `tokens:create` is
    `Crombolo.Tokens.Create`, was `Crombolo.CliTokens.Create`.
  - On the group editor's Data Transfer tab, *Content* is **Pull and push** and *Structure
    and code* is **Types and code**.
  - The names from before are still read, with the meaning they had, in a group file, on
    the command line, from an API client saving a group, in a change, a users file or a
    trust rule, and in an extension's section and its manifest's conditions. Everything
    Crombolo writes uses the new ones. `crombolo upgrade check` names each group file and
    extension still using an old one, and `--fix` rewrites the group files
    (`docs/permissions.md`, "Names from before 0.105").
- Replacing a site from a whole-site file no longer refuses to put a page or a media item back
  under a parent that the file's own types allow, where the site's types before the replace did
  not: `crombolo site import --replace` said `move-refused` beforehand, for a page moved or recycled since
  an earlier import. A move is now asked of the types as the import leaves them, as a new page's
  place already was, and of the site's own where the file brings no types. A move those types
  refuse is refused as before (story 651).
- Leaving Media, or any list in the back office, before it has loaded no longer raises the error
  "Missing repository": the list's waiting load is cancelled when it is left (story 652).

### Security

The fixes below come from the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`).

- A workspace's file conflict is answered only for a file that is in conflict, by someone who may
  change that file, and not while the site's code is locked. Before, a person with the Content area
  could put a template into a workspace they opened (story 653).
- A workspace's files are kept only in one place inside its own folders. Before, a person with the
  Code area could have a file made in a workspace written outside it, past the merge (story 654).
- **A site staged as a change carries only what a change may (657).** A whole site staged
  through `changes/from-site` was not held to the rules every other change is: a person or
  pipeline with "Apply changes" and not "Install code on this site" could bring a value
  migration that the server ran at its next start, a member type, or a group's file in a
  folder written in another casing. Each file is now checked as a change's are, and one
  that is not allowed refuses the whole site, naming it. A group's folder is recognised in
  any casing.
- **A change is staged only into a workspace that is yours (658).** A person with "Apply
  changes" could stage a change into someone else's workspace by its key, discard another
  person's earlier staging from the same source, or add to and open another person's
  staged change. `into` now names a workspace the person is in; an earlier staging from a
  source is replaced only by its owner or an administrator, and anyone else's is staged
  beside it.
- **Only the people in a workspace take it (660).** A person with "Pull" could take any
  open workspace, private ones included, as a change by its key. It is now answered to
  someone the workspace is shared with, or an administrator, and is 404 to anyone else,
  from the remote and the command line (`crombolo workspace pull`) alike.
- **Applying only by an exchange holds for a staged change (661).** With
  `CROMBOLO_APPLY_CHANGES_BY=exchange`, a person's own sign-in could still merge, open to
  work in or send back a staged change from the back office. Those now ask what staging
  and applying ask.
- **A page is rendered only for someone who may read it (662).** A person with the Site
  area could read any published page through Main's render in the back office, members-
  only pages included, and someone a workspace is shown to could reach a page they may
  not read by writing its path another way. Both now check the page the path resolves to.
- **A merge keeps to a page's approval (656).** Someone with Update on a page could change it
  in a workspace and merge it after it was approved, so that the approved schedule published
  words nobody approved. A merge now follows the workflow's `onEdit` as a save does: refused under
  `lock`, ending the request under `withdraw`; and a merge that would send a page for approval
  while one is open is refused before anything is written.
- **A change's media waits for its merge (659).** Someone with Apply changes could replace a
  published media file's bytes by staging, or only checking, a change. Its files are now held
  apart and served only on the workspace's own site until the merge, which checks each
  replacement as a change to that media item; a file none of the change's items names is left
  out, and staging says which.
- **Applying a change asks what merging it asks (655).** Someone or a CI job with Apply
  changes could apply in one step what merging the same change would refuse them: pages
  outside their start place or languages, types, languages, webhooks, settings and, with
  Install code, the site's own code. Applying now asks each change's own permission first,
  of everyone; a CI job has the areas, start places and languages of the user groups its
  trust rule names, never Administrators (`crombolo remote trust add|groups --group`).

**Migrations**

- 139 `AddRemoteTrustRuleGroups`: a CI trust rule's user groups, none for each rule there.
- 140 `RenameAreasAndPermissions`: every group's areas and verbs, and every CI trust rule's
  verbs, by the names they have now (story 663).

**Upgrade notes**

- **To act on before 1.0: the names of areas and permissions changed (story 663).** Nothing
  breaks at this upgrade: migration 140 renames what the database holds, and the names from
  before are read until 1.0, which refuses them. Before then:
  - run `crombolo upgrade check --fix`, which rewrites the site's group files
    (`schema/user-groups/`), and commit them. The definitions' version does not need raising
    for it;
  - change scripts and pipelines that give `--section content|structure|components|workflow`,
    `--permission content:…`, `form-entries:view` or `remote:apply-structure`, or
    `--may apply-structure`, and anything reading those names from `-o json` output, which
    gives the new ones from this release;
  - change API clients that save a group with `Crombolo.Section.Structure`, `.Components` or
    `.Workflow`, or the verbs `Crombolo.Remote.ApplyStructure` or `Crombolo.CliTokens.Create`,
    and anything matching those in what the API answers: `allowedSections` and a group's
    sections and permissions carry the new ones from this release;
  - ask the author of each extension `upgrade check` names to change its section and its
    manifest's conditions.
- On several servers, replace them all promptly at this upgrade. A server still on an earlier
  release serves the site as before, but does not know the new area names: in its back office,
  anyone who is not an administrator is without Site and the places under it, Types and forms,
  Code and Approvals until that server is replaced. Migration 140 is not a contract, so
  `crombolo upgrade` does not hold those servers (story 663).
- Upgrade a site before the command line used against it. A 0.105 command line adding a trust
  rule with `--may apply-types` sends `Crombolo.Remote.ApplyTypes`, which an earlier server
  refuses. A rule already there is renamed by the migration.
- Security fixes (stories 657, 658, 660, 661, 662) refuse what a script may have relied
  on: `changes/from-site` refuses a site carrying a file no change may carry (400), where
  it staged it; `into=<key>` stages into a workspace the caller is in, and otherwise into
  a new one, and `PUT changes?stage=true&into=` answers 404 for a staged change the
  caller is not in; `GET …/workspaces/{key}/change` is 404 to someone not in the
  workspace, administrators aside; under `CROMBOLO_APPLY_CHANGES_BY=exchange`, merging,
  opening and sending back a staged change need the exchanged sign-in; and
  `…/workspaces/main/render` is 404 for a page the caller may not read.
- A merge that changes or publishes a page waiting for approval may now be refused where it
  went through before: decide or withdraw the request, then merge (story 656).
- A change staged before this release already wrote its files live; nothing to undo. Files of
  changes staged from now on wait under `.staged/` in the media store until their merge: a
  web server or CDN serving the media folder directly must not serve folders starting with
  `.`, as for `.temp` already (story 659).
- Give each CI trust rule that applies changes a user group before upgrading, or its deploys
  are refused: make a group with the areas, start places and languages its changes need,
  and give it with `crombolo remote trust groups <rule> --group <alias>`. `crombolo upgrade
  check` names each rule that may apply changes and has none. A change to the site's own code
  (`site/`) is applied only by an administrator, never by CI (story 655).

## v0.104.0 — 2026-12-18

Tried beside 0.103.0.

Server actions live with the components and are edited in the back office, and merging a workspace
asks what making each change directly asks. Translation can go through DeepL, an agent can sign in
to a site over MCP, Shared is called Main, and a group can be kept to one Library folder.

- One node serving the back office is what is supported. Two `api` or `all` nodes live together
  for longer than ten minutes are named in a warning: once in the log, in the Servers health check
  in Settings, and in `crombolo status`, whose JSON gives them as `backOffice` with since when.
  Nothing is refused and `/health` stays 200, so a deploy that starts the new node before stopping
  the old warns nobody. `docs/operations.md`, "One `api` node", says what to expect while that node
  is down (story 623).
- A site's server actions are in Components: an Actions row lists each module under
  `components/actions/` with its count, and one opens in the code editor with its actions and
  the templates and components that use each. It is saved with the Code permission, audited,
  and never while code is locked. A type's Template tab lists the actions it uses, each linked
  to its module. Actions are changed in Main only: a workspace takes no copy, shows them greyed
  and opens one read-only, and its pages post to Main's. A change that adds, changes or removes
  an action lists it apart, under Actions, "Anyone can send to these from the site.";
  `crombolo components list`, `changes stage` and `workspace diff` report them (story 645).
- Crombolo's own back-office screens work from the keyboard and with a screen reader, in Light,
  Dark and High contrast. A workflow stage moves with the arrow keys and connects with Enter; a
  form's field or page moves with Alt and the up or down arrow; each move is announced. A refused
  save is announced with the focus on why. Every control is reached with Tab and shows its focus. A
  tree row is read with its count, and an unpublished page's name is dimmed by colour rather than
  faded. Dark's status colours and error text now meet contrast. The sweeps that check this, axe and
  a Tab through every screen, run on demand once per major release
  (`bun run docker:test:accessibility`), and a unit test fails if a new screen is missing from them
  (story 275).
- Translation jobs can go to a translation service instead of out as a file, and come back into a
  workspace by themselves for review. A site names one in `crombolo.config.ts` as `translation`;
  `@crombolo/deepl` is the first, machine translation through DeepL with rich text's formatting
  kept, and `@crombolo/translation-sample` marks each text, for trying it out. A language the service
  does not offer is refused when the job is sent; a service that fails is tried again after 1, 5
  and 30 minutes, then hourly, and after a day stops and says so until Try now. The connector,
  `TranslationConnector`, takes a service that answers at once or one that takes days.
  `crombolo translation send --via service`, `translation collect`, `translation connector` and
  `translation set`, which writes `DEEPL_API_KEY` into `.env` (story 600).
- **New translation job** replaces Send for translation, on the Translations list, a page's
  Translation box and the actions menu: a view of its own with Options (send to, languages, share
  with, what to send) and Pages, a tree to tick pages in. A job is shared as it is sent with people
  and user groups, members of its workspace from the start, each language's last choice offered next
  time, and `translation send --share`. A job back for review is in the Inbox of its sender and whom
  it is shared with, under a Translations pill and `crombolo inbox --kind translation`, until merged,
  discarded or cancelled. On the list, "In review" opens the job's workspace, "Done, from DeepL" says
  where it came from, and a job waiting for a service can still take an uploaded file (story 600).
- `crombolo backup`, `backup list` and `restore` back up and bring back a whole site: its database, with
  pages, history, users, members and settings, its files and its media, in one file in `backups/`, the
  newest ten kept. A restore backs up the site first, so `restore --last` undoes it (story 637).
- `crombolo database move --to postgres` moves a SQLite site onto an empty Postgres database in its own
  folder, everything in it, checking every table's count and renaming the SQLite file `.moved` (story 638).
- `crombolo site revert --last` undoes the newest import without its run id (story 639).
- Translation jobs are named by page and language, `translation export /Home --to de-DE`;
  `translation import <file>` finds the job from the file, `send --out` writes it at once, and
  `translation merge` brings it in (story 640).
- `crombolo commerce set` writes a Shopify store's settings into `.env`, printing no secret, and
  `crombolo commerce show` says which shop the site sells from and whether it answers (story 641).
- Walkthroughs a developer picks by topic: fifteen on the product site, grouped by the site each
  starts from, Riverside Bakery or Harbourstone, each linked from the features it sets up and each
  followed by a test before a release (story 613).
- Restoring a site from the same whole-site file a second time puts back every page changed since;
  before, a page changed since the last restore was left with an empty title (story 613).
- `crombolo start --from <file> --postgres` imports into the Postgres database it sets up; before, it
  imported into SQLite and served an empty site (story 613).
- `crombolo members new --password` makes the member a password and prints it once (story 613).
- `crombolo workspace merge` takes a workspace whose name has a comma, as a translation's has, and
  `crombolo workspaces` no longer fails; `site import` names `site revert` to undo it (story 613).
- `bun run dev` on a new site with a Next.js front end or a single-page app, `demo/harbourstone-next`
  and `demo/harbourstone-spa` among them, adds the template's content on the first start and prints
  how to sign in, as `bun start` does; before, it started an empty site with a password never
  shown (story 613).
- The templates' READMEs say `crombolo install` rather than `bun install`, which left their
  extensions, such as Harbourstone's redirects, not installed (story 613).
- `crombolo init --template demo/harbourstone --next` is refused, naming `demo/harbourstone-next`;
  before, it gave Harbourstone the generic Next.js app (story 613).
- The view `crombolo types new content-type` writes, and the basic template's, set the page's
  language from its culture rather than always English (story 613).
- A group given one Library folder now sees and changes only what is in it, in the back office and
  from the command line; before, the folder was saved but not checked (story 635).
- A group given the Library with no folder has the whole of it, when made and on upgrade (story 635).
- An upgrade on several servers needs no restart by hand: `crombolo upgrade` names every server still on
  the last release, and before a step they cannot follow, each answers a holding page until it is
  replaced, and fails `/health` (story 636).
- The holding page is the site's own, chosen per hostname or language in Settings or with
  `crombolo seo set holdingPage`; without one, a built-in page answers. `crombolo upgrade holding-page`
  collects it beforehand and says what it holds (story 636).
- `crombolo status` and the Settings health check name each server on an older release; the webhook
  event `Crombolo.SiteUpgraded` lets a CDN drop its copies after such an upgrade (story 636).
- A server behind the database keeps the pages it has rather than rebuilding them from data a newer
  release wrote (story 636).
- `SignInForm` from `@crombolo/crombolo` signs a member in from a site's page, bringing them back to the
  page they asked for, as the docs already showed (story 613).
- `crombolo content publish --workspace` publishes a language drafted in the workspace, such as a
  translation; before, it said there was no such variant (story 613).
- `crombolo content access set` help says a sign-in page and a no-access page are needed for a page
  without a rule of its own (story 613).
- A command on Postgres that needs a backup first is refused, saying how to take one, rather than
  failing as unexpected (story 613).
- `crombolo commerce stock` names the store it wrote to, or says the sample keeps nothing once the
  command ends, and its summary counts products `created`, as each line labels them (story 613).
- The automatic SQLite backup before a write holds what is still in the write-ahead log; before, a
  plain copy of the file could miss recent writes (story 613).
- `crombolo start` leaves no `.tsconfig.check-*.json` in the site when it stops during a type check,
  and the next check removes any an earlier run left (story 613).
- `crombolo site import --replace` keeps the site's `.gitkeep` files rather than removing them (story 613).
- **Shared is now Main.** The workspace that holds what the site serves is called Main, so it is
  not mistaken for a workspace someone shared. Its key is `main` in the `crombolo-workspace` header,
  the workspace routes and its own address; the workspace list marks it `main: true`;
  `crombolo workspace diff --against main|base`; and `--workspace main` names it. No other workspace
  may be called Main (story 642).
- Your own agent works on the site as you, through MCP (story 643). `crombolo mcp` serves the site's
  commands as tools on stdio, for Claude Code and other agents that start a program; and where the
  remote is allowed, the site answers at `/crombolo/mcp` for agents on the web, such as claude.ai,
  which sign in as the person: the back office asks "Allow Claude to act as you?", with what it can
  do, Pages and media, Look only or Everything you can do. Each tool is a command, with its inputs and
  outputs, marked when it only reads or cannot be undone so the agent's app asks first; commands for
  the machine itself, such as backup and restore, are never offered. What an agent changes is the
  person's, with "through Claude, over MCP" in the audit log, and an allowed agent is listed in the
  profile, now "Signed in as you", beside terminals, and signed out there.
- The walkthrough "Make a page with Claude" and an Agents guide on the product site (story 643).
- Server actions live in `components/actions/` and load with the views that use them, so a page and
  the action it posts to change together, on every node, without a restart, and travel in every
  bundle. Each export is an action, its id the module's path and the export's name, subfolders
  included (`shop/cart.add`); nothing lists them in the config, and views import them by relative
  path. A change whose actions cannot serve is not taken, and the views before it keep serving,
  saying why. A timer, listener or connection started as a module loads is warned of, by file and
  line, and a module may export `dispose()`, called when its views stop serving. A browser module
  importing an action is refused by the islands' build and `crombolo components check`.
  `crombolo commerce add` writes `components/actions/cart.ts` and leaves the config alone, and new
  sites get `components/actions/` (story 644).
- A site still keeping server actions in `actions/`, listing them as `actions` in
  `crombolo.config.ts` or mapping `#actions/*` in `package.json` does not start, and says to run
  `crombolo upgrade check --fix`. `crombolo upgrade check` names each module in `actions/` and each
  file importing one; `--fix`, after its backup, moves each module to the same path under
  `components/actions/`, rewrites the imports that reach it to relative ones, and takes `actions` out
  of the config and `#actions/*` out of `package.json`. A module already in `components/actions/` at
  the same path, or one that would then import from outside `components/`, moves nothing: it is
  named, and the command exits 21 (story 646).
- One set of permissions, directly and at a merge (story 650). Whoever may work in a workspace, its
  owner, a member or someone in a group it is shared with, merges it, and an administrator merges
  any; an editor it is only shown to does not. Each change in it needs what making it directly
  needs: media is checked against Media and its start place, and Library items against the
  Library's permissions and folder, no longer against pages'; types, data types, forms and workflows
  need Components and Code; languages and the dictionary need Translation; settings need Settings; a
  schedule needs Publish; a site's own table rows need an administrator, or Apply changes in a staged
  change. A refused merge names each change, in the back office, the preview and
  `crombolo workspace merge`. A staged change is applied, sent back and opened to work in with
  "Apply changes from another copy of the site". `docs/permissions.md` lists every area, level and
  permission and what each change asks.
- Data Transfer in the group editor has Members: "Import members to this site" (story 650).
- `crombolo upgrade check` names each group that still holds the merge permission (story 650).

**Migrations**

- 135 `GiveLibraryGroupsTheirLibrary`: every group with the Library and no Library folder is given the
  whole Library, which it could already reach.
- 136 `AddTranslationService`: a translation job records the service it went to, the service's id
  for it, why it waits, its tries and next try, since when it has failed, and when it stopped; and,
  for any job, whom it is shared with and when it last came back for review.
- 137 `RenameWorkspacesCalledMain`: Main's page errors move to its key `main`, and a workspace someone
  called Main is renamed "Main (2)", or the next number free.
- 138 `AddAgentSignIn`: tables for the agents that registered to sign in to the MCP endpoint, and for
  each sign-in a person is asked to allow.

**Upgrade notes**

- A site that allows the remote (`CROMBOLO_REMOTE_ACCESS` read, content or all) now also answers an
  agent's sign-in and MCP calls at `/crombolo/mcp` and `/.well-known/oauth-*`, offering no more than
  that level allows. An agent does nothing until a person signed in allows it. Turn the remote off to
  have neither.
- `shared` no longer names Main anywhere: a script, extension or older `crombolo` that sends
  `crombolo-workspace: shared`, calls `…/workspaces/shared`, passes `--workspace shared` or
  `--against shared`, or reads `shared: true` from the workspace list must use `main` instead.
  Back-office extensions import `MAIN` from `@crombolo/backoffice-host/workspace` in place of
  `SHARED`; `MAIN_WORKSPACE_KEY` and `MAIN_VIEW` replace `SHARED_WORKSPACE_KEY` and `SHARED_VIEW`.
- Server actions are no longer read from `actions/` or the config's `actions`, and a site that still
  has `actions/`, the config's `actions` or `"#actions/*"` in `package.json` does not start. Run
  `crombolo upgrade check` to see what moves, then `crombolo upgrade check --fix` with this
  release's CLI before starting it: it moves each module into `components/actions/`, rewrites the
  `#actions/…` imports to relative ones and tidies the config and `package.json`. Where it names a
  clash, rename or merge the module already in `components/actions/`, and run it again (story 646).
  An action module that keeps a timer, a pool or a cache at its top level now runs that
  code again with each change to the components: move it into the action, or stop it in
  `dispose()` (story 644).
- A group limited to a Library folder loses what is outside it. Check each group's Library folder in
  Users before upgrading.
- Servers stepping aside need this release on both sides: servers still on 0.103 or earlier do not know
  to, and are named as not answering. For a site on several servers, see `docs/operations.md`,
  "Upgrading a site on several servers".
- The backup taken before an upgrade, an import or a purge is now a file in `backups/`, restored with
  `crombolo restore`, and no `.bak` file is written. A site made before this has `backups/` added to its
  `.gitignore` by its first `crombolo backup`; add it yourself if an upgrade comes first.
- On Postgres that backup needs `pg_dump` at least the server's version, or Docker; without either a
  write is refused, as before, unless `CROMBOLO_PG_DUMP` is set or `--backup-taken` is passed.
- Who may merge a workspace has changed (story 650): whoever may work in it, and any administrator.
  `Crombolo.Workspace.Merge` (`workspaces:merge`) is no longer checked, and goes in 1.0; run
  `crombolo upgrade check` to see which groups name it, and nothing needs doing to them now. Each
  workspace answers `mayMerge` for the person asking, and `GET …/workspaces/mine` no longer does: a
  script or extension reading it there reads it from the workspace instead. Merges that passed before
  may now be refused: a workspace changing types, data types, forms or workflows needs both
  Components and Code, one changing languages needs Translation, and one with media or Library items
  needs Media or the Library. Give those groups what they need, or merge as an
  administrator.

## v0.103.0 — 2026-12-17

Not tried beside 0.102.0: 0.103.0 declares breaking migrations.

The back office is on Umbraco 19. Insights shows what visitors search for, and site search can run
through Typesense, with synonyms. Pages can be changed in a workspace from the command line.

### Added

- **What visitors search for (story 603).** A new Insights section lists the phrases visitors search
  the site for, how often and how many pages they last found, and those that found nothing.
  Nothing is kept of who searched, and what looks like an e-mail address or a long number is never
  kept. Settings → Search → Site search turns it off, sets how long it is kept and clears it, and
  `crombolo site-searches list`, `settings` and `clear` do the same, here and with `--profile`.
- **Site search shows whether it is ready, and how a reload is going (story 629).** Settings → Search →
  Site search has Reload, which moved from Settings → Caching, and counts the pages done. Visitors go
  on finding every page meanwhile. `crombolo index list` says the same.
- **Site search through Typesense (story 596).** `@crombolo/typesense` answers visitors' searches from a
  Typesense server you run: a mistyped word, other forms of a word, synonyms, and how many results each
  type, tag or date range holds. Name it in `crombolo.config.ts` and it fills itself. `docs/search.md`,
  "Typesense", says how to run it, what it holds and the memory it needs. A site that does not name it
  searches as before.
- **Synonyms (story 596).** Where site search takes them, Settings → Search → Synonyms says which words
  mean the same, and Insights → Site searches has Add synonym beside each phrase. They are held in
  a workspace and carried in a change. `crombolo synonyms list`, `add`, `update`, `remove` and `check` do
  the same, here and with `--profile`.
- **Counts by date (story 596):** `published:<from>..<to>` beside type and tags, in `search()`, the
  Delivery API and `crombolo search --count`, where the search provider gives counts.
- **`crombolo index list` and `index rebuild` take `--profile` (story 596),** and `index list` names what
  answers each index and whether it responds.
- **A private way to report a security flaw (story 621).** `SECURITY.md` says where, what to send and
  when to expect an answer, and `docs/operations.md` how to hear of a security release.
- **Pages changed in a workspace from the command line (story 627).** `crombolo content` takes
  `--workspace "Spring"` to show, make, change, publish, unpublish, move, copy, sort and delete pages,
  and to change their blocks, in an open workspace. The site stays as it is until that is merged.

- **Search indexes shows site search too (story 277),** with each index's health and what is stored for
  a result, whichever service answers.
- **Two pickers of several (story 277):** pages (`multiple-document-picker`) and members
  (`multiple-member-picker`), each with a minimum and a maximum. A member picker can be limited to some
  member types.
- **A group may be kept from the fields every language shares (story 277).** Someone who translates a page
  then changes their own language and nothing else. Set it in Users, in the group's file
  (`sharedFields`) or with `crombolo users groups update --no-shared-fields`.
- **A group may work in one folder of blueprints (story 277),** set in Users, in the group's file
  (`blueprints`) or with `--blueprints-start-at`.
- **Folders of data types and of page, media and member types can be moved (story 277),** and folders of
  blueprints.

### Changed

- **The back office is on Umbraco 19 (story 277),** with its fixes and its new look in places.
- **Document Blueprints are in the Library (story 277),** no longer in Settings. Old addresses forward.
- **You are signed out after 80 minutes of doing nothing (story 277).** The back office asks before it
  happens. Using it keeps you signed in.
- **Breaking: data types have the editors and settings of Umbraco 19 (story 630).** A minimum and a
  maximum are one range, and a dropdown, media picker or link picker of one, a slider with two ends and
  a label that is not text have an editor of their own. The upgrade converts every data type, in
  workspaces too. Pages, templates and the Delivery API's answers stay as they are. Type files,
  bundles, changes and extensions in the old format are still read. `docs/data-model.md` has the
  table.
- **A block editor's minimum counts once a block is added (story 630),** as in Umbraco 19. A property
  with a minimum can be published empty unless it is required.
- **The Inbox is one list (story 632).** Pills choose approvals, form entries or comments, and *For you*,
  *Everything* or *Done* which of them. The chosen item opens beside the list, and deciding it opens the
  next. An approver sees what a page changes, before and after, and approves or sends it back
  there. The tree is gone; addresses from before open the same things. `crombolo inbox` takes `--show`,
  `--kind` and `--form`.
- **Member types are in Members (story 633),** below Members and Member Groups, for whoever holds Members
  and Structure. Old addresses open there. Where a site names its live site, Members is that site's, so
  the types stay in Settings.
- **The Library's elements fill the side,** with blueprints folded at its foot. Either folds by its heading.
- **Translation's side does the same,** with the dictionary filling it and languages folded at its foot.
- **Save comes first in a page's buttons,** then Save and Preview.
- **Every tree's heading is the same height** across the back office.
- **Translation opens on Items,** the dictionary's list, which was called Dictionary overview.
- **The code editors fill the screen:** a form's Template and Source, shared components, stylesheets, scripts
  and a data type's Source, as a content type's do. Insert and Query builder sit below the file's name.
- **SEO & sharing is an item of its own in Settings (story 629),** beside Search. Its values are as they
  were. The page for addresses that do not exist is in Settings → Content settings → URLs.
- **`crombolo index list -o json` has `siteSearch` beside `items` (story 629).**
- **A search service that is down no longer breaks the page that searches (story 596).** `search()` answers
  no results and `unavailable: true`, and the Delivery API 503. Such a search is not counted in Insights.

### Fixed

- **Back-office search stays up to date while a site's own search service is down (story 596).** What
  editors saved was not found until it was back. One page the service kept refusing also held up the
  others.
- **A page made in your own workspace is found by its path (story 627),** where the site requires a
  workspace. `crombolo content show` and `update` said there was no such page.
- **A page can be copied in a workspace (story 627),** with the pages below it, from the back office and
  the command line. It was refused there. Copying a page below itself, with its pages, no longer
  copies its own copy.
- **A page or media item moved and then moved back in a workspace stays where it was (story 627).** The merge used
  to move it all the same, from the back office too.
- **`crombolo commerce match --workspace` refuses a workspace it should not write into (story 627):**
  one already merged, one staged from another site, or one you are not in.
- **An extension's data types and media types are known as its own.** Each says whose it is where it is
  edited, an upgrade says which were changed here, and they go when the extension is uninstalled. A
  data type the site's own types use stays until they no longer do. Extensions already installed are
  brought up to date when the site starts.
- **Settings → Search underlines the tab that is open.** It was always the first.
- **A page stays live when its type starts varying by language (story 628).** It lost its text, then its
  address once another language was published. Each page now becomes a page in the default language,
  live if it was, when the type is saved in the back office, by `crombolo types` or by a schema sync.
- **Merging a workspace publishes only the languages published there (story 628).** Publishing one
  language of a page also published the drafts of its other live languages, and put back one taken
  down in the site meanwhile. Where both sides changed the same language that way, the merge asks.
- **`crombolo content update --culture` asks for `--name` (story 628)** when the page is not in that
  language yet. It saved the text with no page to show it.
- **A renamed or moved page always redirects from its old address.** On a busy site, or one with many
  pages, the redirect could be missed and the old address answered not found.
- **Saved e-mail settings are used at once.** A server reading them as they were saved could keep the
  old ones for a while.
- **`crombolo schema check` no longer warns that a required property has no value (story 628)** where
  the change itself brings the value across.

### Migrations

- 129 `AddSiteSearchPhrases`: a table for what visitors search for, and the `insights` section given
  to every group that has Content.
- 130 `AddDefaultLanguagePages`: a page with no language, of a type that varies by language, is given
  the default one.
- 131 `ConvertDataTypeSettings`: every data type's editor and settings in Umbraco 19's format. It is a
  contract, which makes this release breaking.
- 132 `AddSearchQueueOutside`: what a search provider outside the database has missed.
- 133 `AddSearchSynonyms`: a table for words that mean the same in site search.

- 134 `AddGroupSharedFieldsAndBlueprints`: whether a group changes shared fields, and its blueprint folder.

### Upgrade notes

- **Everyone reloads the back office after the upgrade (story 277),** and whoever signed in more than 80
  minutes before signs in again. Save open work first.
- **Check who should work with blueprints (story 277).** Groups with Components, and administrators, keep
  every blueprint. Any other group starts with none: its people still start pages from blueprints, but no
  longer make one from a page until the group is given a folder.
- **An extension whose back-office code reads a token (story 277),** with `getLatestToken()` or
  `makeRefreshTokenRequest()`, must send its requests with the browser's own sign-in instead
  (`credentials: 'include'`). `docs/bundles.md` shows how.
- **Remove `versionCheckPeriod` from `crombolo.config.ts` (story 277).** Nothing reads it since Umbraco 19's
  back office stopped asking.
- **A script that calls the Management API (story 277):** `indexer` and `searcher` are now `search/indexes`,
  `search/rebuild` and `search/search`; `help`, `server/upgrade-check` and `POST redirect-management/status`
  are gone. The ids `crombolo users sessions` lists are new ones.
- **Back up, and stop every server of the release before, before upgrading (story 630).** They cannot
  read the data types this release writes. Going back to an earlier release needs the backup.
- **Look at the block properties the upgrade names (story 630).** `crombolo upgrade check` and
  `crombolo upgrade` list each Block List and Block Grid with a minimum that is not required, as it can now be
  published empty. Require the ones that must have something in them.
- **If your site has a search provider of its own (story 596),** have its search page say when
  `unavailable` is true. The provider itself needs no change.
- **Run `crombolo upgrade definitions` when it suits you (story 630)** to write your type files in the new
  format. They work without it.
- **A script that reads `crombolo types show`, `types editors` or a stored data type (story 630)** finds
  the new editor names and settings. The back office's own API answers with them too.
- **If you made a page type vary by language before this release, look through its pages (story 628).**
  A page with no language is put right. One that lost the default language when another was published
  has its name back as a draft: check it and publish it.
- **Where a site requires workspaces, `crombolo content publish`, `unpublish`, `unschedule`, `move`,
  `copy`, `sort` and `delete` now act in your own workspace (story 627),** as `new` and `update` already did.
  A script that changed the live site this way has to merge the workspace as well: `crombolo
  workspace merge`. Sites with `CROMBOLO_WORKSPACES_REQUIRED` unset are not affected.
- **Counting is on after the upgrade,** kept for 12 months. To leave it off, set
  `CROMBOLO_COUNT_SEARCHES=false` before upgrading. A name somebody typed into your search can show
  in the list, so check what your privacy notice says.
- **Every group with Content is given Insights.** Take it from a group in Users if it should not see
  the list. A group declared in a file has only what the file names: add `insights` to it.

## v0.102.0 — 2026-12-16

Tried beside 0.101.1.

Harbourstone can sell from a real Shopify store, with customers signing in to see their orders. The
Crombolo demo has the guides and walkthroughs. Blueprints kept in folders move between sites, and a
change of hundreds of pages is staged and merged in seconds.

### Added

- **Shopify apps made since 2026 work (story 578).** Shopify no longer gives a new app a
  permanent token. `shopify({ app: { clientId, clientSecret } })` takes the app's client ID and
  secret instead, and renews its tokens itself. `crombolo commerce stock` takes the app that may
  write as `SHOPIFY_WRITE_CLIENT_ID` and `SHOPIFY_WRITE_CLIENT_SECRET`. A site with an
  `adminToken` needs no change.

- **The Crombolo demo leads editors and developers through it (story 611).** Its header has a menu
  for each, and every feature page shows the rest of its path, with Back and Next. The home page,
  the two role pages, Getting started and Documentation lead on from one to another, in English and
  Spanish, and every feature has a screenshot. The features list is filtered by who a feature is
  for, so an old `?category=` link shows them all. A site already made from this template is not
  changed.
- **The guides are in the Crombolo demo (story 612).** Documentation has the eleven guides and a
  page for each template, in English with Spanish titles, and search can keep to the documentation.
  They are on the live site only: a site made with `init --template demo/crombolo` does not carry
  them.
- **Walkthroughs a developer picks by topic (story 613).** The Crombolo demo has a Walkthroughs
  section: Your first site, then Pages and blocks, A contact form, Work in a workspace, Editors and
  approvals, Webhooks and Ship the site, each needing only the first. Every one is followed by a
  test on both databases before a release. They are on the live site only, as the guides are.
- **One site about Crombolo (story 614).** The product site, `sites/crombolo`, is gone, and a
  release publishes the Crombolo demo in its place. Addresses under `/docs` and `/developers` open
  the same pages there. The `demo/crombolo` template now depends on React, which the walkthroughs
  use. A site already made from it is not changed.
- **Harbourstone has an Account page (story 578).** In `demo/harbourstone`, customers sign in with
  their store accounts and see their orders and addresses, once the store's customer accounts are
  set. The sample shop has none, so the page is not linked there.

### Changed

- **A large change is staged and merged in seconds (story 615).** Its pages are saved together, not one
  at a time. With the database 2 ms away, 437 pages of 10 values took about 42 seconds to stage, past
  the 30 a request may take, and now take under 2. Merging them took 36 to 50 seconds and takes
  about 2. Saving a single page sends fewer queries too.

### Fixes

- **Blueprints in folders move with the rest (story 616).** A whole-site export left them out
  without a word. Exports, imports and changes now carry them with the folders above them, and the
  folders a site lacks are made by the import, or by the change's merge.
- **`crombolo site export --subtree … --with-blueprints` carries the blueprints (story 616).** It
  added none.
- **A blueprint or Library item can be made in a folder from a workspace (story 616).** It was
  refused: "The parent could not be found."
- **Undoing an import takes away the blueprints it made (story 616).** They were left behind.
- **`crombolo commerce stock` fills a Shopify store (story 578).** It stopped at the first product,
  as Shopify's 2026-10 API had changed how stock is set.
- **Product photos show in the product picker (story 578).** The back office refused images from
  Shopify's address, so each was shown as broken.
- **A price changed in the shop does not go back to the old one (story 578).** For some seconds after
  a change Shopify may still answer with the old price, which a page then kept. Crombolo now looks
  again about 30 seconds later.
- **Signing out works with Shopify (story 578).** A customer who signed out of the site was left on
  a Shopify page saying "Invalid id_token". A customer already signed in when the site is upgraded
  is signed out of the site alone.
- **`crombolo commerce connect` waits for the shop (story 578).** It gave up after three seconds
  and said it had failed, though the shop went on to subscribe the site.
- **A damaged cart cookie is an empty cart (story 578).** With Shopify it was shown as the shop not
  answering.
- **A merge's pages are served with its templates from the first visit (story 609).** The first
  visitors to pages of a type the merge brought were told they did not exist, and those to a page
  whose template it changed saw the old one.
- **Undoing a merge finishes, or changes nothing (story 608).** Where the merge brought a page type
  and a page of it, the undo put the page in the recycle bin, failed, and could not be tried again.
  It now takes the type and template away too. If another page has the type, it is refused, naming
  that page.

### Migrations

- 128 `AddCommerceIdTokens`: a column for the shop's ID token of a customer's sign-in, sealed as its
  other tokens are.

### Upgrade notes

- If you keep blueprints in folders, a site file exported before this release does not have them:
  export it again. A site on an earlier release refuses a bundle that has a blueprint folder.
- A change whose undo failed before this release is still marked as reverted. Its page is in the
  recycle bin, and its type and template are still there: remove them by hand if they are not
  wanted.

## v0.101.1 — 2026-12-16

Tried beside 0.101.0 and 0.100.1. The server of 0.100.1 cannot restart on the upgraded database.

Changes of many pages move between sites in seconds, and changes staged one after another merge
as one.

### Changed

- **A change of hundreds of pages moves in seconds (story 607).** Exporting, staging, previewing
  and merging one asked the database about each page in turn, so with a database on another machine
  the connection could close before the answer came. They now read pages in sets. These four
  requests may also wait 30 seconds for an answer, where the limit was 10.
- **A merge no longer slows down with the square of its pages (story 607).** Each page it edited was
  checked against everything else the workspace held.
- **A command cut off while a site stages or merges says it may still be running (story 607),** and
  how to see whether it finished.

### Fixes

- **Changes staged one after another find what the earlier ones brought (story 606).** A block
  whose type was only staged was refused as missing. A section made, deleted and restored by three
  changes left its child pages at the top of the tree, and the merge could never go ahead.
- **A page made in a workspace can be deleted from the back office (story 606).** It was refused as
  not found. The pages beneath it go too, and the confirmation says how many; they used to be left
  at the top of the tree, stopping the merge.
- **A page whose parent was deleted no longer stops the merge once you move it (story 606).**
- **A change that brings page types of its own is refused if one of its blocks is of a type nobody
  has (story 606).** It was staged without a word.

### Migrations

None.

### Upgrade notes

- If a proxy stands in front of your site and you move large changes, let it wait at least 30
  seconds for an answer.

## v0.101.0 — 2026-12-15

Tried beside 0.100.1. The server of 0.100.1 cannot restart on the upgraded database.

Pages go out for translation and come back to be reviewed, and site search narrows by type, tag
and date. Members-only pages stay closed when an imported site is moved on as a change: if you
have done that before, read the upgrade notes.

### New

- **Send pages for translation, and review what comes back (story 585).** A page's Info tab
  says which languages are up to date and which are behind, and by what. Send a page, the pages
  below it, a selection or the dictionary. Each language is a job with an XLIFF file for your
  translator. The translated file opens a workspace, where it is corrected and merged as any
  other. Jobs are on the Translations screen, and in `crombolo translation`. It needs
  workspaces and a second language.
- **Site search narrows by tag and date as well as page type (story 588).** In a template's
  `search()`, the Delivery API and its client. Tags are by property, such as Topics or
  Audience, and the date is when the page was last published.
- **Leave a page type or a property out of site search from the type editor (story 588),** and
  from `crombolo types update --no-site-search` and
  `crombolo types property update --site-search off`.
- **Clear site search from Settings → Caching (story 588),** or with `crombolo index clear`.
  Every page is indexed again at once.
- **`crombolo search <query>`** answers what a visitor would find, here and on a hosted site
  (story 588).
- **Search providers** can take the new filters, and answer counts (story 588). One written
  before this release keeps working, and a search using a filter it doesn't know is refused.

### Changed

- **Restoring an old version allows for a page type that has changed since (story 599).** A
  property added since keeps its value; it used to be emptied. Text that is now by language goes
  to each language restored, and text that is now shared takes the default language's. A value
  that can't be used any more leaves the one there now. The History tab lists all of this
  before you restore, and the comparison shows properties no longer on the page.
- **`crombolo content rollback --dry-run`** says what a restore would change, and changes
  nothing. The same lists are in its JSON output, here and on a hosted site (story 599).
- **`crombolo schema check` and a merge say how many pages lose another language's text** when a
  property stops varying by language (story 599).
- **Two people can change different languages of one dictionary item, or of a block list every
  language shares,** in separate workspaces, and merge both (story 585). It was a conflict.

### Fixes

- **A page only members may see stays that way when an imported site's change is moved to another
  site (story 604).** The change carried no rule and gave no warning, so the page was open to
  everyone where it was merged. The same is fixed for a whole site staged with
  `crombolo changes stage`, and for edits since a date. See the upgrade notes.
- **A change may remove a page type together with its last pages (story 604).** It was refused,
  though a direct import allowed it. A page of the type that the change doesn't delete still stops
  it, and is named.
- **Undoing an import or a merge puts back who could see each page (story 604).**
- **What a merge says you should know is shown (story 604):** on the merge screen, and by
  `crombolo workspace status`, `push` and `pull` and `crombolo changes stage`. The server said it,
  and nothing showed it.
- **Changing whether a property varies by language keeps its text (story 599).** The text
  vanished from every page, and the next save of a page cleared it. Now each language starts
  with the shared text, or the default language's text becomes the shared one, in drafts and on
  live pages. Where a setting was changed before this release, restore a version from before
  the change to bring a page's text back.
- **A value conversion reaches old versions, and a live page with a newer draft (story 599).**
  Only the latest value was converted, so the live one could go blank.
- **Rolling back keeps working for a site with page types of its own (story 601).** A server
  refused to start on a database a newer release had upgraded, even where the upgrade only
  added. Rolling back to this release or a later one works; see the upgrade notes for one before.

### Migrations

- 125 `AddSiteSearchFilters`: a table and a column for site search.
- 126 `AddTranslationJobs`: three tables for translation.
- 127 `AddPropertyAfterVersion`: a column for which version a property came after.

### Upgrade notes

- **Check your members-only pages if you have moved an import to another site as a change**
  (story 604), staged a whole site with `crombolo changes stage`, or moved edits since a date. On
  the site that received it, make sure those pages are still closed, and set who may see them
  where they are not.
- **Upgrade the site a change is made on before moving one.** An import made before the upgrade
  still lacks its rules: moving it names each page to close by hand. A site on 0.100.1 or earlier
  sends neither the rules nor the warning.
- **Going back to 0.100.1 or earlier after this upgrade needs the backup taken before it**
  (story 601), where the site has page types of its own: those servers refuse the upgraded
  database, as they have since rolling back was added in 0.88.0. Nodes of an older release that
  are already running carry on, so upgrade them rather than restart them. An older renderer
  (`CROMBOLO_ROLE=web`) does restart.
- Every page is indexed again after the upgrade. Search answers meanwhile, but a tag or date
  filter finds a page only once it has been.
- A language translated before the upgrade says it is not tracked until it is marked up to date,
  by hand or with `crombolo translation mark`, or sent once. Sent for the first time, all of
  its text goes.

## v0.100.1 — 2026-12-15

Two fixes to what goes live: a page whose blocks came from content files keeps them when it
is edited, and a site whose content is locked takes what was approved where it was made
without asking again.

### Fixes

- **Blocks from content files stay on the page when it is edited (story 597).** Since 0.85.0,
  editing such a block list in the back office, on a page that varies by language, and
  publishing it left every block in it off the page in that language. The blocks were kept
  but marked as shown nowhere. Pages already blanked show them again once upgraded, with
  nothing to save or publish.
- **A site whose content is locked doesn't ask again for what was approved where it was made
  (story 598).** With the same workflow on both sites, an approved page arrived as a draft and
  waited for approval on a site where nobody works. Approved take-downs and scheduled times
  waited too. A page no workflow covers where it was made, and a workspace sent before it was
  merged, are still asked about.
- **Restoring one language of a page from its history keeps the other languages' blocks
  (story 597).** They could be hidden where a version did not say which languages its blocks
  show in.
- **`crombolo content block` keeps which languages a list's blocks show in (story 597).**
  Changing one block made every block in the list show in every language.
- **A new Next.js site's `dev.ts` no longer shows "Cannot redeclare block-scoped variable
  'stop'" in the editor.**
- **The Crombolo demo's feature list still finds a feature by category** after it is edited in
  the back office.

### Upgrade notes

- **No migrations.**
- **Look over pages rebuilt by hand because their blocks vanished.** If the old blocks are still
  in the list, they show again beside the new ones.
- **Where one site's content is made on another, upgrade both.** The locked site still asks
  about a change sent by a site older than 0.100.1.
- **For a Next.js site made earlier,** add `"moduleDetection": "force"` to the `compilerOptions`
  of its `tsconfig.json` to clear the `dev.ts` warning.

## v0.100.0 — 2026-12-15

A page's history in a tab of its own, by language, with any version compared and restored
whole or in part; comments beside the page, and an Inbox that counts what waits for
you; approvals that reach other sites as they were given; and a revert that
leaves the site serving what it served.

### Back office

- **A History tab on each page and Library item (story 592).** It lists every version with
  what it changed in each language, what is live where, the unpublishes, schedules and
  approvals between them, and the saves cleanup removed. Pick a version to compare it with
  the draft or another, the changed words marked, and restore it as a draft: whole, one
  language, or the properties you tick. Restoring names any unpublished changes it would
  replace first, and refuses a language you may not edit. It replaces the History box on the
  Info tab and its panel.
- **Approvals is now the Inbox (story 595).** Its tab shows how many approvals and form
  entries are waiting for you, and the number changes as they arrive and are decided. *For
  you* has a row for each, saying what is asked, by whom and when. Old addresses still open
  it, and who may see approvals and form entries does not change.
- **Comments on a page and its fields (story 583).** The Comments panel, opened from the
  header, holds a page's conversation: comment on the page or a field, reply, mention a
  colleague with @, resolve and reopen. A field with open comments shows how many. Each
  workspace has its own conversation, deleted when it is merged or discarded; a merge names
  the pages with open comments first. Comments never reach the site or another site.
- **Mentions and replies arrive in the Inbox (story 583)**, and count on its tab until read.
  Opening one opens its page at the comment, in its workspace. The Inbox now shows to
  everyone who has Content. E-mails of them are off until you turn them on in your profile.
- **Cleanup keeps the history whole (story 592):** every version ever live in a language, one
  an approval was given for, or one a change records, is kept; each save it removes leaves a
  record in the history.
- **Umbraco's own rollback dialog restores the one language it asks for (story 592)**, as
  `?culture=` on the Management API's rollback now does.

### Command line

- **A page's schedule, seen and cleared (story 591).** `crombolo content show` lists when
  each language of a page publishes and unpublishes, here and with `--profile`, and
  `crombolo content unschedule` clears it: every time, one language with `--culture`, one
  of the two with `--only`, or a branch with `--descendants`.
- **What is waiting for you (stories 595 and 583):** `crombolo inbox` lists the approvals,
  form entries and unread comments waiting for the person signed in, here and with
  `--profile`. `crombolo inbox read` marks comments read, and `crombolo inbox email` turns
  their e-mails on or off.
- **Comments (story 583):** `crombolo content comments` lists a page's threads, and
  `crombolo content comment` starts or answers one, with `edit`, `resolve`, `reopen` and
  `delete`.
- **Dictionary items renamed, moved and removed (story 591):** `crombolo dictionary
  rename`, `move` and `remove`, each audited and heard by every node of a running site.
  `remove` takes the items below only with `--children`.
- **History by language, compared and restored in part (story 592).** `crombolo content
  history` lists each version's changes and the removed saves and events, `--culture`
  following one language; `crombolo content history compare <page> <version> [<version>]`
  compares two versions, or one with the draft; `crombolo content rollback` takes
  `--culture` and `--property`. Each takes Library items as `library:/…`, and `--profile`.

### Changes

- **An approved page arrives published (story 593).** An approval now passes on a change
  of its own after the editor's: the page as the approval left it, published, taken down
  or timed, made by the editor and naming the approver. Before, the editor's change was
  all a host got, and its page arrived as a draft when the editor worked in their own
  workspace, or after a direct edit, and stayed live after an approved take-down.
- **A change waiting for approval no longer goes live elsewhere (story 593).** A merge
  from a person's own workspace, taken by another site before it was approved, published
  the editor's content there. It now arrives as a draft, and the approval's change
  publishes it.
- **A page named like a type is no longer refused** when a change brings it to another
  site: "was made here too" compared it with the type of the same name.
- `crombolo workspace pull` brings an approval's change with the others.
- **Reverting an edit keeps a live page live (story 594).** Reverting a change made
  straight in Shared took its pages off the site. Each language now serves again what it
  served before the change, and one that was not live is taken down.
- **A revert no longer publishes a waiting draft (story 594).** Reverting a merge or an
  applied bundle put a page's unpublished edits live, and in every language. They come back
  as the draft they were. This holds in the back office, for `crombolo revert` and for
  `crombolo site revert`.

### Migrations

- `AddVersionHistory` (122): `content_version_language`, `content_version_record` and
  `content_version_record_change`.
- `AddChangePublishedBefore` (123): `change_published_before`.
- `AddPageComments` (124): `page_comment_thread`, `page_comment`, `page_comment_told` and
  `page_comment_email`.

### Upgrade notes

- Nothing to do for the history. Versions from before the upgrade show the languages their
  values name; which languages an earlier publish covered was not recorded. Saves cleanup
  removed before the upgrade left no record.
- A host listening for `Crombolo.ChangePublished` gets two per approved page: the
  editor's change, then the approval's. One that takes each change it is told of, in
  order, needs nothing more. Approvals made before the upgrade are not passed on again.
- Where changes are passed on as the person who made them, the editor now needs
  `Crombolo.Workspace.Merge` on the receiving site too. Before, only the approver did.
- The three migrations only add tables, and run with the upgrade.
- Everyone with Content now has the Inbox tab, for comments. What else it holds shows only to
  who could see it before.
- Cleanup now keeps every version that was ever live, so a site that publishes often holds
  more versions than before.
- Changes made before the upgrade did not record what each language served, and are reverted
  as before: an edit's revert takes a live page down, and a merge's or a bundle's publishes
  the draft it found, in every language. Check those pages after reverting one.

## v0.99.3 — 2026-12-14

### Fixes

- **S3 media: a refused request is an error, not missing media.** Wrong credentials, a
  bucket that does not exist or a denied read made every file look absent; now it is
  reported as the failure it is. Only S3's "no such key" reads as missing.
- **An extension installs from the registry it was read from.** With
  `CROMBOLO_NPM_REGISTRY` set, an install from the Marketplace or the command line read the
  package's details there but downloaded it from npm's own registry, so a private registry's
  package failed to install, or its integrity check did.
- **`crombolo extension upgrade` says what a refused version asks for:** each permission
  the installed one was not granted, and the `extension install --grant` line that installs
  it.
- **`crombolo workspace sync` lists each file left in conflict** by its path; `-o json` gives
  the paths as its spec says, not the site's own conflict records.
- **A bad flag value is a usage error.** `--limit abc`, or any number flag given something
  that is not one, exited 1 as an internal error; it exits 2 now.
- **`crombolo workspace unshare`** of someone not in the workspace exits 5 (not found), not 1.
- **`crombolo media fetch -o json`** declares the `problems` it gives: why each file could
  not be fetched.
- **A form saving submissions as pages always goes through the site's own operations,**
  recorded and announced as a page made in the back office is; the direct write that
  bypassed them is gone.

### Testing

- Tests now cover Azure and S3 media storage against stand-ins of each service, a
  bundle's content sets merged, reading a repository from GitHub, crops in the Delivery
  API, a page's publish schedule carried through content transfer, block settings, grid
  sizes and areas in content files, key-signed tarballs, and the release scripts' checks;
  and the 33 commands no test ran: `remote trust`, `remote approve|decline|job`, every
  `extension` command, `workspace unshare|sync|pages|address`, `keys list|trusted|untrust`,
  `agents link|unlink`, `events status|failed`, `users runs|revert`, `members runs`,
  `media fetch`, `maintenance resume`, `domains list` and `site check-code`.

### Upgrade notes

- Nothing to do. A site on S3 that was quietly answering "missing" for a refused read now
  shows the error: check its credentials if media stops loading after the upgrade.

## v0.99.2 — 2026-12-14

### Changes

- **A site open only to its users takes its shop's notices.** With `siteAccess: 'users'`,
  the shop's signed change notices were refused, so a staging copy's prices and stock waited
  for the minute's re-read, and subscribing it pointed the shop at an address that refused.
  A signed `POST` to `/crombolo/commerce/webhooks` is now taken with no session; nothing else
  is opened (580).

## v0.99.1 — 2026-12-14

### Changes

- **A shop stocked from a catalogue file.** `crombolo commerce stock catalogue.ts` writes a
  file's collections and products (`defineCatalogue`, from `@crombolo/crombolo`) into the
  site's shop, matched by handle: what is new is added, what differs is updated, and nothing
  the file does not name is touched. A new variant's stock is set from the file;
  `--reset-stock` sets the rest; `--dry-run` writes nothing. It is an optional connector call,
  `stock()`; the sample connector and Shopify have it. **Shopify's has not yet been run
  against a real store,** only against Shopify's documented answers: try it on a development
  store first. It needs its own Admin API token with `write_products`, `write_inventory` and
  `write_publications`, as `SHOPIFY_ADMIN_WRITE_TOKEN` (578, [commerce.md](commerce.md#stocking-the-shop)).
- **The Harbourstone demos' catalogue is a file,** `catalogue.ts` beside `shop.ts`, ready to
  stock a store with (578).

### Upgrade notes

- `SampleCatalogue`, `SampleVariant` and `SampleCollection` are now the catalogue's types. A
  sample variant with `stock: 0` is sold out.

## v0.99.0 — 2026-12-14

Commerce: a site sells what a platform such as Shopify holds, with the checkout the
platform's (Epic V, [commerce.md](commerce.md)). A site that names no shop is unchanged.

### Changes

- **Users listed and shown on another site.** `crombolo users list` takes `--profile`, and
  `--group`, `--find` and `--state` here or there; the new `crombolo users show <who>` gives one
  user. Both need the Users section, as in the back office. The remote protocol lists users at
  `GET …/users` (capability `users-list`), and `?find=` still answers one (577).
- **A merge no longer asks to accept unpublished Shared changes that aren't there.** A page
  taken down in Shared, then published again by a workspace's merge, was named as also
  publishing changes made in Shared that were never published, even when Shared had none.
  It is now named only when there are some. Merging two workspaces one after the other is
  tested case by case (564).
- **A site can name its commerce platform.** `commerce` in `crombolo.config.ts` takes a
  connector, the interface pickers, templates and the cart will be built on; every call to
  it is cut off after three seconds. `@crombolo/commerce-sample` is a platform held in
  memory to try it with, and `commerceConnectorConformance` checks a connector of your own
  (565, [commerce.md](commerce.md)).
- **Editors pick products and collections.** Two data types, `Crombolo.Commerce.Products`
  and `Crombolo.Commerce.Collection`, search the site's shop as the editor types and store
  references only. They are offered only on a site that names a shop (566).
- **Prices and stock are never long out of date.** A template reads the shop with
  `site().commerce`; each node keeps an answer for a minute (`commerceCache`,
  `CROMBOLO_COMMERCE_CACHE_SECONDS`), drops it at once when the shop posts to
  `/crombolo/commerce/webhooks`, and shows one up to a day old when the shop is down. A
  page that read a product carries its purge tag, and `Crombolo.CommerceProductChanged`
  and `CommerceCollectionChanged` say which tags to purge. `crombolo commerce connect`
  subscribes the site (568).
- **A visitor fills a cart and checks out.** `crombolo commerce add` writes `<AddToCart>`,
  `<Cart>`, `<CartLink>` and the cart's actions into the site, with their browser parts
  plain or as React (`--react`), each working without JavaScript. The cart stays on the
  platform; Crombolo keeps its id in one cookie, `__Host-crombolo-cart`. A built-in Cart
  page type, offered only on a site that names a shop, is always private. Browser code
  imports `reviveActions` and action types from `@crombolo/crombolo/client` (572).
- **A template reads a page's products.** A product picker's value is the products it
  names, `await model.value('featured')`, and a collection picker's the collection with a
  page of its products, typed from the type's file. A page and its blocks make one call
  to the shop. Prices are in the culture's country, or the one `commerceMarkets` maps it
  to. The shop's description markup is made safe. `model.references(alias)` gives the
  references as stored. The Delivery API expands them with `expand=properties[...]`.
  `crombolo commerce add` also writes `<Price>` and `<ProductJsonLd>` (567).
- **Shopify.** `shopify({ store, storefrontToken, adminToken, webhookSecret })` from
  `@crombolo/shopify` names a Shopify store: pages, collections and the cart from its
  Storefront API, in the visitor's market, the picker from its Admin API, drafts included,
  and its webhooks checked and mapped, a stock change to its product. A throttled call
  says the shop is busy; a version Shopify no longer serves is logged at start. The
  tokens stay on the server (569, [commerce.md](commerce.md#shopify)).
- **An administrator sees how the shop is connected.** Settings, Commerce says whether the
  shop answers, the version it is read with and when that ends, whether each change
  notice is sent to the site and when it last arrived, and the hour's failed requests,
  with a button to subscribe again. It lists the pages holding a product or collection
  that is gone, a draft or not offered, and the products in use. A picked product says
  which other pages use it. With no shop named, the card says how to name one (574).
- **A site from Umbraco Commerce points at its products.** `crombolo commerce match --by
  sku --property <alias> --into <alias>` sets each page's product picker from the SKUs it
  holds, reporting pages it could not match and SKUs on more than one product. It keeps a
  page already holding other products unless `--replace` is given, and on a site requiring
  a workspace writes into one of its own (575).
- **Every product has a page.** A Product catalogue page, offered on a site that names a
  shop, answers an address beneath it for every product the shop offers, by its handle,
  with the site's `productCatalogue/product.tsx`. A page beneath it whose product picker
  is set to take its product's address answers there instead. The sitemap becomes an index
  of pages and products, a renamed product is redirected from its old address, and a
  catalogue moved takes its products along. `site().commerce.productUrl(product)` gives a
  product's one address (570).
- **Visitors browse and search the shop.** `site().commerce.listing(collection)` and
  `search(words?)` answer a page of products with the filters the shop offers, counted, as
  the page's address chooses them (`?size=1-kg&sort=price-ascending`), with `href()` for
  each change and the next page. A page whose address chooses nothing is kept as any page;
  one that chooses is the visitor's. The Delivery API answers `commerce/listing` and
  `commerce/search`, and the delivery client `listing()` and `productSearch()`.
  `crombolo commerce add` writes `<ProductFilters>` and `<Pager>` (571).
- **A customer signs in with their shop account.** `memberIdentityProviders:
  [shopCustomers()]` signs customers in through the shop as members. The shop's tokens are
  kept sealed on the server and refreshed, a cart begun signed out becomes theirs, and
  `site().commerce.customer()` reads their orders and addresses from the shop.
  `@crombolo/shopify` takes `customerAccount` for the Customer Account API, and
  `crombolo commerce add` writes `<Account>`, `<Orders>` and `<Addresses>` (573).
- **A plain island keeps its children.** `<Island name>` given children rather than a
  `fallback` leaves them in place for `mount(element, props)` to enhance; a fallback is
  still cleared first. `crombolo commerce add`'s plain cart parts rely on it, and showed
  nothing in a browser without it (572).
- **The shop in the Harbourstone demos, and a cart for a front end built apart.** The three
  Harbourstone demos sell their bottlings, on the sample shop or a Shopify store named in
  `.env`: a price and Add to cart on each bottling, a Shop page with filters, products in
  search, and a cart. The Delivery API answers `commerce/cart`, and `@crombolo/delivery-client`
  and `@crombolo/next-integration` have it as `cart`, for an app that keeps the cart's id
  itself. `sampleCommerce({ catalogue })` sells a catalogue of a site's own. A content file
  may place the Cart and a Product catalogue anywhere a page may. A bundle with those pages
  imports into a site that names no shop: the import adds the two types, and the pages
  serve without products until a shop is set up (576).

### Upgrade notes

- A template that read a product or collection picker's references from `value()`
  reads them from `references()` now: `value()` is the products, awaited.
- New packages: `@crombolo/commerce-sample` and `@crombolo/shopify`, opt-in.
- `@crombolo/shopify` asks for Shopify's API version `2026-10` unless `apiVersion` is set.
  Shopify serves a version for about a year: a release at least yearly moves it on.
- Migration 120 (`AddCommerceHandles`) adds `commerce_handle`, the shop's product ids and
  handles. A site naming a shop fills it at start and once a day.
- Migration 121 (`AddCommerceCustomerSignIns`) adds `commerce_customer_sign_in`, the shop's
  sealed tokens for customers signed in through it.
- A page taken down before this release still asks once.
- A plain `<Island name>` written with children, rather than a `fallback`, now keeps them
  when it mounts: a module that drew into an empty element clears it first, or takes its
  placeholder as `fallback`.
- A site that names no shop has nothing of commerce, and nothing changes for it, unless it
  imports a bundle with a Cart or Product catalogue page, which adds those two types. To sell,
  a site sets `commerce` in `crombolo.config.ts` and runs `crombolo commerce add`
  (`docs/commerce.md`).

## v0.98.1 — 2026-12-11

### Changes

- **A bundle installs when a page carries a value its type does not have** (563). Since
  0.98.0 such a value refused the whole install, though its check said it would be left
  out. It is left out again, and named in the check's findings as before.
- **A release can be published without the browser suite.** `--skip-browser-tests` beside
  `--release` in the last commit's message skips it in CI, and lets the tag publish,
  as `--skip-load-tests` does for the load tests.

### Upgrade notes

- No migrations, and nothing to do.

## v0.98.0 — 2026-12-11

### Changes

- **A save never drops a value without saying so** (story 558). A workspace reads each type
  it hasn't changed as Shared has it now, so a property Shared gained after the workspace
  opened (merged in from another, or saved in Shared) takes a value there and keeps it
  through the merge. A type the workspace changed itself keeps its own version; a value for
  a property only Shared's has is refused, saying to update the workspace from Shared.
- A save, save-and-publish or create naming a property the page's type doesn't have is
  refused (400) with `This document's type has no property "x".`, in Shared and in a
  workspace, where it answered "Document saved" and dropped the value. Media saves the same.
- A workspace opened on a server that hasn't yet taken a merge's files takes Shared's files
  as the database lists them, not as that server's disk has them.
- **A merge that stalls does not stall the site** (story 559). A request that holds a
  content lock for more than 2 minutes is undone: everything it wrote is rolled back,
  files a merge wrote included, it answers 503 "This took too long, so nothing was
  changed. Try again in a moment.", and the node logs a warning naming the route, the
  lock and how long it held it. A request that waits more than 15s for a database
  connection answers 503 busy, in the same words as a content lock's wait, instead of
  waiting until its client gives up. On Postgres a merge holds two pooled connections,
  where it held four of the five: a lock taken inside a transaction now uses that
  transaction's connection. Fetching a CI issuer's discovery and keys gives up after 10s,
  and each call to a schema store after 30s.
- **A live item is "Newer here" only when it is** (story 560). After a release of several
  changes staged on a locked live site, its working copy marks an item "Newer here" only
  when it changed the item after the change the live site holds; the live site's published
  items name the changes a merge took with it (`change.includes`).
- **A pinned remote is read at its own address** (story 561). A profile pinned with
  `--answers-as` reads the site's discovery at the site's own address, so a host serving
  many sites' remote APIs from one origin works from the command line. Its addresses must
  still all be on the pinned host. The conformance suite takes `answersAs` for such a remote.
- **A workspace link reads its Delivery API on a closed site** (story 562), as on an open
  one; without a link, or with one withdrawn, it is refused as before.

### Upgrade notes

- A client that sends values for properties a type doesn't have now gets a 400 naming the
  first, and nothing is saved. Send only the type's properties.
- New limits, none of them a setting: a request holds a content lock at most 2 minutes;
  a wait for a pooled Postgres connection follows `CROMBOLO_LOCK_TIMEOUT_SECONDS` (15s by
  default); every Postgres transaction crombolo opens sets `statement_timeout` 5 minutes and
  `idle_in_transaction_session_timeout` 60s, which migrations lift for their own steps.
  A request that legitimately runs longer than 2 minutes under a content lock, such as a
  very large import, is now refused: split it, or run it from the command line, where
  there is no bound.
- The two Postgres limits are set per transaction, at the start of each one crombolo
  opens, so they hold behind any connection pooler; a single statement outside a
  transaction has no database-side limit.

## v0.97.1 — 2026-12-09

### Changes

- **A live-side address opens on a reload** (story 556). Reloading, bookmarking or pasting a
  back-office address on the live side (`<backoffice>/live/section/…`) opens it, where it
  answered 404; anything else under `live/` is still a 404.
- **A locked site throws away a staged change it isn't taking** (story 557). On a site with
  `CROMBOLO_CONTENT=locked`, a workspace a change was staged into, never merged and never
  opened to work in, is deleted by whoever staged it or an administrator, as on any other
  site. Every other workspace's delete is still refused there.
- **A locked site's webhook files are a change's** (story 555). Where content is locked, a
  webhook kept in the site's files is not moved, edited, given workflows or deleted, and none
  is moved into the files: each is refused in the lock's words, naming where content is
  edited. Webhooks kept in the database are made, changed and deleted as before.
- `DELETE /webhook/{id}` on a server that cannot change the site's files now answers why
  (400), where it answered 404 for a webhook kept there.

### Upgrade notes

- On a locked site, a webhook kept in the files is changed where content is made and
  arrives by a change. A webhook to change on the locked site itself belongs in its database.

## v0.97.0 — 2026-12-09

### Changes

- **A locked site takes its groups from whoever defines them** (story 552). With
  `groups.managedBy`, the clients it names create, change and delete user groups on a site
  with `CROMBOLO_CONTENT=locked` as on any other, start nodes and per-item permissions
  included; anyone else is refused ("Managed outside this site"), locked or not, in the same
  words: "This site's user groups are defined outside it: create, change or remove them
  there." Their saves write no group file, so a group made on the site where content is made
  never travels in a change, and files in `schema/user-groups/` are no longer read on such a
  site, at start or at any sync: the status check says so where some are on disk.
- **Workflows name their approver groups by alias** (story 552): `approvers: ['legal',
  'editor']`, in place of importing each group's file. The designer and `crombolo workflows`
  write them so, and a group needs no file to approve. A workflow importing its groups is
  refused wherever it is read, saying how to write it. Where groups are defined outside the
  site, the *Approval workflows* status check lists each group a workflow names that is not
  here yet: `Group <alias>: missing in this site`.
- **Switching workspace no longer reloads the back office** (story 553). Choosing a workspace
  in the switch or on the Workspaces page moves the strip and every later request at once,
  and opens the open section again at the same address; an editor with unsaved changes asks
  first, and staying leaves everything as it was.
- **Back-office code reads and chooses the person's workspace** (story 553):
  `@crombolo/crombolo/workspace` exports `currentWorkspace()` and `chooseWorkspace(key)`, and
  `crombolo:workspace-chosen` fires on `window` with `{ key, name }` at each switch. A section
  marked `meta.cromboloFollowsWorkspace` (`followsWorkspace: true` in the site's config) is
  left open and follows it itself.
- **The site's live-site handlers vouch for the person to the host** (story 554). The
  `state` and `between` handlers in a site's `backoffice.liveSite` are given `hostToken()`,
  the host token the back office would issue the person's browser, or `undefined` without
  `host`, for CI or an API client, or past their rate. A person's token is reused until a
  minute before it expires, so the handlers cost about one issue every four minutes.
  An extension's handlers are not given it.

### Upgrade notes

- **Convert every workflow's approvers to aliases by hand before upgrading** (story 552):
  in each file under `components/workflows/`, `approvers: [legal]` becomes
  `approvers: ['legal']`, and the group imports go. A site that still imports them refuses
  the workflow at sync, naming it.
- **A client that reads why a group write was refused** (story 552): on a site with
  `groups.managedBy`, refusing a group's definition now answers `operationStatus`
  `DefinedOutside`, not `ManagedOutside`, which stays for who is in a group.
- **Group files on a managed site are no longer read** (story 552): a group defined by a
  file before the site was managed keeps its last synced definition until the host changes
  it; delete the files, which the status check now names.

## v0.96.1 — 2026-12-09

v0.96.0's packages are on npm, but its Docker image was not built: the image job started
before npm served the back office's package. The release now waits for every package's
download as well as its listing. Nothing else changed; upgrade to v0.96.1 for the image.

## v0.96.0 — 2026-12-09

### Changes

- **A table made here travels in a change** (story 549). A table the site or an extension
  declares says on its step whether its rows are made on the working copy:
  `s.createTable(name, columns, { madeHere: true })`, or for an existing table a later step's
  `s.alterTable(name, { madeHere: true })`. Its rows travel in a change as
  `data/<owner>/<table>.jsonl`, a line a row, merged by row and applied touching only the
  rows the change names; rows the site's code wrote are a change of their own, recorded as
  the next edit opens or before a merge. Every other table is written on the live site and
  never travels. A site receiving rows for a table it does not have yet refuses them, naming
  it. Steps without the option keep their checksums.
- **Data: the site's own tables, read on each side** (story 549). A new Data section lists the
  tables the site and its extensions declare, by owner and by who writes them (made here, or
  written on the live site), and opens each as rows: newest first, 50 a page, sorted by a
  column and filtered on one. Nothing in it changes a row. With `liveSite` it is on both
  sides: the live side reads the live site's rows as they are looked at, nothing copied. There
  a column the owner's `anonymise` rules name shows as hidden, and a table with no rule shows
  only its count. Data is a grant of its own that no group holds to begin with, with *See
  hidden columns* beside it (the Sensitive data group and administrators have it too); the
  live site's account needs Data there, and *See hidden columns* to show them, and the live
  site audits each read that shows them, naming the person. The live site needs this release
  (the remote protocol gains `site-tables`); on an earlier one Data on the live side says it
  needs a newer release.
- **Files the live site received, added to Media by hand** (story 548). With
  `liveSite`, the live side's Approvals lists the files sent with the live site's form entries
  and the media members made there, newest first, filtered by where they came from, with
  Download and *Add to Media*: a copy made as a media item on this site, in a folder you
  pick, in your workspace where you work in one. Nothing is copied otherwise. Both sites audit
  the copy, naming the person, and a file added before says when, by whom and where. A media
  item made on the live site offers the same from Live Media. A sensitive field's file shows
  only to people with *See sensitive answers*. The live site needs this release (the remote
  protocol gains `received-files`); on an earlier one the list says it needs a newer release.
- **The inbox on each side** (story 547). With `liveSite`, Approvals is on both sides of the
  back office. This side holds the requests and the entries sent to this site's own forms,
  under its forms; *Sent here* is gone. The live side holds the live site's *Entries to
  review* and each form's entries, approved, rejected and deleted there at once, for whoever
  has Form entries. Each side counts its own, and the switcher's live entry shows how many
  entries wait there, as last learned. The live site's status answer gains `toReview`.
- **A working copy shows the live site's pages and media** (story 546). With `liveSite`,
  Content and Media are on the live side too, as published there and read-only: a page's
  values, when it went live and by which change, and its history there. Where the two sides
  differ an item says so (newer here, changed there, removed here, only there) and opens on
  this side. People see what their rights here allow. The live site's account needs Content
  and Media from the root, and the live site this release; on an earlier one it says it
  needs a newer release. The remote protocol gains `published-items`.
- **Form entries are reviewed in Approvals** (story 542). Approvals opens on *For you to
  review*: the pages waiting on you and the form entries waiting for review. Its tree adds
  *Entries to review*, every waiting entry of a form that needs approval, and *Form
  entries*, each form's entries with their filters and CSV export. An entry's files open
  from it. Approving, rejecting and reopening an entry are in the audit log. A form's
  design opens its entries there from its Entries tab, and old addresses go there.
- **Simpler permissions for forms** (story 542). The Forms place is gone: designing a form
  is Components', and saving one still needs Code. Under *Approvals* the group editor has
  *Page approvals*, as before, and *Form entries*: None, Read or Review, with *See
  sensitive answers*. A group gets the Approvals section with either.
- **A working copy shows the live site's form entries** (story 542). With
  `liveSite` (`CROMBOLO_LIVE_SITE`, story 545) Approvals reads and reviews the
  entries that site holds, live, as the person, its files included; approving runs that
  site's approve handlers. While that site isn't answering, Approvals says so, with Try
  again. Story 547 puts these on the live side.
- **`crombolo forms entries approve` and `reject`** (story 542) decide entries by id, as
  Approvals does.
- **Members held by another site go through its remote protocol** (story 542), as the rest
  of a site's dealings with another do, rather than its Management API.
- **A locked site refuses every write that isn't its own** (story 543). With
  `CROMBOLO_CONTENT=locked`, blueprints, languages, the dictionary, member types, user
  groups, form definitions, workflows, domains and the rest of what a change carries are
  refused like pages, through the back office, the Management API and the remote, saying
  where content is edited. Members, form entries, users, sign-in, emptying the recycle bin
  and applying a change are written as before. See docs/configuration.md, "What a locked
  site takes".
- **A locked site's site code reads and never writes** (story 543): `site().content`'s
  writes answer `forbidden`, saying where content is edited, and an extension's media
  capability refuses a back-office user's upload there, still taking a member's.
- **A locked site's extensions follow the site content is made on** (story 543): one is
  installed or upgraded only at the version that site has, and removed only once that site
  no longer has it, read from its remote protocol by `content.client`
  (`CROMBOLO_CONTENT_CLIENT_ID`, `CROMBOLO_CONTENT_CLIENT_SECRET`).
- **Settings travel in a change** (story 544). Search and sharing's site name, title
  suffix, default image and page-not-found page, each extension's settings, media access
  rules and item policies, and the redirects added by hand are changed in a workspace or
  in Shared, merged with the rest of a change item by item, and applied on the site it
  reaches. E-mail, the sitemap, indexing, robots.txt, secrets and the policies of what
  members uploaded stay with each site. A locked site refuses them, saying where they are
  changed. See docs/changes.md, "Settings in a change".
- **A host sets an extension's secret settings** on a locked site (story 544):
  `PUT installed/{name}/settings` in the remote protocol's `bundle-manage`, and
  `crombolo extension settings --profile`, take secret settings only there.
- **A change whose definitions don't hold together on a site is refused, saying why**
  (550). Staging, checking or applying it answers 409 with `refused: true` and each
  problem, its file, the path in it and what is wrong, where it answered "Something went
  wrong", and nothing of it is left in the workspace. A definition importing a file the
  site lacks says so: "imports ../content-types/article.type.ts, which this site does not
  have". `crombolo changes stage` prints the problems and fails as refused.
- **Types converted from an older layout are still served** (551). Where a host reports
  what the live site holds, a site upgraded from before 0.94 offered only File and Folder
  for a new page, and a page's event named the conversion among what it needs. The
  conversion now counts as served, and a type keeps its history across it, so only a type
  made since the last report is held back. A site already converted is mended as it is.
  A host reports a deploy's or a site bundle's change by its key once the live site holds
  the same files; a conversion needs nothing reported.
- **One setting names the live site** (545). `liveSite` (`CROMBOLO_LIVE_SITE`,
  `CROMBOLO_LIVE_SITE_CLIENT_ID`, `CROMBOLO_LIVE_SITE_CLIENT_SECRET`, and
  `CROMBOLO_LIVE_SITE_TIMEOUT_MS`) names the site content goes to and the account this
  site signs in there as. Its members and form entries are worked on from here, through
  one sign-in, and the back office shows it as a second side, with Members on it.
  `CROMBOLO_SIDE_NAMES` names the two sides, "This site" and "Live site" by default.
  See docs/configuration.md, "The live site".
- **The back office asks the live site only when you open it** (545). Its switcher shows
  what the last call learned; opening the live side, or Try again, checks it once, under
  the time limit, by the live site's new `status` route (`live-site` in its remote
  protocol), or by its discovery on an earlier release. Only someone who may open a
  section on the live side can ask for a check. `/health` no longer asks it every 30
  seconds: its `members` entry says what the last call learned, with its `state`.
- **An extension can say why the live site isn't answering** (545): its `liveSite.state`
  gives a reason, such as asleep, and an action, and is asked first, so nothing is sent
  to a live site it says is asleep. `liveSite.between` gives a label and link shown
  between the two sides. An extension's section can be on the live side, or on both, with
  `"side"`, and its screens are told the side they are on (`side`). See
  docs/extensions.md, "The live site".

### Migrations

- 119 `RetireFormsPlace`: takes the `forms` section and the `Crombolo.Form.Read` and
  `Crombolo.Form.Manage` permissions from every group. Groups keep the form entry
  permissions they had: "See forms and answers" is Read and "Manage forms" is Review.

### Upgrade notes

- A group that designed forms with the Forms place and "Manage forms" but without
  Components can no longer design them: give it Components (and Code, to save). Check the
  groups in your user group files too: a `forms` section and the two retired permissions in
  them are read and dropped.
- `members.source`, `members.client` and `members.timeoutMs` are replaced by `liveSite`
  (545): `liveSite.address`, `liveSite.client` and `liveSite.timeoutMs`, and in the
  environment `CROMBOLO_MEMBERS_SOURCE`, `CROMBOLO_MEMBERS_CLIENT_ID` and
  `CROMBOLO_MEMBERS_CLIENT_SECRET` by `CROMBOLO_LIVE_SITE`, `CROMBOLO_LIVE_SITE_CLIENT_ID`
  and `CROMBOLO_LIVE_SITE_CLIENT_SECRET`. So are `forms.entriesSource`, `forms.client` and
  `forms.timeoutMs` (`CROMBOLO_FORM_ENTRIES_SOURCE`, `CROMBOLO_FORMS_CLIENT_ID`,
  `CROMBOLO_FORMS_CLIENT_SECRET`). A site still setting one won't start until it is
  renamed; the message names the setting to use. `liveSite.client` is required.
- A site with a live site: upgrade the live site first, and turn on its remote
  (`CROMBOLO_REMOTE_ACCESS`, at `content` or above). Until then the members screens say
  that site needs a newer release, or that its remote is off.
- The live side reads with `liveSite.client`'s account on the live site: give it Content and
  Media from the root (546), the Form entries permissions (547, 548) and Data (549) for what
  the working copy should show. This site's own permissions then decide what each person sees.
- Data is a section no group holds at the upgrade, administrators included: grant it to the
  groups that should read the site's tables, and *See hidden columns* to those that may see
  what the anonymise rules hide.
- To show a live site's form entries on a working copy, give its `liveSite.client` account
  the Form entries permissions there; list it in that site's `forms.actorsFrom` to have
  each change audited as the person.
- A locked site (`CROMBOLO_CONTENT=locked`) now refuses languages, the dictionary,
  blueprints, form definitions and workflow set-up: make those changes on the site content
  is made on and send them in a change. To install or upgrade an extension on it, set
  `CROMBOLO_CONTENT_EDITED_AT` to that site's address and name an account there
  (`content.client`); its remote needs access level `read` or above.
- Settings now travel in changes (story 544). Nothing moves at the upgrade: the first change
  someone makes on the site content is made on afterwards carries all its settings whole.
  Where a locked site holds them differently, applying that change stops on a finding,
  `settings-overwritten`: accept it to take the content site's settings, or send the change
  back to settle them there. Set a locked site's extension secrets from its host with
  `crombolo extension settings --profile`, or in its back office.
- Tables made here (story 549): nothing moves at the upgrade. The first change someone
  makes afterwards carries each made-here table's rows whole. Deploy the code declaring a
  table on the live site before sending it rows: a change carrying rows for a table the
  site does not have is refused, naming it.

## v0.95.3 — 2026-12-08

### Changes

- **Member types are the site's settings** (story 540). They are kept in
  `schema/member-types/`, at any depth, and found in Settings under Access as "Member
  types", no longer in Components. Changing one needs Structure, not Code, and the code
  lock no longer stops it. A workspace holds none: it reads Shared's, and a member type
  saved there is refused, saying it is changed in Shared. A change no longer carries one,
  nor does an extension; a bundle carries them with the site's settings, and one made
  before reads them from where it kept them.
- **A workspace opened on a site upgraded from 0.92 can be changed and merged** (story
  541). The site's list of its files still named 0.92's TOML definitions, so every
  workspace opened after the upgrade copied them and was refused as made before 0.94, and
  each one opened recorded their removal again as a change made outside the back office.
  The list now drops what it no longer keeps as the site starts and as a workspace opens.

### Upgrade notes

- Run `crombolo upgrade definitions` on a site with files in `components/member-types/`:
  it moves them to `schema/member-types/`, and the site refuses to start until it does.
  An open workspace that changed a member type stops the command, named: merge it first,
  or pass `--discard-workspace <name>`. Its unchanged copies of member types are dropped.
- A site upgraded from 0.92 with a workspace opened since, refused as "made before 0.94":
  run `crombolo upgrade definitions` on the site. It drops the workspace's copies of the
  TOML files and keeps its own changes.

## v0.95.2 — 2026-12-08

### Changes

- **A site from a template, with the command line alone.** The README's getting started
  is now a walkthrough from an empty folder to Harbourstone running, with
  `bun add -g @crombolo/cli`, `crombolo init`, `crombolo install` and `crombolo start`;
  everything for working on Crombolo itself is in `docs/development.md`. `init` ends
  with the same commands.
- **A global `crombolo` runs the site's own** (story 533). Inside a site, the CLI
  installed with `bun add -g` hands the command to the site's own copy, so the site is
  served by the packages it was built with. Before, every page of a site started that way
  answered "Something went wrong".
- **`crombolo install` takes a site `init` made** (story 534). It held `@crombolo/crombolo`
  as a peer dependency to the CLI's version and refused every new site.
- **A template's extensions in folders of their own** (story 535). `init` declares them
  under `extensions/`, and `crombolo install` installs and records them, so they run as
  extensions installed any other way. Harbourstone's redirects are one. A site started
  before `crombolo install` says which extension is not installed yet.
- **A new site starts with its content** (story 537). A plain `crombolo start` of a site
  just made from a template applies and publishes its content files on its first start, as
  `--bundle . --publish` does; later starts leave them to `--bundle .`.
- **Shared components without folders** (story 538). Components → Shared lists the
  components in `components/shared/` at its top level, and one made there goes into
  `components/shared/`. Folders such as `forms/` are no longer shown, so a form's
  template is edited from its form alone. Nothing moves on disk.
- **Harbourstone as a single-page app keeps its shared component in `components/shared/`**
  (story 538): `appPage.tsx` moved there, and the page templates import it from its new place.
- **Every demo template is walked through from packed packages** (story 536): an
  integration test packs every package as a release does, installs the CLI globally from
  them, and makes, installs and starts each demo template.
- **A 0.92 site upgrades in production without a new version** (story 539). 0.92's schema
  hash took in a type's templates and a form's `[[workflow]]`, which 0.93 dropped and
  renamed, so `crombolo upgrade` refused every such site as "changed without a new
  version". `crombolo upgrade definitions` now records the hash 0.92 took and the
  converted one as `upgradedFrom` in `schema/schema.ts`, and a production upgrade takes the
  definitions as unchanged while they still hash to the converted one. A change made
  after the conversion is still refused.

### Upgrade notes

- Components → Shared now shows only `components/shared/`. A component a site keeps
  directly in `components/`, or in a folder of its own there, still renders but is no
  longer in the tree: move it into `components/shared/`, and change the imports of it, to
  edit it in the back office.
- A Harbourstone site made by `init` before this release has
  `@crombolo/simple-redirects` as a dependency in `package.json`, where it is not
  started. To turn its redirects on, remove it from `package.json`, then run
  `crombolo extension install @crombolo/simple-redirects`.
- A 0.92 site converted by `crombolo upgrade definitions` before this release, and not
  yet upgraded in production, converts again from its TOML (from git), so that
  `schema/schema.ts` carries `upgradedFrom`. Once every copy of the site has been
  upgraded, `upgradedFrom` can be taken out.

## v0.95.1 — 2026-12-07

### Changes

- **Every row of Components has its own icon and a count (532).** Forms, Workflows and
  Document Blueprints no longer show a folder at the top, and every row says how many
  items it holds, in every folder: Forms, Workflows, Shared code and Document Blueprints
  as the type rows already did.

### Migrations

- None.

## v0.95.0 — 2026-12-07

### Upgrade notes

- **Correction to the 0.94.0 notes on refused extensions and bundles (531).** 0.94.0 said
  extensions and bundles made before it are refused. A bundle, change or extension is
  refused only where it carries one of the folders definitions were kept in before 0.94:
  `components/pages/`, `components/blocks/`, `components/compositions/`,
  `schema/data-types/`, `schema/media-types/`, `schema/member-types/`, `schema/forms/` and
  `schema/workflows/`, each named in the message. One made with 0.93 that carries none of
  them, such as an extension of server code only or a bundle of content and `schema/` only, is
  taken as it is and needs no new build. Separately, a bundle of format 9 or older, made
  by 0.92 or earlier, is refused by its format whatever it carries (505).
- **A view generation is named differently (528).** Its name is now a hash of each file's own
  hash, so every node's first generation after the upgrade has a new name. Nothing needs
  doing. In a rolling upgrade, old and new nodes name the same views differently, and a node
  told of a save by one of the other version checks quickly for up to 20 seconds before it
  settles; it renders the right views throughout.
- **A site converted by 0.94.0 whose open workspaces were left behind (529):** run
  `crombolo upgrade definitions` again, on the site itself, to convert them. 0.94.0 converted
  a TOML site's files but not its workspaces' copies. Until it is run they cannot be opened
  or merged; the Workspaces health check names them.

### Changes

- **A TOML site's open workspaces are converted with it (529).** `crombolo upgrade
  definitions` rebuilds each open workspace as it opened and as it is, converts both as it
  converts the site, and writes its copies from them in the same transaction, so it merges
  afterwards with only its own changes. One that cannot be converted stops the command,
  named; `--discard-workspace <name>` discards it instead. `--dry-run` lists each workspace
  and reads the database only.
- **`crombolo upgrade definitions` names the database it changes (530).** Before it writes,
  and under `--dry-run`, it says which database it found and how many workspaces are open
  in it, never a password, and after, what it rewrote; `-o json` carries the same.
  `--no-workspaces` converts the files only, for a copy of a site, and never opens the
  database for writing.
- **A workspace made before 0.94 is neither opened nor merged (529)** until the command
  converts it, and the Workspaces health check lists it; it can still be discarded.
- **Components is second in the menu under Site,** straight after Content, ahead of Media,
  Library and Translation.
- **Saving a template writes only what changed (528).** A new generation of the views places
  each unchanged file from the one before, hard-linked on Linux and copied elsewhere, and
  reads, hashes and transforms only the files that changed. Saving one template in a tree of
  2,000 files takes about 35 ms on Linux, from about 255 ms.

### Migrations

- None.

### Fixes

- **The type check leaves the app in `web/` to its own config.** The server's check, and
  `crombolo types check`, compiled a Next.js or single-page app's files against the site's
  config and reported dozens of problems that were not there. A folder with its own
  `tsconfig.json` is now left out, and a new site with an app in `web/` leaves it out of its
  `tsconfig.json` too.

## v0.94.0 — 2026-12-06

### Breaking changes

- **Page types, block types and compositions share one folder (520).** They are kept in
  `components/content-types/`, in any folders, each beside its template, and the call in a
  definition says its kind: `pageType`, `blockType` or `composition`. `components/pages/`,
  `components/blocks/` and `components/compositions/` are no longer read. A block is drawn
  by the template of its element type's name there, and an extension offers its page and
  block templates by the type's name, from its own `components/content-types/`.
- **`crombolo components check` reports `strayTemplates`** (a file under `content-types/`
  named for no page or block type) in place of `orphanBlocks` (520).
- **Data, media and member types, forms and workflows are code (527).** They are kept in
  `components/data-types/`, `media-types/`, `member-types/`, `forms/` and `workflows/`, and
  `schema/` keeps `schema.ts`, `languages.ts`, `user-groups/` and `webhooks/`. A form's file
  is `<alias>.form.ts`, beside its component. A definition's folder is the folder its file is
  in, and a `folder` line is refused. Changing one needs the Code permission as well as its own
  permission, the Management API included, and nothing changes one where the code is locked;
  without Code the designers open read-only and say why. The schema export, upload, schema
  store, remote schema edits and the backoffice's source control carry `schema/` only, so
  these arrive with a deploy or a bundle.

### Upgrading

- **Run `crombolo upgrade definitions` before starting this release (520, 527, 521).** It
  moves every page type, block type and composition with its template into
  `components/content-types/`, and every data, media and member type, form and workflow
  from `schema/` into `components/` (a form renamed `<alias>.form.ts`, a type's `folder:`
  line made the folder its file is in), and rewrites every relative import that names
  them, in the site and in its open workspaces' copies. `--dry-run` says what it would do.
  A site not moved is refused at start, naming its old folders and the command. Stop the
  site first: the command changes the database's workspaces.
- **A site whose forms or workflows were edited in production through a schema store**
  takes them into its code before upgrading: the store carries `schema/` only now.
- **Extensions and bundles made before this release are refused (521),** naming the old
  paths. An extension needs a version made with this release.

### New

- **A type's kind is changed from its menu in Components (510).** A page type becomes a
  block type or a composition, and back. It is refused while the type is used as what it
  is, naming each use, and the settings the new kind can't hold are listed before they
  are dropped. A template becoming a composition's is kept as shared code or deleted.
- **Structure is now Components, with content types in one list (522).** Page types,
  block types and compositions are one row, Content types, closed until opened, listed
  together by name with each kind's icon, folders last. A folder holds any kind. Choosing
  Content types or a folder lists its types with their kind and folder; an open type says
  its kind beside its name. The addresses are unchanged.
- **A new content type asks for its kind first (523).** "New content type" on Content
  types and on each folder opens a dialog with Page type, Block type and Composition; the
  new type is written with that kind, in the folder it was made from. Closing the dialog
  makes nothing.
- **The Code tab is now Shared code, a row of Components (524).** It holds shared
  components, stylesheets and scripts, opened and changed as before. Components' rows are
  Content types, Forms, Shared code, Media types, Member types, Data types and Workflows.
  A link to a file under Code opens it under Components. Someone with Code and not
  Components still opens their shared code, under Components.
- **Media types, member types and data types are rows of the tree (525).** Each is closed
  until opened, with a count: the site's own by name, its folders on disk, then a Built in
  folder of what ships. Folders are made, renamed and deleted there, a type is moved
  between them with its imports following, and a new one is made in the folder it was
  asked for in. In a workspace, the types it has made or changed are marked in every row.
- **A form's markup is a component (096).** `components/forms/<alias>.tsx` draws the form
  of that alias, typed from the form's file, and `components/forms/default.tsx` every form
  without its own. A form has a Template tab to edit it, and `crombolo components new
  forms/<alias>` writes one. A required field a component leaves out is still drawn, the
  checks name the component, and the designer won't make such a field required.

### Deprecations

- **`<Form>`'s `components` and `className` (096).** Each warns once; a form's component
  replaces both.

### Fixes

- **Extension signatures are checked with the patched Sigstore libraries.** `sigstore` 4.1.1
  and `@sigstore/core` 3.2.1 close two advisories: a certificate's identity constraints that
  were not enforced, and a signed envelope's payload type that was not bound.
- **A type's Structure settings are on Settings (526).** A page type's, block type's,
  composition's and media type's Settings show only what that kind can hold, "Is an
  element type" is gone, and history cleanup reads "Clean up old versions". A link to the
  old Structure tab opens Settings.
- **A type's Template tab fills the tab and follows Design.** The template editor has no
  margin around it, the Properties panel slides in over its right edge rather than
  opening off the screen, and the tabs read Design, Template, Structure, Settings,
  Source.
- **A type's name and description fit its header.** The header is taller, so the name,
  the description and the type's icon each have room, and nothing hangs over the view below.
- **A type's Design tab is now Content, with Design and Source on it.** Page, block, media
  and member types have no Source tab: a Design | Source switch on the Content tab shows
  the type's file in place of the designer. Data types keep their Source tab.
- **A fragment's closing `</>` no longer breaks the code editor's colouring.**

## v0.93.0 — 2026-12-06

### Breaking changes

A site upgrading from 0.92 must convert its definitions before it starts on 0.93: see
"Upgrading from 0.92" below.

- **TOML is no longer read (509).** Types, set-up, forms, workflows, domains, content and
  the dictionary are TypeScript files only. A site, a bundle or a change still holding a
  `.toml` file is refused, naming each file.
- **A page no longer stores a template (498, 509).** Its type's template draws it;
  migration 118 drops what held the choice.
- **Bundles are format 10 and changes format 2 (505).** Those made by 0.92 or earlier are
  refused.
- **Changing a page or block type needs Code as well as Structure (501).**
- **No type may be called `page`, `element`, `media`, `folder`, `dictionary` or `html`
  (507, 509):** content files import helpers of those names.
- **Gone from the command line:** `types rewrite`, `profile import` (with the warning
  about `remotes.toml`), `--view` on `content new` and `content update`, and `--view`,
  `--remove-view` and `--default-view` on `types update` (498). `dictionary export` and
  `import` take a `.ts` file or `.udt`.
- **Gone from `@crombolo/crombolo/transfer`:** the TOML writers `writeContentType`,
  `writeDataType`, `writeMediaType`, `writeMemberType`, `writeLanguages`,
  `writeSchemaVersion`, `fileNameFor` and `writeDomainsFile`. `siteFiles` writes a site.

### Upgrading from 0.92

1. Back up the database.
2. Update the site's packages to 0.93, then, before the site starts, run
   `bunx crombolo upgrade definitions` in its folder. It converts every definition,
   set-up file and content file to TypeScript and checks the result is the same schema
   before writing anything; `--dry-run` reports what it would do. It refuses a type with
   one of the names above: rename it in the back office on 0.92 first.
3. Check its report (a type with several templates keeps its default; the others move to
   `components/shared/`, and the pages that used them are named), commit the result,
   and start the site: migration 118 runs then.
4. Rebuild any bundle or change made by 0.92, and upgrade a remote before pushing to it.
5. Give Code to the user groups that change page and block types.

Going back to 0.92 means restoring the backup and the TOML files.

### Types and templates (Epic T)

- **No TOML left (509).** The CMS reads and writes TypeScript only. A `.toml` file under
  `schema/`, `components/` or `content/` is a problem naming the file and saying to run
  `crombolo upgrade definitions`, which keeps the one reader of the old files. Settings →
  Schema downloads and takes `.ts` files; Source is always TypeScript. An extension's
  page and block types travel as their `.type.ts` files. `crombolo types show` finds the
  content files of a type by their import. A Library form element's file imports its
  form, `element(contactUs, { … })`, and the type made from a form is called
  `contactUsElement` (was `contactUsForm`). The profiles file is read without a TOML
  library, its format unchanged.

  **Upgrade notes (509):**
  - Migration 118 drops `document_version.template_id` and the `content_type_template`
    table. Anything outside the CMS that reads them must stop.
  - A type made from a form is renamed `<form>Element` when the site starts: code or a
    query that names it by its old alias needs the new one.

- **A content type can be a TypeScript file (496).** A page type, block type or
  composition is written beside its template under `components/pages/`, `blocks/` and
  `compositions/`; data, media and member types under `schema/`. A reference to another
  type is an import, so a wrong one is an error in the editor, and comments stay. The
  CMS reads the file and never runs it. See `docs/schema-as-code.md`, "Definitions in
  TypeScript".
- **A save changes only what changed (497).** The back office and the `types` commands
  edit a TypeScript definition in place: comments, blank lines and the order you chose
  stay. A rename takes the file, the export and every import of it; a move to another
  folder takes the file. A save that would leave a file unreadable is refused. See
  "What a save keeps".
- **A page type has one template, the file of its name (498).** A page of type
  `blogPost` is drawn by `components/pages/**/blogPost.tsx`, and a block by the file of
  its type's name under `components/blocks/`. A type names no template, a page stores
  none, and the choice of template on a page is gone. A type with no template file has
  no page of its own: its address answers not found and it is out of the sitemap. A
  renamed type's template is renamed with it. An extension's page type is drawn by the
  extension's component of the type's name, unless the site has its own file. See
  `docs/rendering.md`, "A type's template is the file of its name".
- **A template is typed from its type's file (499).** A template imports its type
  (`import type { blogPost } from './blogPost.type.ts'`) and takes
  `PageProps<typeof blogPost>`: `model.value('tags')` has the property's type with no
  cast, compositions and blocks included. `crombolo types check` type-checks the
  templates, with the compiler the command line now ships, and fails naming the file
  and line where a template reads a property its type has not got. `generate` no longer
  writes `content-types.d.ts`, and removes one left from before. A definition's file is
  named `<alias>.type.ts`. See `docs/rendering.md`, "Typed pages".
- **Types listed by kind, in folders that are the folders on disk (500).** Structure
  lists page types, block types and compositions under three headings. A folder made
  there is a folder under `components/`, and a type moved to one takes its definition
  and its template, with the imports that name them following. Code's tree is "Shared
  components" and no longer lists a type's files. The line saying types cannot be changed
  here is gone: the tree offers nothing instead. "Create → Form" under Content Types is
  gone with that tree; a form is made from Forms.
- **A type's template and its file are tabs on the type (501).** A page or block type
  opens with Template and Source beside Design, Structure and Settings, saved by one
  Save. Template fills the tab, underlines a property the type has not got ("Blog Post
  has no property 'subtitle'."), and has a Properties panel that writes a property at
  the cursor. A type with no template offers "New template". Source edits the
  definition file, and Design keeps what Source wrote. Preview saves and opens a page of
  the type. A page's Info names its type's template with "Edit template"; its template
  picker is gone. Media, member and data types have Source too. See
  `docs/rendering.md`, "Edited on the type".

- **A site's set-up in TypeScript (502).** `schema/schema.ts`, `schema/languages.ts`,
  `schema/user-groups/<alias>.ts`, `schema/webhooks/<alias>.ts` and `domains.ts` are
  read, and never run. A group imports its languages and its owners, a webhook its types and a domain its language, so a wrong one is an error in
  the editor and in `types check`. A save from the back office or the command line keeps
  the file's comments. A webhook in TypeScript follows a type that is moved or renamed. See
  `docs/schema-as-code.md`, "Set-up in TypeScript".

- **A form's workflows are its handlers (511),** so they are not confused with the
  approval workflows. The form designer says Handlers; a form file says `handlers`; a
  bundle adds types with `forms.handlers` and
  `FormHandlerTypeDefinition`; the command line is `crombolo forms handler add`,
  `update` and `remove`. Migration 117 renames the tables behind them, keeping their
  rows. See `docs/forms.md`, "Handlers".

- **Forms and approval workflows in TypeScript (503).** `schema/forms/**/<alias>.ts` and
  `schema/workflows/**/<alias>.ts` are read, and never run. A
  workflow imports the types it covers and the groups that approve; a form imports the
  type a Save as content handler makes. A form may name the site's own handlers and one
  validator, written in `handlers/` with `formHandler` and `formValidator`: each is given
  the submission typed by the form's fields, so reading a field the form has not got is
  an error in the editor. A site handler runs on submit or on approval with the retries a
  bundle's has; the validator runs after the fields' own checks and answers messages
  against the fields it names. The form designer and the workflow designer save a file in
  TypeScript in place, keeping its comments, and each has a Source tab. See
  `docs/forms.md`, "A form in TypeScript" and "The site's own handlers", and
  `docs/workflows.md`, "The file in TypeScript".

- **Content files in TypeScript (504).** A page, a Library element, a media sidecar, a
  Library folder's file and the dictionary are `.ts`, typed by the type they are
  written against: `export default page(homePage, { values: { … } })` from
  `@crombolo/crombolo/content`. A property the type has not got, or a value its editor
  cannot take, is an error in the editor; a block imports its element type, so its
  values are checked too. The CMS reads the file and never runs it, and `site build
  --check` finds the same mistakes, with lines. `content export` writes TypeScript. A renamed type or property is followed into
  them. See `docs/bundles.md`, "An item in TypeScript".

- **The public package writes a site in TypeScript (508).** `siteFiles(set, options)`
  from `@crombolo/crombolo/transfer` answers every file of a schema set, each definition
  in its folder and importing the others, with a typed template for each page and block
  type the caller does not write. See `docs/api.md`, "A site is written in TypeScript".

  **Upgrade notes (508):**
  - A tool that writes a site, such as a converter, moves to `siteFiles`: the old writers
    are gone (509).

- **A site converts to TypeScript with one command (507).** `crombolo upgrade
  definitions` writes a 0.92 site's types beside their templates, typed, and its set-up,
  forms, workflows, domains and content in TypeScript, keeping their comments; it checks
  the result loads as the same schema before writing anything, and `--dry-run` only
  reports. A type with several templates keeps its default and the rest move to
  `components/shared/`, the pages that used them named. `crombolo init` writes a new site
  in TypeScript, and every site and template in this repository is converted. A type may
  compose a page type, and a form picker's value is typed as the form. In development a
  changed definition, under `schema/` or beside its template, is synced. A bundle built from a site carries its TypeScript schema files, and a
  picked type travels as its own file. A type called `page`, `element`, `media`, `folder`,
  `dictionary` or `html` is refused by the conversion, named, to be renamed first: a
  content file could not import it. `domains clear` leaves a `domains.ts` that reads back.
  See `docs/schema-as-code.md`, "Converting a site".

  **Upgrade notes (507):**
  - See "Upgrading from 0.92" above.

- **Workspaces, changes and bundles carry definitions in TypeScript (505).** A type,
  languages, a form or a workflow is changed in a workspace's own copy,
  moved there between folders, and merged into Shared: a type as a type, written in
  place so its comments stay, and any other file by line, a merge that leaves it
  unreadable being a conflict. A change and the command line's `--to` carry `schema/`'s
  files; a type kept in `components/` is code, so it needs *Install code* in a
  change and goes with a deploy under `--to`. A change and a bundle carry no page
  template. Where the code is locked, a type kept beside its template is not changed.
  See `docs/workspaces.md`, "Definitions in TypeScript".

  **Upgrade notes (505):**
  - A bundle is format 10 and a change format 2, carrying no page's template. A bundle
    of format 8 or 9 and a change of format 1, made by 0.92 or earlier, are refused:
    apply them on a site running 0.92, or build them again with this release. Upgrade a
    remote before pushing to it: one on 0.92 reads formats 8 to 9.
  - A bundle check no longer reports `missing-template`.
  - A site with `CROMBOLO_CODE=locked` now refuses a change to a page type, block type
    or composition kept in `components/`, as it refuses a change to its template.

  **Upgrade notes (504):**
  - `crombolo types check --static` no longer compiles `content/`: the CMS checks it.
  - A data type's and a content type's TypeScript types carry a second, written form
    (`DataType<Value, Written>`, `PageType<Properties, Written>`); code that names them
    with one parameter is unaffected.

  **Upgrade notes (503):**
  - A form in TypeScript writes `handlers` as a getter, `get handlers() { return [ … ] }`,
    so that the form's type does not follow its handlers'.
  - A change now carries `handlers/` with the site's other start-up code.
  - In a workspace, a form or workflow is changed there too (505).
  - A bundle can no longer add a handler type called `site`: it is the site's own.
  - The TypeScript writer quotes a text with an apostrophe in double quotes, as the
    formatter does, so a written file passes `biome check` untouched.

  **Upgrade notes (511):**
  - Nothing to do now: a bundle's
    `forms.workflows`, `FormWorkflowTypeDefinition`, `FormWorkflowRunContext`,
    `FormWorkflowRunResult` and `crombolo forms workflow …` still work, as deprecated
    names, for this release. Move to the new names before the next.
  - Migration 117 renames `form_workflow_run` to `form_handler_run` and
    `form_workflow_secret` to `form_handler_secret`, with their `workflow_*` columns.
    A handler queued before the upgrade runs after it. Anything outside the CMS that
    reads those tables needs the new names.

  **Upgrade notes (502):**
  - In a workspace, languages are changed there too (505).

  **Upgrade notes (501):**
  - Changing a page or block type now needs **Code** as well as Structure. A group with
    Structure alone still opens types, read-only. Give Code to the groups that change
    types.
  - A component that does not compile is refused when saved in Shared, as it already
    was in a workspace.
  - `<backoffice>/crombolo/api/templates`, which only the page's template picker read,
    is gone.

  **Upgrade notes (498):**
  - `crombolo upgrade definitions` moves each page type's template beside its type, at
    `components/pages/**/<type alias>.tsx`. A template at `components/<alias>.tsx`, or the folder form
    `<alias>/page.tsx`, no longer draws a page. `crombolo components list` shows which
    types have one.
  - Types that shared a template each need a file: one line,
    `export { default } from '../shared.tsx'`.
  - A page that used a template other than its type's is now drawn by its type's.
  - `--view` on `content new` and `content update`, and `--view`, `--remove-view` and
    `--default-view` on `types update`, are gone.
  - An extension names its page type's component after the type, not `<id>/<name>` in
    the type file.

### Fixes

- **A check looks for a page's member groups where the members are (494).** On a site
  whose members another site holds (`members.source`), checking a site file or a bundle
  said of every protected page that there was no member group for it and nobody could see
  it, because the check read the site's own groups and it keeps none. It now asks the
  site that holds the members, and names that site when a group is truly missing. When
  that site isn't answering, the check, a change's check and the merge view say once that
  the groups could not be looked up (`access-groups-unchecked`), and hold nothing up.

## v0.92.0 — 2026-12-02

### Security

- **A change's files stay where they belong (481).** A change sent to a site named its
  files by paths nothing checked, so one written as `stylesheets/../components/x.tsx` was
  not counted as code and was written among the templates: a person or pipeline with
  "Apply changes" could install code without "Install code on this site". Every path is
  now held to one place in an area a change may carry, with a file that area takes; any
  other refuses the whole change. A stylesheet with an `@plugin` or `@config` line, and a
  file such a line names, are code too, since the stylesheet compiler imports them.
- **The command line checks an address a remote gives it (491).** On a pull, a remote
  could answer a media link to any address, a cloud's metadata service or a service on
  the person's own machine among them, and the answer was stored as a media file and
  sent back on the next push. A link is now fetched only where the remote may send:
  `https` to a public address for a public remote, local addresses only for a remote
  that is itself local, never a link-local address, and no redirect is followed. The
  sign-in goes only to a link under the remote's API, where a link merely starting like
  it used to get it. An approval or sign-in address is opened in the browser only on the
  remote's own origin, and a remote naming an environment whose id is not a plain name
  is refused.
- **A bundle's media lands only once it is checked (490).** A bundle could list a media
  file under a key the site already used, for an item it did not carry, and the site's
  file was replaced before the import was checked: a refused import left it replaced,
  and the plan never mentioned it. Each listed file must now belong to an item the
  bundle carries, whose values name it. A file the site holds is replaced only when the
  same item names it there, the dry run lists each one, a refused or failed import puts
  them back, and `site revert` restores the files its run replaced.
- **A bundle applied by a tool never skips a workflow (488).** A sign-in through a
  provider is refused a push while a workflow exists, but could apply a bundle with
  publish, which put pages a workflow covers live. Applying with publish is now refused
  the same way, a dry run too; applying without publish is as it was.
- **History and versions keep to where a person may work (489).** Over the remote
  protocol, a page's history, a version, keeping one and rolling back asked only for the
  Content section, and version numbers count up, so an editor held to one branch could
  read every page's drafts and past values. A page outside a person's start nodes now
  answers as one that is not there. The recycle bin's list showed every deleted item to
  anyone with the section; it is now shown only to someone who starts at the root, as a
  restore has always required.
- **A closed site stays closed to an unchecked preview link (486).** On a site open only
  to its back-office users, any address with a `crombolo-preview` parameter, whatever its
  value, was let past the gate, and the sitemap, media, member routes and the site's own
  routes answered before the link was ever checked. The link is now answered at the gate:
  swapped for its cookie if it is good, and sent to the clean address either way, where
  only the link's one page opens.
- **A cleaned address never leaves the site (487).** A request for `//other.example/` with
  a preview link, a way into Shared or a workspace's hand-off or link in it was redirected
  to `//other.example/`, which a browser reads as another site. Such a request is now
  refused with a 400, before the link is read.
- **A bundle's paths are read one way (483).** A bundle listing a value migration as
  `schema/migrations//x.ts` passed the test for code, and was then written to
  `schema/migrations/x.ts` and run at the next start. A path not written as one place now
  refuses the bundle, a migration is code whatever the case of its folder, and media keys
  and public files are held to the same rule. A bundle's stylesheet with an `@plugin` or
  `@config` line, and a file one names, are code as a change's are (481): until now they
  needed only "Change a site's structure".
- **The command line trusts a remote only for itself (484).** A remote's discovery
  answer could name another site's addresses, and the command line then sent that other
  site's saved sign-in where the answer said, or ran a command meant for one site on the
  other. In CI the remote also chose who the job's identity token was for. Every address
  in an answer must now be on the host asked; a redirect to another host is not followed;
  and the CI audience is the remote's own origin. An address that answers as another host
  is confirmed once and kept in the profile.
- **A group's rights arrive only from an administrator (482).** A change, a schema edit
  or a bundle could carry a file in `schema/user-groups/` giving the sender's own group
  any section or permission, "Install code on this site" included. One that is new, or
  differs from the site's, is now taken only from an administrator signed in as
  themselves, never from CI, an API client or a tool acting for a person.
- **A users file is an administrator's on the command line too (485).** On a site whose
  command line asks for a sign-in, `users export`, `import`, `runs` and `revert` asked only
  for the Users section, where the remote protocol asks for an administrator. A person with
  that section could import a file that made an administrator, or export administrators'
  password hashes. All four are now refused to anyone else, and a local import leaves the
  person running it as they are, as a remote one does.

### Features

- **The site's files are listed by hash (493).** Every definition, template, stylesheet
  and script the site holds, and its dictionary, now has a recorded version from the
  first start on this release, as a workspace's files have. A file changed outside the
  back office (a deploy's new files, an edit in a checkout, a command run with the site
  stopped) is recorded at the next start as a change of its own, "Changed outside the
  back office", with its text before and after, where it used to arrive unrecorded. A
  bundle's import now records the files it wrote against its change, and each change
  names the whole list as it left it. A workspace opens without copying the site's files.

- **An applied bundle's change moves like any other (492).** The change a site file
  leaves now carries the templates, definitions, stylesheets and scripts it wrote, so
  exported and staged on another site its pages arrive with what renders them. Pages the
  bundle placed where their type is not allowed used to stop that merge with no way
  past: they are now listed as one finding, `misplaced-pages`, accepted once, and the
  import that brings such pages lists each one. A change too large for a site to take is
  refused when it is exported. What the site file wrote that a change cannot carry
  (public files, the site's code, an oversized file) is listed on the change and said
  again where it is staged.

### Fixes

- **A type and its template arrive together (492).** A staged change, or a workspace,
  that added a type and the template it names was refused with "the schema has
  problems", because the template was looked for among the site's files and not the
  workspace's. The workspace's own templates now count.
- **A staged change to the dictionary (492).** A change that altered the dictionary
  conflicted on a site that had not touched it, since a workspace holds no copy of the
  dictionary until it changes it. It is now compared with the site's own.

### Upgrade notes

- **Media behind a presigned link over `http` (491):** a hosted site whose media store
  gives presigned links over plain `http`, or to a private address, no longer has them
  fetched on a pull: each such file is reported as missing with the reason. Serve the
  links over `https`, or let the site serve media through its own API.
- **A plugin calling `openInBrowser` (491):** it now takes the remote's address as its
  second argument, and opens only an address on that origin.
- **A bundle made by hand or by another tool (490):** every entry in `media.json` must
  name an item the bundle carries, and that item's file value must name the key. A
  bundle this CMS exported already does. An install that would replace a media file
  belonging to another item is refused, with no flag to allow it.
- **A profile whose address redirects (484):** `example.com` redirecting to
  `www.example.com` is asked about once at a terminal and remembered. A pipeline or
  script is stopped with the host named: set `CROMBOLO_PROFILE_URL` to the address it
  answers as, or run the `crombolo profile add … --answers-as <host> --force` the message
  prints.
- **A remote not built on this CMS (484):** its discovery addresses must all be on its own
  origin. `api` on another origin, which the protocol used to allow, is refused.
- **A bundle with a Tailwind plugin (483):** installing a bundle whose stylesheet has an
  `@plugin` or `@config` line, or that carries the file one names, needs "Install code on
  this site", and a site that installs code while it runs.
- **A pipeline that promotes user groups (482):** a CI trust rule or an API client that
  sent a change, a schema edit or a bundle carrying a new or altered
  `schema/user-groups/*.toml` is now refused (`groups-need-administrator`, or the change
  refused naming the file). Move groups with the site's own files in a deploy or a
  whole-site push, or have an administrator apply the change.
- **A change with a Tailwind plugin (481):** applying a change whose stylesheet has an
  `@plugin` or `@config` line, or that carries the file one names, needs "Install code on
  this site" as a template does.
- A person who is not an administrator and ran `users export` or `users import` on a local
  site with a sign-in no longer can (485). A site whose command line needs no sign-in is
  unchanged.
- **A bundle applied before this release (492):** its change recorded its pages and not
  its files, so exporting it is refused (`bundle-before-files`). Move the site file it
  came from, or stage the whole site with `crombolo changes stage`. A bundle applied
  from this release on exports whole.
- **Accepting a staged change's misplaced pages (492):** a script that merges a staged
  change holding pages placed where their type is not allowed passes
  `--accept-lossy misplaced-pages`, or accepts it in the back office.
- **A deploy shows in Changes (493):** the first start after a deploy that changed
  templates, stylesheets, scripts or definitions lists one change made outside the back
  office. Nothing needs doing. On a site of several servers during a rollout, a server
  still on the older files records nothing.

### Migrations

- **116, `AddSiteFiles` (493):** adds `site_file`, `site_file_state`, `file_tree` and
  `file_tree_entry`, and `tree_hash` on `content_transfer_run`. It only adds; the list is
  filled at the first start.

## v0.91.0 — 2026-12-02

### Breaking

- **A site file carries no members or users** (story 478). `site export` loses
  `--with-members` and `--with-users`; site imports, `site apply`, `--replace` and
  `--replace-all` never add, change or remove a member, a user or a group of either, and
  `--exclude-people` goes. `--replace-all` no longer needs the file to carry an
  administrator. A site file or extension written before this release that carries people is
  **refused**, saying to export the site again; one without people is read as before. The
  format moves to version 9. Members and users move in their own files instead (stories 477,
  479, below). `start --bundle` no longer has a file's user take over the seeded
  administrator.
- **A pull brings content as it is** (story 478). It is always sealed, so by default a pull's
  content, dictionary and site data are what the site holds; `--anonymised` asks for the
  anonymised copy a plain pull gave before. `--full` goes, and a pull never carries members
  or users. Either kind of pull needs only the Pull permission. An older client that sends
  `full: false` still gets the anonymised copy.
- **The full-pull permission is retired** (story 478): nothing is left for it to guard.
  A members file is exported over the remote under Pull, a users file by an administrator.
  A group still naming the permission holds a verb that grants nothing.

### Licence

- **Crombolo is now under the Apache License 2.0** (story 480), in place of MIT, for its
  express patent grant and a NOTICE that travels with the code. `@crombolo/backoffice-dist`,
  the built Umbraco backoffice, stays MIT, as the Umbraco code it is made of is. Versions
  published before this release were MIT, and stay so.

### Features

- **Members move in a file of their own** (story 477): `crombolo members export` writes a
  site's member groups and members to a sealed members file, password hashes only with
  `--with-passwords`, narrowed with `--group` and anonymised with `--anonymise`;
  `crombolo members import` is the only way to apply one, adding members unless `--update`
  is given, checking with `--dry-run`, and e-mailing new members without a password a link
  with `--send-reset`. `members runs` and `members revert` list and undo imports, which
  `site runs` and the Changes dashboard leave out. Each takes `--profile` for a hosted site:
  export needs the Pull permission, import the new *Import members* permission, and only a
  person signed in, never a CI token, may import.

- **Users move in a file of their own** (story 479): `crombolo users export`, `import`,
  `runs` and `revert` do for back-office users and user groups what the members commands
  do for members. A user group here keeps its rights; the administrator running an import
  over the remote protocol is never changed by it; an import that would leave no enabled
  administrator is refused; and a user whose password, e-mail or disabled flag it changed is
  signed out. Over `--profile`, exporting or importing users needs an administrator, never a
  CI token.

### Fixes

- **An import never takes a password away** (story 477): a back-office user a site file
  carried without a password had theirs cleared on import; a person here now keeps theirs
  whenever the file has none.

### Upgrade notes

- **Re-export any site file you keep that carries people:** such files are refused from
  this release. Export the site again, then move its people with `crombolo members export` /
  `members import` and `crombolo users export` / `users import`.
- **Scripts that pass `--with-members`, `--with-users`, `--exclude-people` or `pull --full`**
  stop working: drop the people flags, and use `pull` (content as it is) or
  `pull --anonymised`.
- **Who may pull now reads real content:** a group holding Pull can pull a copy as the site
  has it, personal data in content included, where before it got an anonymised one. Review
  who holds Pull.
- Administrators hold the new *Import members* permission already; give it to any other
  group that should import members over the remote protocol.

### Migrations

- None.

## v0.90.0 — 2026-12-02

### Features

- **The preview bar in black** (story 471): Crombolo's logo and the "Preview Mode" title
  in white on a black bar, its controls square green buttons evenly spaced, and the menus
  they open black with white words.

### Fixes

- **A replace takes its pages back out of the recycle bin** (story 476): a site replaced
  with another's file, then with a file carrying its own earlier pages, was refused with a
  `local-trashed` finding for every one of them. A replace now restores each page the file
  carries of the same type, and the check beforehand counts them (`restores … from the
  recycle bin`). Reverting the run puts them back in the bin. Any other import still
  refuses to bring a page back unasked.

### Upgrade notes

- None.

### Migrations

- None.

## v0.89.0 — 2026-12-01

### Features

- **Two workspaces that change the same type both keep their work** (story 474): where
  the lines of a type's file overlap it is merged as a type, Shared's as the base with the
  workspace's laid over it, so a property each added is in both. Only a contradiction is a
  conflict: a property or setting both changed differently, or a property removed on one
  side and changed on the other.
- **A merge names what Shared's definitions no longer fit** (story 473), before anything is
  written: a definition Shared's sync would refuse, a type removed while pages are made of
  it, a page made under a parent Shared sent to the recycle bin, a page where its parent's
  type does not allow it, and a block Shared's data type no longer offers. A value on a
  property Shared removed is a finding, accepted by name and kept on the removed property.
- **Allowed children are one rule** (story 473): creating, moving, copying, restoring,
  `crombolo content new` and a merge all refuse a page where its parent's type does not
  allow it.

### Fixes

- **The merge view names each page on a site in languages** (story 475): since 0.88.0 it
  listed them by their keys.
- **A change reverted where it was applied can be applied again** (story 472): staging it
  again applied nothing, as it still counted as held. Reverting a revert holds it again.
- **Deleting a type or template something uses is refused with a reason** (story 474), 409
  `InUse` naming what uses it, where it answered 500 with a database error. Removing a
  definition an open workspace changed is refused from the command line's schema edits
  too, and stands in the way of another workspace's merge.
- **A merge Shared's definitions refuse answers 409 naming each problem** (story 473), where
  it answered 500.
- **The same type made in two workspaces** (story 474): the second merge asks for an update
  from Shared, which joins the two with every page's values kept, where answering with
  Shared's definition failed.
- **A deleted template is retired** (story 474): a page's history keeps the template each
  version had, and a rollback to a version whose template has gone keeps the page's
  current one.

### Upgrade notes

- **A workspace whose merge showed a conflict on a type's file** may now merge without one:
  merge it again to see. One holding a type another workspace already merged under the
  same alias is asked to update from Shared first.
- **Deleting a template** now retires it (story 474): it is gone from every list and its
  file is removed as before, but its row stays for the history of the pages that used it.
  Making a template with the same alias brings it back.

### Migrations

- None.

## v0.88.0 — 2026-11-30

### Features

**The back office**

- **The preview's controls are a bar at the top** (story 466): language, device, visitor,
  opening the website and leaving preview sit above the page instead of over its footer,
  and each menu opens downwards.

**Running a site**

- **Rolling back a release keeps the database** (story 468): the release before starts on a
  database its successor's upgrade only added to, with a warning naming those steps, rather
  than refusing it. A step that removed something still refuses it, as does a state the
  upgrade history does not account for. The back office's database health check shows a
  Warning, and `crombolo status` a note.
- **Log lines a log collector can read** (story 469): `CROMBOLO_LOG_CONSOLE_FORMAT=json`
  prints each event on the console as one JSON line, the line the log file holds, with its
  level, source, properties and the whole exception. The container image sets it, so an
  error and its stack reach CloudWatch, Loki or Datadog as one record. Elsewhere the console
  stays as it was. See `docs/logging.md`.
- **An error's causes are logged** (story 469): the exception in the log files and the log
  viewer now carries each `cause` and the errors an `AggregateError` gathers, not only its
  own stack.

**Extensions**

- **An extension's root page from the command line** (story 467): for a site that installs
  its extensions itself rather than in Settings, `crombolo extension root <name>` gives an
  installed extension with only code its root page, protected and owned as an install from
  Settings makes it. `--check` changes nothing and says why it could not be placed: the
  path is taken, no page is at its parent path, or no type has its name.
  `--remove <bundle id>` sends the root of an extension removed that way to the recycle bin.

### Fixes

- **A page in two languages merges without false conflicts** (story 470): publishing a page
  left its version without its name in each language, so a workspace that renamed a
  published page in one language was told the name conflicted with Shared's, which had not
  changed. A publish now keeps the names, and a rename that only one side made merges. On a
  page in languages, a rename both sides made is one conflict, in its language, where it was
  two. A page is found by its name in another language straight after it is published, and
  rolling back to a published version brings back each language's name.

### Upgrade notes

- **The container image's console is JSON** (story 469). Anything that reads the image's
  `docker logs` as text, a script or a person, sets `CROMBOLO_LOG_CONSOLE_FORMAT=text` to keep
  it.
- **Rolling back within a major** (story 468) no longer needs a database restore when the
  newer release's upgrade only added: start the release before on the upgraded database.
  `crombolo upgrade` on the older release still refuses it; upgrade forward again when ready.
- **Workspaces open before the upgrade** that showed name conflicts on a page in languages
  (story 470) show only the real ones after it: nothing to do.

### Migrations

- 115 `AddPublishVersionNames` (story 470): rows in `content_version_culture_variation`,
  each stored publish version's names in each language, from the version it published.

## v0.87.0 — 2026-11-30

### Features

**The command line**

- **Approvals from the command line** (story 240):
  - `crombolo approvals list` lists the requests waiting or scheduled.
    `--waiting-for-me` keeps those on a stage you may decide; `--history` lists the
    decided ones.
  - `crombolo approvals approve|send-back <page>` and `approvals withdraw <page>` act as
    the Approvals section does, with its rules, as the person signed in.
  - `content publish|unpublish <page> --for-approval [--comment]` sends a page through its
    workflow, with `--at` and `--until` for when.
  - `crombolo remote approve|decline <job> --comment` decides a push held for approval. The
    comment stays with the push, and `remote job` shows it.
  - Each works on this folder's site, or on a hosted one with `--profile`, through the
    remote protocol's new `approval-requests` routes.
  - A command-line token may send a page and withdraw what its person sent. Only a person
    signed in approves or sends back.
- **Form entries from the command line** (story 243):
  - `crombolo forms entries <form>` lists a form's entries, filtered by Library form, time
    and state, and `--csv <file>` writes every entry as the back office's CSV.
  - `crombolo forms entries delete` deletes entries by id, or by what a field holds
    (`--where email=…`), on one form or `--all-forms`, with `--dry-run` first. That covers
    a request to delete someone's data.
  - `forms list` counts each form's entries.
  - They act as the person signed in, under the form permissions (reading entries,
    managing them, seeing sensitive values), here or on a hosted site with `--profile`,
    through the new `form-entries` routes.

**Moving changes between sites**

- **A template has the same key on every site** (story 465):
  - Its key is derived from its alias, whatever made it: the back office, a type allowing
    it, or a schema sync.
  - A renamed template takes its new alias's key.
  - A key it had before still finds it, so pages, types, older bundles and tools that name
    it by that key keep working.
- **A page's template moves with its changes** (story 464):
  - A change carries each page's template by alias, and a change that sets a page's
    template now sets it where it is staged. Until now that was left behind.
  - A template changed on both sites is a conflict, like any field.
  - A template the target lacks is made at staging when the change brings its view.
  - Otherwise a page the change leaves unpublished arrives with no template, and the check
    says so. A page left published refuses the change, naming the template.

**The back office**

- **Code that reads as it does in a developer's editor** (story 455):
  - Every code editor colours types, functions, constants, components apart from HTML
    tags, attributes, the braces around an expression in markup, template strings and
    punctuation, in light and dark, in the style of VS Code. The high-contrast themes stay
    Umbraco's.
  - In a view, Tailwind's classes are coloured by kind: layout, colour, type, effect, and
    the site's own `@utility` and `@theme` classes.
  - Variants are coloured apart, and each colour class has a swatch.

### Fixes

- **A workspace's check sees who may see a page as the workspace has it** (story 464). A
  page the workspace protected, regrouped or opened up is rendered for the members the
  workspace's rule allows, not Shared's.
- **A page a change makes on another site arrives with its template** (story 464). It used
  to carry the source site's template key, which no other site had. A members-only page's
  sign-in page, for one, showed a page with nothing on it.
- **Deleting a form entry in the back office is audited** (story 243), as every deletion of
  one now is.
- **A form's CSV holds every entry** (story 243), not only the first 10,000.

### Upgrade notes

- **Every template's key changes** (story 465) to the one derived from its alias, at the
  first start after migration 113. Pages and types keep their templates. A tool that
  stored a template's key still finds it by that key, but is answered with the new one. A
  template made by the back office is answered with the derived key, not the id it sent.
- **A change that publishes a page with a template the target lacks is refused** (story
  464), where it used to arrive with no template. Deploy the template first, or stage the
  change that brings its view.
- **Withdrawing a request for approval** (story 240) is refused to CI, and to a
  command-line token for a request its person didn't send, as deciding one already was.
- **Deleting form entries writes an audit entry** (story 243): `content`, `Deleted form
  entries`, naming the forms, how many and their ids, never what they held. A log
  shipped elsewhere sees them as new audit actions.

### Migrations

- 113 `DeriveTemplateKeys` (story 465): `template_key`, the keys templates had. The first
  start after it moves each template to its derived key.
- 114 `AddPushDecisionComments` (story 240): `remote_job.decision_comment`, what the
  person who approved or declined a held push said.

## v0.86.0 — 2026-11-29

### Features

**Extensions**

- **An extension owns a root of the site, and runs on every node** (story 459). An
  extension with public routes or pages declares `crombolo.root`, a path such as `/shop`
  and its root page's type; install makes the root page under the page at the parent path
  (its key derived from the extension's name, so every site holds the same one), refusing
  a path a page, a site route or another extension answers. Its URL stays the declared
  path, and it cannot be moved or deleted while the extension is installed; the package's
  pages install under it. Its public routes answer only under it, and on a workspace's
  address read that workspace and refuse a visitor's write (409). Remove sends the root and
  its pages to the recycle bin, and its types go once the bin holds none of their content.
- **What an extension ships is edited like the site's own** (story 459), in a workspace or
  Shared, each page and type with one line saying the extension owns it and that an upgrade
  replaces changes made to it (`Crombolo-Owner-Warning` and `Crombolo-Owned-By` for tools,
  `GET <backoffice>/crombolo/api/extensions/owner/{key}`). An upgrade names what it replaces
  before it runs (`crombolo extension upgrade <name>`, and **Upgrade to ⟨version⟩** in the
  install panel), then replaces them. On a locked site, install, upgrade and remove still
  make the extension's own changes, and the same change arriving from where content is
  made is taken as held.
- **An extension's writes are the person's, in their workspace** (story 459): the back
  office sends its workspace to an extension's routes and screens, and what they write
  through `api` lands there, held to the API's rules; on a site requiring workspaces one
  naming none lands in the person's own.
- **`web` nodes run extensions** (story 459): their components, public routes and writes
  to their own tables, which every node now opens; their writes to the site's content are
  refused there (409). With more than one node, an extension's tables need Postgres.

**Moving changes between sites**

- **A staged workspace is taken whole** (story 457): it is applied or rejected as it is, and
  in the back office shows Apply, Reject and Open to work in. A conflict in a staged
  workspace is settled only once someone opens it to work in
  (`POST <plugin>/api/workspaces/{key}/editable`), so `POST /{key}/conflicts`, a file's
  `resolve` and `update` are refused (409) in one not opened.
- **A staged change that conflicts goes back to where it was made** (story 458): *Reject and
  send back* (`POST <plugin>/api/workspaces/{key}/send-back`, the back office's merge view,
  the remote protocol, `crombolo changes send-back <workspace> -o <file>`) rejects a staged
  workspace and gives one change bundle holding this site's changes behind its conflicts,
  naming them in its new `includes`. Staged where the changes were made, it opens a workspace
  of its own to settle them in, and what that merge sends back includes them, so it applies
  here without the conflict. A change this site took from there, or sent back before, is not
  sent again: with nothing left to send, send-back is refused (409). A staged workspace's
  merge report names the change here behind each conflict (`lastChange`).
- **Who may see a page moves with its changes** (story 460). Setting, changing or removing
  a page's members-only rule in a workspace lands in the workspace, is served on its
  address, and merges with it into Shared. Set straight in Shared, it is live at once, so it
  closes the person's change and raises `Crombolo.ChangePublished` with the new
  `Kind: access`, as an unpublish or a move does. A change's bundle carries each page's rule
  (`access` in its page state: sign-in and error pages by key, groups and members by name),
  and staging it on another site applies it, so a locked site has members-only pages; one
  naming a sign-in or error page the site, the workspace and the change all lack is refused
  (409), and a group the site lacks is staged all the same and named in `notes`, in the
  stage and check answers and the merge view. Changed on both sides it is a conflict on the
  page's `@access` field ("who may see it"), settled `mine` or `theirs` as any field is.
- **A change to an extension's items waits for the version it was made with** (story 462).
  A change touching an extension's root, the pages it ships or its types names the extension
  and the version installed where it was made (`extensions` in its bundle). On a site
  running an older version it stages and waits, saying so in the stage and check answers'
  new `waiting`, the staged workspace's merge view and the back office ("Made with Shop
  2.1.0; this site has 2.0.0. Upgrade Shop to apply it."), and its merge, like a one-step
  apply, is refused (409) with those words until the site upgrades; then Apply goes through
  with nothing sent again. Onto a newer version, a site without the extension, or a site
  whose extension owns an item the change's site does not, it is refused before anything is
  staged. Where changes are made, a workspace opened before an extension was upgraded has a
  finding at its merge, `extension-upgraded`, for each of its items it changed from what
  Shared held before the upgrade, settled as a conflict is or accepted.
- **An import says whether it moved the schema:** `installBundleContent`'s result carries
  `schema: { before, after }`, the schema state as the import began and left it, so a host
  restarts the nodes still serving the old schema only when the two differ (story 453).

**Members**

- **Members held by another site say when that site can't be reached** (story 461): every
  member and member group operation answers 503 naming its address, within
  `members.timeoutMs` (5000 by default); the Members and Member groups lists and a
  member's editor show that line with Try again in place of the list or form, and come
  back once it answers. `/health` has a `members` entry, `degraded` and since when while
  it isn't answering, and stays 200 for it; it never waits on that site.

**Sites and templates**

- **The headless Harbourstone demos are styled with Tailwind too:** the Next.js and
  single-page apps through Tailwind's PostCSS plugin, with the site's theme and shared
  patterns as `@theme` and `@utility` in each app's `globals.css`, and the CMS's own views
  of `harbourstone-next` as the other demos are.
- **A template's front end brings its own build packages:** a site's `web/package.json`
  dev dependencies beyond what `crombolo init` writes travel in its template
  (`webDevDependencies` in `template.json`), and `init` adds them to the `web/package.json`
  it writes, so a site made from it builds as the demo does.

### Fixes

- **Answering a page's conflicts no longer undoes what Shared changed without one** (story
  463): the page began again from Shared's latest but kept the workspace's copy of every
  field not answered `theirs`, so a field Shared changed that the workspace never touched,
  such as its name, was put back when the workspace merged.
- **A page restored to where it was is not held to its type's placement rules** (story 459),
  as one restored with no target was not: the back office's Restore names the original
  parent. This applies to every page, not only an extension's.
- **Two changes to one file staged together no longer conflict with themselves:** a language
  renamed twice, or a type, stylesheet or component edited in two changes, staged into one
  workspace, merges as the last of them left it (story 457).
- **A command run beside a busy SQLite site waits rather than failing.** SQLite waited 5
  seconds for the write lock whatever `CROMBOLO_LOCK_TIMEOUT_SECONDS` said; it now waits
  as long as that says, 15 seconds by default, as Postgres does. And search indexing,
  which right after a large import or publish commits page after page, pauses for a
  moment every 200ms on SQLite, so a save or a command waiting for the lock gets it
  instead of being told "Someone else is changing this content right now".
- **The container image builds between releases.** It packs this checkout's packages
  whether or not the registry holds their version (`publish-packages.ts --dry-run
  --pack-all`); after a release, when it did, the image was built with nothing in it.
- **Next.js 16.4.6** for new sites' front ends (`crombolo init --next`, and the demos):
  16.4.3, pinned before, has a security advisory, and Next.js refuses to build with it.

### Upgrade notes

- **Breaking: extensions run no headless work** (story 459). Jobs, schedules and content
  event handlers, and the `events.content` permission, are refused at `extension check`,
  discovery and install, by name. An extension installed before that declares one is left
  off at start, with the reason in Installed and `crombolo extension list`, until a version
  without it is installed. A bundle the site's config imports is the site's own code and
  keeps them.
- **Breaking: public routes and pages need a root** (story 459). An installed extension
  with `routes.public` or shipped pages and no `crombolo.root`, or answering a site route
  outside its root, is left off at start, saying so: its public pages stop when the CMS is
  upgraded, until a version declaring a root is installed. Run `crombolo extension list`
  after upgrading to see which.
- **Breaking: a one-step apply that conflicts leaves its workspace locked** (story 457).
  `PUT changes` with conflicts used to leave a workspace to edit; it now leaves a staged
  one, applied or rejected whole, and a host or script that settled the conflicts in it
  must first open it to work in (`POST <plugin>/api/workspaces/{key}/editable`).
- **A staged workspace opened to work in merges as a change of its own** (story 458), under
  the workspace's key, recording the staged changes as applied; a locked one still merges
  under the staged change's key. A host matching merges to changes by key should expect
  either.
- **On a site requiring workspaces, a page's members-only rule waits for its publish**
  (story 460). The public access routes now honour the workspace header: the back office's
  rule lands in the person's own workspace and reaches the site with the page's next
  publish, where it used to apply at once, and a rule set with no workspace named is
  refused (409).
- **`Crombolo.ChangePublished` has a new `Kind`, `access`** (story 460): a consumer that
  switches on `Kind` should take it as a change to who may see the page, with nothing
  published.
- **With more than one node, an extension with tables needs Postgres** (story 459): every
  node now opens them.
- **A change to an extension's items now waits for its version** (story 462): a pipeline
  promoting changes should upgrade an extension on each site before the changes made with
  its new version arrive, or expect them to wait (`waiting` in the stage answer, 409 on a
  one-step apply). Changes exported by an earlier release name no versions and are staged
  as before. The stage answer is 409 with `refused: true` when a change is refused before
  anything is staged, as the check's already was.
- **Members held by another site** (story 461): a call to the site in `members.source`
  now gives up after 5 seconds, not 10; set `members.timeoutMs` for another limit.
  `/health` gains a `members` entry on such a site, and still answers 200 while that site
  is down: drain on the entry only if that is wanted.

### Migrations

- **112 `AddWorkspaceAccess`** (expand, 460): `workspace_document.access` and `base_access`,
  the rule a workspace set on its copy of a page and Shared's when it first set one.
- **111 `AddExtensionItems`** (expand, 459): `extension_item`, what each installed extension
  owns (its root page, the pages and the content, media and data types it ships), and the
  types a removed one leaves until the recycle bin holds none of their content.
- **110 `AddSentBackChanges`** (expand, 458): `sent_back_change`, each change a site sent
  back to where a staged change was made, with the send-back that carried it.

## v0.85.0 — 2026-11-28

### Features

**The content tree**

- **The main section is Site,** everything about the site, and its tree of pages and files
  is **Content**, the first place beneath it: Content, Media, Library, Translation,
  Structure, Code, and Workspaces at the right, set apart. Only the labels change: the
  section's alias, its addresses and its grants are as they were, and a user group's
  grants say Site and Content the same way.
- **A built-in Folder type** (`fileFolder`) beside File. The Create menu offers it right
  after File at the root and under every page, and only File and Folder under a File or a
  Folder. Its name is letters, digits and hyphens only (or `.well-known`). It holds Files
  and Folders, whose addresses take its name exactly; it answers nothing at its own
  address and stays out of menus and the sitemap.
- **A File's name is typed without its ending,** chosen beside it from the kinds of File
  the site serves, Markdown for a new one. Typing a whole name (`llms.txt`) picks its
  ending. A text File can be filled from a file uploaded above its body.
- **A File is previewed with Save and preview,** not beside its editor. A Markdown File's
  preview has a **Markdown | Rendered** switch, the rendered page sandboxed as an HTML File
  is.

**Workspaces**

- **Shared with user groups (451).** A workspace is shared with one or more user groups
  as well as people, and everyone in a group, now or later, can see and work in it;
  someone removed from the group no longer can.
  - **In the back office:** two autocomplete boxes, Groups and People, under Shared with,
    on the workspace's page and in the New workspace and Share dialogs, each choice saved
    as it is made. Its owner and the administrators always see it; those chosen are added
    to them. Sharing by email is left to the command line, and a workspace the command
    line opened to every editor says so, and can be limited to those chosen.
  - **The API:** `POST /{key}/groups { groupKey }` and `DELETE /{key}/groups/{groupKey}`
    (its owner only, an unknown group refused, each audited); a workspace answers
    `groupKeys`; `GET /{key}/members` answers `groups`; `GET /share-options` lists every
    approved back-office user and every user group but the administrators. See
    `docs/workspaces.md`.
- **Administrators see every workspace,** listed and readable whoever it is shared with,
  without asking. They edit in one only when it is shared with them.
- **A workspace's colour is its owner's to choose,** from the palette beside its name;
  Automatic goes back to the one it was given (`PATCH /{key} { colour }`, `#rrggbb` or
  null).
- **The workspaces list:** grouped by colour, each name on its colour in a text colour
  that reads on it; a green dot for the one this tab is in, and a button on each row to
  switch to it; Mine or All, a box that finds a workspace by any part of its name, and
  ten at a time; and a Merged section that folds away and looks back 30, 60, 90 or 180
  days.
- **Shared's page lists the workspaces,** each with its status as an icon and a Merge
  button; one with conflicts links to them instead.
- **A workspace with no conflicts links to all its changes,** read only, and merging from
  there merges at once when nothing is left to settle or accept.
- **A merge stays on its workspace** and shows what it merged: pages published, saved as
  drafts, sent for approval or deleted, and files changed, each linked; the same summary
  opens again from the Merged section.

**Tailwind**

- **Tailwind on every site (452).** A site's views, partials and components are styled
  with Tailwind's classes, with no import or build step. The server generates the CSS for
  the classes they use with Tailwind's JavaScript compiler (`tailwindcss` 4.3.5, no native
  binaries) at boot, on every save in the template editor and as views change in
  development, serves it at `/css/tailwind.css` through `asset()`, hashed and kept for a
  year, and links it in every page's head before the site's own stylesheets. A site's
  `css/tailwind.css` is the input, for `@theme`, `@utility`, plugins, `@source` and
  `@source inline(…)`; one that doesn't compile is logged with its line, the last good
  stylesheet stays served, and development shows it in a banner. `styles: { tailwind:
  false }` or `CROMBOLO_STYLES_TAILWIND=false` turns it off. See `docs/rendering.md`,
  "Styling with Tailwind".
  - **The typography plugin ships with the CMS:** `@plugin "@tailwindcss/typography";`
    works on any site, a bundle's included, with nothing installed.
  - **The template editor** completes classes inside `className`/`class` strings and
    `clsx`/`cn` calls, with their CSS, the variants, a swatch for a colour and the site's
    own theme and utilities, and shows a class's CSS on hover.
  - **New sites** get `css/tailwind.css`, so Tailwind's editor extension works locally,
    and every demo site and template is styled with Tailwind: utility classes in its
    components, its tokens in `@theme` and its shared patterns as `@utility` rules.

**The back office**

- **One look for every dialog's buttons:** the action green and last, Cancel, Close or
  Back before it, Delete in red, in the native dialogs and the modals alike.

**Blocks**

- **The block editors refuse what Umbraco's refuse (456).** Block List, Block Grid, Single
  Block and rich text's blocks are validated on the server as Umbraco validates them:
  fewer or more blocks than the data type's limits (`Minimum 2 entries, requires 1
  more.`, `Maximum 3 entries, 1 too many.`), a block or settings type the property does
  not offer, a grid block where its area's allowance, its limits or `allowAtRoot` keep it
  out, and every property inside a block, in its content and settings, at any depth and
  in each culture it is exposed in, for its mandatory and pattern rules, in its own
  messages. A problem is reported at Umbraco 14+'s path into the block
  (`$.values[0].value.contentData[1].values[?(@.alias == 'title' …)].value`), so the back
  office marks that block and that field. Validate, save and publish through the
  Management API, the command line and Library items refuse them, and so do content files,
  bundles and a change from another site, before anything is written, naming each page,
  property and path (`invalid-blocks`). See `docs/api-contract.md`, "Blocks are validated
  as Umbraco's are".
  - **`crombolo content check`** lists the pages and Library items whose blocks their
    next save would refuse, with each problem's path and words (exit 20 when there is
    one); the health check's **Content › Blocks** entry says the same.
  - **Blocks that vary by culture** (Umbraco 13+'s `expose`) render and are delivered in
    the page's culture: a block's values in that culture, its invariant ones otherwise,
    and a block not exposed there left out. Before, a page showed a varying block's first
    culture's values in every language.
  - **The Delivery API's blocks are Umbraco's shape,** compared field by field with
    Umbraco's documented output (`tests/fixtures/umbraco-delivery/`): a grid area is its
    alias and its spans from the data type (it was the area's key, spanning the grid), a
    block's `areaGridColumns` its block type's own, and a block's `content` and
    `settings` carry no `name`. The deliberate differences are listed in
    `docs/delivery-api.md`, "Blocks as Umbraco's".
  - **Rich text's blocks reach the page and the Delivery API.** A page's rich text holding
    blocks gave a view only its markup and the Delivery API an empty `blocks`; a view now
    gets a `RichTextValue` (printed, its markup) whose `blocks` are its items, and the
    Delivery API delivers them.
  - **The back office's block editors are covered end to end**, in the browser suite's
    `tests/browser/blocks/`.

### Migrations

- **107 `AddWorkspaceGroups`** (expand, 451): `workspace_group`, each user group a
  workspace is shared with, by key, with when it was added.
- **108 `FileTypeWording`** (expand, 450): the File type's description becomes "A content
  file" and its body's description is removed, as the type now ships. A site that
  installed 0.84.0 had the first wording, which no longer matched the built-in type.
- **109 `AddWorkspaceColour`** (expand): a workspace's `colour`, empty until its owner
  chooses one.

### Upgrade notes

- **Saves and imports Umbraco would refuse for their blocks are refused now (456).** Content
  saved before keeps rendering and stays published, but its next save or publish is
  refused until its blocks are fixed, and a content file, bundle or change from another
  site holding such blocks is refused whole. Run `crombolo content check` (or the health
  check's Content group) after upgrading: it lists each page and Library item to fix, and
  where. A draft may still be saved with an empty top-level field, as before.
- **A view reading rich text that holds blocks gets a `RichTextValue`** rather than a
  string (456). Printed, `html()` and `text()` give its markup as before; code that
  compared the value with a string, or called a string's methods on it, should read
  `String(value)` or `model.html(alias)`.
- **Tailwind's base reset now applies to every page (452).** Each page links a generated
  stylesheet that includes Tailwind's preflight, which zeroes margins, makes headings the
  size of body text, takes the bullets and numbers off lists and makes images block-level,
  wherever the site's own CSS doesn't say otherwise. Look over an existing site's pages
  after upgrading; to keep them exactly as they were, set `styles: { tailwind: false }` in
  `crombolo.config.ts` or `CROMBOLO_STYLES_TAILWIND=false`. A site with its own
  `css/tailwind.css` from a build of its own will find it read as the input now, and the
  generated stylesheet served at its address.
- **Administrators now see every workspace (451),** in their list and readable, where
  before they had to ask (`includePrivate=true`, still accepted). A site whose
  administrators shouldn't see a workspace's work in progress should know this before
  upgrading.
- **Nothing to do for workspace groups (451) or the Folder type:** every workspace is
  shared with the people it was, and with no group until its owner chooses one;
  extensionless Files made as folders on 0.84.0 still work as folders.

## v0.84.0 — 2026-11-28

### Features

- **A content item served as a file (450).** A built-in **File** type puts a file such as
  `llms.txt`, a verification file or a guide for agents in the content tree, served at its
  name exactly, extension included, at the root, under any page, or inside a folder File.
  Its body is text edited in the editor its extension chooses (Markdown with its preview,
  a text area, the code editor in JSON, XML or HTML, an SVG with its image, a CSV with its
  first rows as a table) or an upload of at most 10 MB for a PDF or an image. JSON and XML
  that aren't well-formed are refused naming the line and column, in the editor and on the
  server; an extension off the list, and two items at one address, are refused naming them.
  Files answer after the CMS's paths and `public/`, and before the generated `robots.txt`
  and `sitemap.xml` (which a File of that name replaces), routes and pages; saving one that
  something above it answers warns, naming what wins, as do the server's start-up log and
  `crombolo components check`. A File is cached, protected, previewed, scheduled, approved,
  held in a workspace and moved between sites as a page is. The Create menu offers it
  everywhere, `file('/llms.txt')` links to one from a view, the template editor's Insert
  menu has **A link to a file**, and the Delivery API lists Files with their address, type
  and size and answers their bytes at `v2/file?path=`. See `docs/rendering.md`, "Files in
  the content tree".
- **A lost connection says so, and comes back by itself.** When the back office can't
  reach the server (a request fails on the network, or a gateway answers for a server it
  can't reach), a dialog opens over the dimmed, blurred page with **Try to reconnect**. It
  also tries every 5 seconds, and closes once the server answers. Reads made meanwhile are
  asked again then, so screens fill back in. A save is never sent twice: it fails as it
  did, and the dialog says to save again once reconnected. The server's own 503s, such as
  another site that holds members not answering, don't open it.
- **The content footer's buttons are strong and clear.** Save and preview, Save, and Save
  and publish each have a solid colour from the site's palette with light text: cocoa,
  terracotta and green. Save and preview no longer looks disabled.
- **A create says it was saved.** The first save of anything new (a member group, a page, a
  data type) shows its "created" toast. The back office's client used to drop it when it
  read the new item's address, so the toast only appeared on the second save.
- **Saving a workflow says what's wrong in plain words.** A refused save names the stage,
  as in "Review needs at least one group to approve it." It opens that stage and shows the
  problem under the field. A stage with no approver group is caught before anything is
  sent. Required fields carry the asterisk, as in the content editor.
- **Approvals point to the designer.** With no workflow, Approvals says "You have no
  approval workflows", with "Create one here" for someone who may make one. With some,
  "Edit workflows" sits above the list, and a page's Workflow tab links to its workflow.
- **Problems and notes look the same everywhere.** A refused save's problems ("Not saved"
  and "Not imported") are a red callout in the workflow designer, Forms, Deployment
  pipelines and schema transfer. Notices are amber and information is white, the same
  element for each.
- **Webhooks:**
  - the list says "No webhooks created" when there are none;
  - a webhook's name and description are the first fields in Details, with the header
    showing its name.
- **Settings, tidied:**
  - People is now **Access**, first in the list;
  - Extension insights opens with the same title as every other tool;
  - Service status shows its information counts in grey, so only warnings are amber;
  - the tabs of Search, Content settings and Extensions are no longer cut off;
  - a member group's screen shows its Id only;
  - several descriptions are shorter: the caches, service accounts, users and groups,
    trusted signers, and e-mail.
- **Trusted signers:** the steps to add your own key are in a section you open, in place of
  the Add my key button.
- **A page's sharing links to its Caching tab,** where its type has one.

### Fixes

- **A new page can be published straight after its first save.** Save and publish, or
  Save and preview then Save and publish, on a page just created was refused (428) until
  the page was opened again. The back office never learnt the new page's revision, because
  it rebuilds a create's answer without the header naming the page.
- **The Servers check** failed with "Cannot access 'latest' before initialization" on any
  server reporting the published content it serves (since 0.25.0).

### Upgrade notes

- No migration: the File type and its body's data type are added at the first boot.
- An upload is kept in the site's file store under `files/`, which `/media/` never serves.
  A CDN pointed straight at the store's root (`CROMBOLO_MEDIA_PUBLIC_URL`, or an S3 or
  Azure public address) must not serve that prefix.

## v0.83.0 — 2026-11-27

### Features

- **Preview as a member of a group (443).** The preview toolbar's visitor switch offers
  "Signed out" and "A member of…" to anyone who previews, not only those who can open
  Members. The page renders for a stand-in member in the chosen groups, so its
  personalised parts, `site()` queries, search and protected media show what those groups
  would see; a part that looks the member up shows what it would for an unknown member.
  Previewing as a real member is gone, and a choice made before is read as signed out.
  Each switch is in the audit log as `preview as groups` or `preview signed out`.
- **A site's members held by another site (444).** With `members.source`
  (`CROMBOLO_MEMBERS_SOURCE`) and `members.client` (`CROMBOLO_MEMBERS_CLIENT_ID`,
  `CROMBOLO_MEMBERS_CLIENT_SECRET`), the site content is made on works on the members of
  the site that serves them, through that site's Management API as one of its service
  accounts. The Members section, the member and group pickers, a page's Public Access,
  preview's groups and `site().members` all reach that site, and this one keeps no members:
  member sign-in, registration, reset, external sign-in and the Delivery API's member
  routes answer 404, `--with-members` is refused, and a bundle carrying members is refused
  at its check. A group renamed from here rewrites this site's rules naming it, after a
  warning counting the pages. While that site isn't answering, the Members section says so,
  with Try again. On the site that holds the members, `members.actorsFrom`
  (`CROMBOLO_MEMBERS_ACTORS_FROM`) names the service accounts trusted to say who they act
  for: a change through one is audited as that person, through the account.
- **A provisioned member is changed only by what provisioned it (445).** With
  `members.managedBy` (`CROMBOLO_MEMBERS_MANAGED_BY`) naming a directory's API clients, a
  member one of them creates remembers it, and anyone else's change to their name,
  e-mail, username, approval, groups, properties or existence is refused, administrators
  included, in the back office, the Management API, the command line, the remote protocol
  and `site().members`. Their password, two-factor and an unlock stay the site's. The
  manager hands a member back with `DELETE <backoffice>/crombolo/api/members/{key}/manager`.
  The Members section marks them, and opens them read-only with who keeps them.
- **A site open only to its back-office users (446).** `siteAccess: 'users'`
  (`CROMBOLO_SITE_ACCESS=users`) lets nobody see the site but people who can sign in to its
  back office, on every role, a `web` node included. A browser not signed in is sent to the
  back office's sign-in and back; an API call is a 401. The sign-in, `/health`, the
  Management API, the remote, the Delivery API with its key, a workspace's link and a
  preview link go on as before. Every answer is marked `noindex, nofollow` and
  `Cache-Control: private`, and `robots.txt` disallows everything. The session is read,
  never refreshed, so signing out closes the site at once. The site and its back office
  must be on one host.
- **The site's code no longer sees the back office's cookies (446).** The access, refresh,
  session and two-factor cookies are taken from what the renderer, `headers()` and
  `cookies()`, middleware, routes and actions are given, on every site.
- **One way in goes straight there (446).** With `allowLocalLogin: false` and a single
  back-office identity provider, the login screen is skipped for the provider; a refused
  sign-in shows its error with Try again.
- **Shared answers the workspace routes (447).** Under the key `shared`, which no
  workspace can have, `<backoffice>/crombolo/api/workspaces/shared` reads Shared as the
  site serves it: `render`, `pages`, `errors` and `check` (Shared's own check), with
  `diff` empty, and refuses with a sentence what only a workspace does (renaming,
  discarding, members, merging from it, `update`, `conflicts`, `pending`, `site-files`).
  `GET /` lists Shared first, with `shared: true`. `Crombolo-Workspace: shared` on the
  Management API is the same as no header, and the command line takes `shared` wherever
  it names a workspace: `crombolo workspace check shared`.
- **A way to look at Shared on a closed site (447).** `POST …/shared/open` lets the
  caller's browser in at the site's own address, once, and `…/shared/links` makes,
  lists and withdraws links for someone with no account. Either becomes a host-only
  `crombolo-shared` cookie that lets its holder read the site, its routes and the
  Delivery API past `siteAccess: 'users'`, never the back office or the Management API.
  A link only lets its holder look, unless an administrator made it with `writes: true`;
  `open` writes only for an administrator. A link stops when it lapses or is withdrawn,
  and when its maker loses the Content section, is disabled or is deleted. Making, using
  and withdrawing one is audited.
- **One setting caps every link (447).** `links.maxDays` (`CROMBOLO_LINK_MAX_DAYS`), 0 by
  default, which makes none, caps links to a workspace and to Shared, in place of
  `CROMBOLO_WORKSPACE_LINK_MAX_DAYS` (30).
- **The command line on members another site holds (448).** With `members.source` set,
  `crombolo members …`, `members groups …` and `content access`, and the remote protocol's
  member routes, work on that site's members, where they were refused, including on this
  site's database with no server running. `members show` and the back office's sign-ins
  panel list the providers a member signs in with as that site knows them, and
  `members reset-password` has that site send the link, or prints the one it hands back.
  `members link` runs on that site, against its members and its member identity
  providers, and prints its report. Each write is audited there as the person, through the
  account. The site that holds the members answers
  `POST <backoffice>/crombolo/api/members/{key}/reset-link` and
  `POST <backoffice>/crombolo/api/members/link` for a principal with Members.

### Migrations

- **105 `AddMemberManager`** (expand, 445): `member.managed_by`, the API client that keeps
  a member; empty for every member there was.
- **106 `AddSharedLinks`** (expand, 447): `shared_link`, each link to Shared by the
  SHA-256 of its secret, its maker, whether it writes, when it lapses and when it was
  withdrawn.

### Upgrade notes

- **Previewing as a real member is gone (443).** Anyone who previews now chooses signed
  out or a member of chosen groups, and a choice made before reads as signed out. A part
  that reads a member's own details previews as it would for an unknown member.
- **Workspace links stop working unless `CROMBOLO_LINK_MAX_DAYS` is set (447).** It
  defaults to 0, which makes no links and lets none in. `CROMBOLO_WORKSPACE_LINK_MAX_DAYS`
  is still read for this release where the new one is unset, with a warning at start-up;
  set `CROMBOLO_LINK_MAX_DAYS` (or `links: { maxDays }` in `crombolo.config.ts`, in place
  of `workspaceLinkMaxDays`, which is no longer read) to the days you allowed before, 30
  by default, to keep them.
- **A tool listing `GET …/api/workspaces`** now finds Shared first, marked `shared: true`
  (447): leave it out by that to list only workspaces.
- **A site whose views, middleware or routes read the back office's cookies** no longer
  finds them there (446). Nothing in crombolo needed them; a site that did should ask
  the Management API instead.
- **With `allowLocalLogin: false` and one back-office provider,** the login screen is no
  longer shown (446); signing out and opening the back office again goes back to the
  provider.
- **Nothing to do unless you set `members.managedBy` (445).** Members from before it have
  no manager: only members the directory creates after it is set are kept by it.
- **Nothing to do unless you set `members.source` (444, 448).** Before you do, make a
  service account with Members on the site that holds the members, and give its client id
  and secret to this site; add its client id to that site's `members.actorsFrom` to have
  the person who acted named in its audit. Members already on this site stay in its
  database but are no longer used.

## v0.82.0 — 2026-11-26

### Features

- **A member resets their password (282).** A member asks with their e-mail address and is
  sent a link to the site's own page (`members.resetPasswordPage`), drawn with
  `<ForgotPasswordForm />` and `<ResetPasswordForm />`. The answer is the same for any
  address; the link works once, for a day, and setting the password unlocks the account and
  ends every session. A member with no password sets one the same way; one who signs in
  through an identity provider is told so instead. The e-mail is crombolo's, or the site's
  through `members.resetPasswordEmail`.
- **Member sign-in is rate limited (282),** per IP and shared by every server, as asking for
  a link is per address and per IP: `members.rateLimits`, high enough by default for an
  office behind one address.
- **`crombolo members reset-password` sends the link (282),** or prints it where the site
  cannot send mail; `--password` sets one directly, as it did before.

- **A ready-to-run container image (087).** `ghcr.io/kineco-au/crombolo:<version>`, published
  with each release for amd64 and arm64: started with a setup code it makes a site in its
  `/data` volume and opens "Set up your new site"; a pipeline builds its site on top in three
  lines. It runs as a user other than root, and Deno is in it, so extensions run.
- **`crombolo install` (087)** installs a site's packages and checks it would start: its
  crombolo version, its extensions, and that its views and back-office screens build.
- **Webhooks for approvals (441).** Each step of a request raises one: sent, a stage reached,
  approved, sent back, withdrawn, stalled and finished, with the facts (the page, the
  workflow and stage, who acted, when) and never a comment. A webhook can be narrowed to
  some workflows, in its file or a new Workflows panel on its screen.
- **Webhooks for media, Library items and emptied bins (440).** A media item moved, moved
  to the bin, restored or sorted raises its event, as a page does; every Library change
  does too, with the published pages that show it in Crombolo's payload (`UsedBy`). Emptying
  a bin raises one event listing every item it deleted, in place of a delete for each.
- **Every event is renamed `Crombolo.` and its word (440):** `Umbraco.ContentPublish` is
  `Crombolo.ContentPublish`, and so on, for webhooks, the site's event handlers and
  extensions alike. Deleting, restoring, emptying the bin and rolling back a Library item
  are audited now too.
- **A change from another site that meets a local edit can be settled (439).** The field
  both sides changed is staged with the change's value and waits as a conflict with both
  values, answered field by field in the workspace's conflicts, as a workspace's own page
  conflict is; then the change applies. Before, the incoming value was dropped, and the
  only way through was to type it again.
- **A workflow nobody can approve says so (229).** Sending a page through a stage with
  nobody who could approve it is refused, naming the stage and its groups. A page already
  waiting at one says so, and administrators are e-mailed once. The Content status check
  lists each such stage, and the workflow designer marks a group that is not there. Only
  enabled people count, and not the sender where self-approval is refused, so a disabled
  member no longer holds a page up.
- **Every behaviour proven on Postgres as well as SQLite (085).** CI runs the unit suite on
  both databases on every push to `main`, and the integration files where the database
  matters (first boot, upgrade, split servers, restart, workspaces, moving changes) on
  Postgres too. Each test that runs on one database only is listed in `docs/testing.md`
  with why, and a test holds that list to the code. Three that skipped Postgres now run on
  both: production refusing pending steps, for crombolo's, the site's and a bundle's.

### Fixes

- **A person linked to an identity provider before their first sign-in is found by the token
  exchange.** A link made with `PUT users/{key}/logins` carried no identity, so an exchange
  acting as that person was refused until they had signed in once. Where the provider
  names people by `sub`, the link's subject now stands for it, and is recorded.

### Migrations

- **104 `RenameWebhookEvents`** (expand, 440, 441): each webhook kept in the database renamed
  to the events' new names, and `webhook.workflows`, the workflows a webhook hears.
- **103 `AddMemberPasswordReset`** (expand, 282): `member_reset_token`, the links sent to
  members by their hash, and `rate_limit_hit`, the requests counted against a limit.

### Upgrade notes

- **Every event name changed (440), and an old one is refused.** Change each name in your
  webhook files (`schema/webhooks/*.toml`), the `events` in `crombolo.config.ts`, and any
  extension of your own; `Webhook-Event` sends the new names, so a receiver matching on it
  changes too. Webhooks made in Settings were renamed for you (migration 104).

  | Before | Now |
  | --- | --- |
  | `Umbraco.ContentSaved` … `Umbraco.ContentRolledBack` | `Crombolo.ContentSaved` … `Crombolo.ContentRolledBack` |
  | `Umbraco.MediaSave`, `Umbraco.MediaDelete` | `Crombolo.MediaSave`, `Crombolo.MediaDelete` |
  | `Umbraco.ContentEmptiedRecycleBin`, `mediaMoved`, `mediaMovedToRecycleBin`, `mediaEmptiedRecycleBin` | `Crombolo.ContentEmptiedRecycleBin`, `Crombolo.MediaMoved`, `Crombolo.MediaMovedToRecycleBin`, `Crombolo.MediaEmptiedRecycleBin` |
  | `Umbraco.Element…` | `Crombolo.Element…` |
- **Emptying a bin no longer raises a delete for each item (440):** it raises
  `Crombolo.ContentEmptiedRecycleBin` or `Crombolo.MediaEmptiedRecycleBin` once. A receiver
  that cleared its cache on each delete listens for those too.
- **A workflow whose stage has nobody who could approve it now refuses to send (229).** A
  stage whose only approver is the sender, where self-approval is refused, counts as
  nobody. Run the Content status check, "Approval workflows", after upgrading, and add
  someone to each group it names.
- **`crombolo members reset-password` sends a link now.** A script that relied on it
  setting a password passes `--password` (with `--stdin` to give one).
- **Member sign-in allows 60 attempts a minute from one IP** by default. A site whose
  members sign in from one address in greater numbers raises
  `members.rateLimits.signInPerIpPerMinute`.

## v0.81.0 — 2026-11-26

### Features

- **Members sign in with Azure AD B2C (191).** `b2c()` takes a tenant's user flows:
  sign in, sign up, reset password and edit profile, each started by name
  (`externalSignInUrl(id, returnUrl, { flow })`). A forgotten password starts the
  reset. Any member provider can fill member properties from claims at every
  sign-in, name pages for a cancelled or failed sign-in, link by another claim, and
  end the provider's own session on signing out. `docs/operations.md`, "Azure AD B2C".
- **The site's own code reads and changes members (207).** `site().members` acts as the
  signed-in member, for their own record as far as their member type lets them, and in
  a job or an event handler as the API user `members.actAs` names. Members are listed a
  page at a time, put in the groups the config lists, and every change is audited.
  A signed-in member's `properties` hold what they may see of themselves, which
  `/umbraco/members/current` now answers too. A route reached with a member's token is
  given the member as a page is, no longer with their sign-in details.
- **Staff screens of the site's own (431).** `backoffice.sections` in `crombolo.config.ts`
  gives the back office a section of the site's: a grant offered in each group's Access,
  places in the row under the header, as Content's, each a menu of screens the site's
  own back-office code draws, built for the browser and served from that build. Routes
  below it answer only those who hold it, with `site()` acting as them, and a named
  query's caller has `user()` beside `member()`, so pages and staff share one set of
  queries. An extension declares a section the same way, `crombolo.sections`, its
  screens described. `docs/rendering.md`, "Staff screens".
- **Panels of the site's own, and modules from its packages (437).** `backoffice.panels`
  gives the site side panels, beside every section and opened from the header, each a grant
  of its own, with routes behind it. A screen's or panel's module may be a package the site
  depends on (`@acme/host/backoffice/help.ts`), so a config composed in a wrapper package
  brings its own code. What an extension's back-office code gave, a drawer or a section,
  now has a home in the site.
- **Service accounts in Settings (433).** The accounts other systems and the site's own
  code sign in as have a card of their own, for administrators: each says what it is used
  for, when each client id was last used, and its activity. A secret is made by the site and
  shown once; replacing one can keep the old working for a day or a week, so nothing using it
  stops. Taking away an account or client id the site's settings name says what will stop,
  and asks. A used account can be deleted. `crombolo api-client rotate --old-stops day|week`
  does the same from the command line.
- **The site's own code as the back office starts (438).** `backoffice.entryPoints` runs
  modules of the site's, or of a package it depends on, for everyone signed in, free to
  register what the back office offers: a workspace context, a profile card, a header app.
  A panel with `everyone: true` needs no grant.
- **Extensions no longer run their own code in the back office (431).** Their screens
  are described. `backoffice.code` and the Unrestricted level are retired, and with them
  `CROMBOLO_UNRESTRICTED_EXTENSIONS`; the back office's content security policy no
  longer names extensions' origins, which are their server halves'.
- **Imported members keep their identity provider sign-in (432).** A site export with
  members carries each one's links to identity providers, sealed with them, and the import
  makes them, so a member brought from another site signs in through B2C as themselves.
  `crombolo members link --provider b2c --property aDObjectID` links members already here
  from the id an Umbraco site kept. A link another member holds is left out, naming both,
  one to a provider the site does not declare is kept and said, and each is audited. A
  member's Info, and `members show`, say which providers they sign in with.
- **Each workspace makes its own new pages (436).** An item's key was unique across the
  whole site, so a workspace still open with a new page held its key, and nothing else
  could make that page, the same change staged into another workspace included. A key is
  unique in Shared and within each workspace now. The first workspace merged makes the
  item; a later one holding the same change merges as a change to it, and one holding a
  different copy merges field by field, each difference a conflict to answer. Anything
  that reads an item by its key without a workspace reads Shared's.
- **An extension runs only what was installed, and writes no script into the site (435).**
  Its process cannot run code from text (`eval`, `new Function`) or load a module it did
  not bring, and keeps its files through the host rather than in a folder of its own. An
  extension may not bring an HTML, SVG or XML file into `public/`, and every such file
  there, the site's own included, is served sandboxed, as media is. Rich text an extension
  saves is cleaned of script before it is stored, and it is told what was removed.

### Fixes

- **Only an administrator gives an API user a secret.** Anyone who held Users could add
  one to any API user that was not an administrator, and sign in with what its groups
  may do, groups they might not own. Others now get `AdministratorsOnly` (403).
  Listing and removing secrets are unchanged.
- **A remembered side panel opens again after a reload when another panel's package loads
  first.** It was looked for once, among the first panels to arrive.
- **A staged change no longer takes another workspace's content type (434).** A type
  staged in one workspace was taken for the site's own, so a page staged in another
  workspace was made with it, and the first workspace could then not be discarded on
  Postgres, holding its pages' keys and blocking every later stage of them. A page whose
  type is in neither the site nor its workspace is now a conflict saying so, a change's
  types are made before its pages, so one change may carry both, a page another open
  workspace is making is a conflict naming that workspace, and a staging conflict says
  which step failed. A workspace discards its pages before its types, and one whose types
  are used outside it is refused, naming what uses them, rather than failing.

### Migrations

- **102 `AddServiceAccountSecrets`** (expand, 433): when each client id was last used, and
  the secret it is moving from with when that stops, on `user_client_credential`.
- **101 `KeysPerWorkspace`** (expand, 436): an item's key unique in Shared and within each
  workspace, by two partial indexes, with one for reading by key. On SQLite the `node`
  table is rebuilt, with foreign keys off for the step and checked before it commits.

### Upgrade notes

- **API users have moved to Settings → Service accounts (433),** for administrators alone.
  Anyone else who looked after API users from Users can no longer; an administrator does it
  there. Users lists people now.
- **An extension that ships back-office code** (`src/backoffice/`, a manifest entry
  naming a module, or `backoffice.code`) is left off at start, saying why, and refused at
  install. Describe its screens in its server half (`docs/extensions.md`, "Screens") and
  publish it again; `crombolo extension migrate` says what to change. Neither of
  crombolo's own extensions is affected.
- **`CROMBOLO_UNRESTRICTED_EXTENSIONS`** does nothing now: take it out. A start with it
  set says so.
- **A workspace that would not discard** since a page elsewhere used its type: discarding
  it now names that page. Remove or retype the page, then discard the workspace.
- **Migration 101 rebuilds SQLite's `node` table (436),** the table every page, media item,
  Library item and type is in. It takes a moment on a large site and needs room for a
  second copy of the table while it runs: back up first, as for any upgrade. On Postgres
  it changes indexes only.
- **An extension that keeps files in its own folder (435)** reads and writes them through
  the host now; one that runs code from text, or loads a module it fetched, is stopped and
  logged. Neither of crombolo's own extensions does either.
- **An HTML, SVG or XML file in `public/` is served sandboxed (435):** it still shows, and
  runs no script. A page the site needs to run script belongs in its components, not
  `public/`.

## v0.80.1 — 2026-11-25

### Changes

- The Crombolo demo is reworked: Documentation in place of About, with every command and
  every setting generated from the code; Getting started, with pages for a fresh site, a
  template, the source code, and building and deploying changes, with a left menu and step
  buttons; a banner; a new header with a logo and a language dropdown; and a new footer.
- `crombolo init` makes every folder a site is read from, empty or from a template: `content/`,
  `css/`, `scripts/`, `components/blocks/` and the folders in `schema/`.
- Every template has a README, saying what the site is for and what its folders hold, which
  `crombolo init` puts in the new site.
- A page, media item or Library item deleted where it is made goes to the recycle bin of
  the site its change is applied to, with its history, instead of being deleted there for
  good; a restore or a revert passed on takes it out again (430).

### Fixes

- A page restored from the recycle bin, its change passed on, is taken out of the other
  site's bin: the merge had refused it as no longer in Shared (430).

No migrations.

### Upgrade notes

- A deletion that must be permanent everywhere, for privacy say, now also needs the recycle
  bin emptied on each site it was passed on to. A site that takes its content by change
  allows that (430).

## v0.80.0 — 2026-11-25

### Features

- **Workspaces has a place of its own, and its controls are at the end of the Content
  menu (428).** New workspace, Merge, Share and Delete are icons at the right of the strip
  under Content, their words shown as tooltips; Merge, Share and Delete are off in Shared,
  and say why. The workspace switch follows them, the workspace's colour a dot beside its
  name, and the strip is no longer tinted in that colour. Deleting a workspace, which the
  back office could not do before, asks first and says how many changes are lost with it.
- **Workspaces, the last item of that menu,** lists Shared and every workspace in the
  sidebar, the one the tab is in marked, and shows the one chosen beside it: what it is for,
  who can see it, who made it and when, who it is shared with, and its changes and
  conflicts. Its owner renames it, describes it and chooses who sees it there, and it is
  entered, merged, shared and deleted from there.
- **The switch's list is shorter:** Shared in a section of its own, then the workspaces,
  then the changes, the merge and the address of the one the tab is in. "New workspace",
  "Share" and "All workspaces" are gone from it, and a press outside it, or Escape, closes it.
- **Merging a workspace is a view of its own,** in place of the dialog: what it changes,
  a box for each page, move, delete and file, opened to see each field before and after; each
  conflict with both versions side by side; each thing to accept; and Merge into Shared in a
  bar at the foot, as a page's Save is. Its address holds it, so Back, a reload and a
  link return to it.
- **Every tree shows what the workspace holds.** While a tab is in a workspace, each item
  the workspace changed carries a dot in its colour after its name, with a word where more
  is to be said (New, Moved, Deleted), in Pages, Media, Library, Translation, Structure and
  Code alike; an item that only holds a change below it carries a fainter dot. Everything
  unmarked is as Shared has it. The edit icon the Pages tree showed on a changed page is gone.
- **A new workspace is given a name and a description.**
- **"Save in a new workspace" is gone** from a page's bar: a workspace is opened from the
  strip under Content.
- **Who can see a workspace is a choice of two,** "Admins" or "Admins and Editors", in place
  of the tick box "Everyone who may edit can see it". Its owner and the people it is shared
  with always see it.
- **Someone opening an item another workspace changed is always told,** where that change
  was made in the last seven days. The option "Tell others when they open something it
  changed" is gone.
- **A site file carries the schema the site has (427).** A whole-site export of a site whose
  types are only in its database carried no schema. It carries them now, written from the
  database with its data types, languages and approval workflows, and the site is given the
  files too, in its schema folder and store. The export says so, and why where it could not.
- **Users are in Settings (429).** The top menu has no Users tab: Settings has a card, "Users
  and groups", for whoever holds Users, and their screens are at `section/settings/users`. Old
  addresses forward. A group holding Users needs Settings too.
- **Every dialog has a title bar.** Confirmations and the back office's other dialogs, its own
  and Crombolo's, show their title in a bar of its own colour above what they say.
- **The back office asks in its own dialogs.** Deleting a form or an entry, removing a
  form's page, group or workflow, deleting a workflow and revoking a command-line token
  ask in the back office's confirmation dialog, no longer the browser's. The workspace
  dialogs (new, changes, merge, share, every workspace) and values per environment look
  like the rest of the back office.
- **The demo, rethought.** The home page says what Crombolo is, "the open source CMS for the
  agentic era", for anyone deciding; a page for editors shows the back office (editing and
  preview, a personal workspace, sharing, publishing), and the page for developers opens on
  "a CMS for agent-assisted development" with the command line below. Every image is a
  screenshot of Crombolo itself, and the People page is gone: the people stay in the Library,
  naming the blog's authors. The demo's hero block gains "Show the image as it is", for
  artwork shown beside the text, or below it on a narrow screen, rather than dimmed behind it.
- **An extension that uses the browser's `confirm`, `alert` or `prompt` is refused**, or
  one that makes a dialog on the page: `crombolo extension check` names each file, and an
  install that lands one is removed again (`docs/bundles.md`).

### Fixes

- **A save that fails always says so.** Saving a page with no name did nothing anyone could
  see; nor did one refused for a permission, for a page no longer there, or by its fields
  where that stops it. Each now shows a notification saying why, for pages, media, Library
  items and blueprints, and for publishing, scheduling and previewing. A name of spaces
  alone counts as none. Publishing with descendants no longer says an unnamed page was saved.
- **The workspace switch keeps up with the workspace.** Its count of changes, and whether
  Merge is offered, were read once as the back office loaded, so a page saved since was not
  counted until a reload; and a workspace renamed kept its old name in the switch. Both are
  read again whenever something is saved or a workspace is renamed.
- **The workspace switch's menu is seen again.** Since the switch moved to the start of the
  strip under Content (419), its menu opened off the left of the screen, clipped by the strip,
  so nobody could see where to open, merge or share a workspace. It opens below the switch.
- **A refusal's reason reaches the person.** The back office replaced what the server said of a
  403 or a 404 with the status's own name; it keeps the server's reason now.

### Migrations

- **099 `AddWorkspaceDescription`** (expand): a description on a workspace.
- **100 `PutUsersInSettings`** (expand): Settings, to each user group holding Users without it.

### Upgrade notes

- **An export can write a site's schema files (427),** once, where it has none and its schema
  is writable: they are in its schema store, or its folder, from then on.
- **A group that held Users without Settings now holds Settings too (429),** so its people can
  open redirects, logs, webhooks and the other tools there. Look at such groups after
  upgrading. A group file or an API call giving Users without Settings is refused.
- **`section/user-management` is `section/settings/users` (429).** Old addresses forward.
- **The workspace routes no longer take or answer `tellOthers`.** A client that sent it is
  not refused; one that read it finds it gone.
- **An extension whose back-office code calls `confirm`, `alert` or `prompt`** can no
  longer be installed or updated. One already installed keeps loading; run
  `crombolo extension check` on its package to find what to change.

## v0.79.1 — 2026-11-25

### Features

- **The Crombolo demo, rewritten for what Crombolo does now.** The home page is for editors:
  a workspace of their own, shown to colleagues, published with its approvals and dates. A
  new page for developers is about the command line: every site from one command, coding
  agents, workspaces, webhooks, checks, deploys and upgrades. Features and the blog follow
  (Workspaces, Publishing and approvals, History, From staging to live), in English and
  Spanish. A site made from the demo before keeps its own content.

### Fixes

- **A page that varies by language is saved in a workspace.** Saving one there answered
  500 (`UNIQUE constraint failed: workspace_document_culture…`): every save of a page Shared
  has, and the second save of one made in the workspace, on both databases, since workspaces
  arrived in 0.70.0. The demo's English and Spanish pages showed it.
- **An update says how many rows it changed (426).** The query builder's writes reported no
  count, so code that asked got nothing; the save above was one. They report it now. Renaming
  or removing a trusted signer and removing a CI trust rule answer truly whether one was there.
- **A page that arrives by a change takes its place in the order (425).** A page a change
  made or moved landed last among its siblings on the site taking it, so two sites drifted
  apart whenever pages arrived in another order, and a later reorder was refused as a
  conflict ("put in another order here since") that nobody on a locked site could settle. A
  change now carries the page's place and it is put there; and where content is locked a
  reorder is always applied, which puts right a site already out of step. A site that is not
  locked still answers the conflict.
- **A replace takes the file's schema whatever its version (424).** Replacing a site from a
  file whose schema was older than the site's, or the same version with other definitions,
  was refused ("the schema this bundle carries was not applied … compatibility mode"), so a
  site that had made a type since could not be levelled with the one it was copied from. A
  replace now applies the file's schema as it applies everything else, with no option to
  pass: the types the file lacks are retired and the site's schema version becomes the
  file's. The check before a replace reports it (`summary.schema`). A file with no schema
  is treated as before, and where it is refused the reason now says it carries no schema. An import that is not a replace is unchanged.
- **A staged change's schedule is set however it is merged (423).** A change carrying a
  publish or unpublish time, staged on another site and merged through the workspace's own
  merge (`POST workspaces/{key}/merge`, the back office, the command line), arrived without
  its schedule; only `PUT changes` with no `stage` set it. The merge itself sets it now, in
  the same transaction as the pages, and the change it makes holds it.
- **A merge no longer schedules a page that needs approval (423).** A time a merge brings
  for a page a workflow covers, from a staged change or from a workspace, used to be set on
  the page and publish it at that time unapproved. It now waits with the approval request
  the merge sends.

### Migrations

None.

### Upgrade notes

- **A replace can take a site's schema back (424).** `--replace` and `--replace-all`, and a
  host's `contentImport` with `replace`, now apply a file whose schema is older than the
  site's, retiring the types the file lacks. Look at the check first (`summary.schema`). The
  replaced schema stays only where the site's schema is kept, in its schema store or a
  folder that outlives the node; a node that starts again from newer schema files of its own
  applies those over it.
- **A host that takes changes** needs to change nothing: a change's bundle gains
  `pages[].siblings`, which an older site ignores, and a bundle from an older site is taken
  as before, its new pages last.
- **On a locked site a reorder from another site is always applied (425),** where it used
  to answer a conflict when the order differed.
- **Approvals:** a time a merge brings for a page a workflow covers is on the approval
  request, not the page, until it is approved (423).
- **Code that wraps the database handle** (`Db`) must pass `run` through, as it does `exec`
  (426).

## v0.79.0 — 2026-11-24

### Features

- **Content is what a workspace holds (419).** The menu under Content is the workspace switch,
  then Pages, Media, Library, Translation, Structure and Code: what a workspace holds, a change
  carries and a locked site refuses, in the workspace's colour while one is open. Library and
  Translation moved under Content (`section/content/library`, `section/content/translation`),
  languages moved from Structure to Translation, beside the dictionary, and Approvals is a tab
  of its own (`section/approvals`). Old addresses forward.
- **Workspaces are on unless turned off (420).** `CROMBOLO_WORKSPACES` is `true` unless set,
  so every site, the demo sites and templates included, has workspaces from the start; set
  `CROMBOLO_WORKSPACES=false` to turn them off. Editors still edit Shared directly unless
  `CROMBOLO_WORKSPACES_REQUIRED=true`, and so does the command line. `crombolo status` and the
  overview's System information say whether workspaces are on.
- **A large change is taken wherever workspaces are on (422).** A change carries the media
  it added, so a site with workspaces on, remote access or not, takes one up to
  `CROMBOLO_REMOTE_MAX_UPLOAD_GB` (50 GB unless set) at the Management API's `PUT changes`
  and `PUT changes/from-site`, streamed to a file. Every other route keeps
  `CROMBOLO_MAX_REQUEST_BODY_MB`, refused from its headers, and a caller without Apply
  changes is refused before any of the body is read. A site staged as a change
  (`changes/from-site`) was held to 32 MB even with remote access on; it is taken the same
  way, at the Management API and the remote.
- **Settings pages read as pages.** A Settings tool's breadcrumb, title, subheading and tabs
  sit on the page itself, no longer as white bands that read as part of the white header.

### Fixes

- **A change staged after another builds on it (421).** Staging a promotion one change at a
  time into one workspace (`PUT changes?stage=true&into=`) refused a change that depended on
  one staged a step earlier, and made a page again that an earlier staged change had made (a
  500 on Postgres). A change staged there now counts as held, a page is found in the
  workspace first, staging one twice skips it, and a page that cannot be staged is a
  conflict rather than an error.
- **The command line opens pages with the Pages grant (419),** as the back office has since
  story 385, where it asked for Content.

### Upgrade notes

- **Workspaces are on after upgrading** (420) on a site that did not set
  `CROMBOLO_WORKSPACES`: the switch appears at the head of Content, and nothing changes for an
  editor who does not open one. Set `CROMBOLO_WORKSPACES=false` to keep them off. A value
  other than `true` or `false` now stops the site starting.
- **A local `crombolo content` change goes into Shared** (420) unless
  `CROMBOLO_WORKSPACES_REQUIRED=true`, where it goes into the person's own workspace. On a site
  that had workspaces on before, such a change used to go into the person's own workspace
  whether or not one was required; set `CROMBOLO_WORKSPACES_REQUIRED=true` to keep that.
- **A site with workspaces listens with the larger body limit** (422), as one with remote
  access does: only the change routes and the remote's uploads take more than
  `CROMBOLO_MAX_REQUEST_BODY_MB`. With workspaces and remote access both off it listens
  with `CROMBOLO_MAX_REQUEST_BODY_MB`, as before.
- **Migration 098** (`AddWorkspacePlaces`) gives Content to each user group holding Library or
  Translation without it, and Translation to each holding Structure without it. A new site's
  Translators group holds Content beside Translation.
- **Changing a language needs Translation** (419), where it needed Structure; the migration
  gives Translation to every group that could change languages before. A group kept in a
  site's `schema/user-groups/*.toml` is written from its file at the next sync: add
  `translation` (and `content` beside `library` or `translation`) there.
- **A group with Content and no Pages reads no pages from the command line** (419), as in the
  back office.

### For contributors

- **CI runs each suite in four jobs, each across two processes,** SQLite always and Postgres
  for a release or `--postgres-tests`: SQLite takes about five minutes a job where it took
  half an hour in one, Postgres about ten. `bun run test:ci:shard --shard <n>/4` runs a job's
  share; `bun run ci:weights <run-id>` rewrites `tests/shard-weights.json` from the per-file
  times a run's Postgres jobs upload, so the shards stay even (`docs/testing.md`).

## v0.78.0 — 2026-11-24

### Features

- **An approved publish is passed on (413).** When a page under a workflow is approved
  and published, taken down or scheduled, the editor's change is closed and
  `Crombolo.ChangePublished` raised for it, with `Change.ApprovedBy` and
  `Change.Workflow`, so a host sends it to the serving site at once. From a person's own
  workspace, it is the merge that took the page into Shared.

- **A staged change read by the site's editors (416).** Staged with
  `PUT changes?stage=true&visibility=editors`, a change from another site is listed for
  the serving site's editors, who read it, run its check, render its pages and open its
  site before it is applied, each held to their own access, and change nothing. Every
  workspace shown to editors gains the same reads, the same list an administrator who
  asks is given. Each workspace answers `staged`.

- **A change that only schedules says so (417).** `Crombolo.ChangePublished` carries
  `Change.Kind: schedule` for a change that set a time with nothing published now, and
  `Change.Schedule` with the times (empty when cleared), so a host can say "scheduled for
  Tuesday" rather than "live". A publish that also sets a time stays a publish and
  carries the times too. A publish that clears a time now carries the clearing in its
  change, so the serving copy's time is cleared too; a plain publish, which names no
  time and finds none to clear, carries none, in Shared and from a workspace (414).

### Fixes

- **A check passes a page that has nothing to render (418).** A page of a type with no
  template, as a headless site's pages are, no longer fails a workspace's check or the
  Shared check: it is listed as not checked. A page of a type with templates and none
  chosen fails, saying so in words, and a page only members may see is rendered as a
  member would see it. No failure names an internal status any more.

- **A workspace's link is on the site's own address (415).** A link made to share a
  workspace's site was built on `localhost` on any site without an SEO public address, so
  it opened nothing. A link and `open`'s address are now on the address the request came
  to (forwarded host and scheme followed), or `CROMBOLO_APPLICATION_URL` with none.
  **`open` no longer uses the SEO public address,** which may be an app that serves no
  workspace's site.

### Upgrade notes

- **`notChecked` in a check's answer is now a list of `{ kind, item, why, says }`** (418),
  where it was a list of sentences: in `POST workspaces/{key}/check`, `POST
  changes/check`, the remote protocol's `changes/check`, and the command line's JSON
  output. A reader that showed the sentences shows `says`.
- **A workspace's `open` address no longer uses the SEO public address** (415): it is on
  the address the request came to, or `CROMBOLO_APPLICATION_URL`.
- **A workspace shown to editors is read only by those with the Content section** (416),
  where any signed-in person could read it before.

## v0.77.0 — 2026-11-24

### Security

- **A workspace's site is only ever opened on its own host (410).**
  `POST <backoffice>/crombolo/api/workspaces/{key}/open { path }` took any path starting
  with `/`, so `//other.test/x` (or a backslash or a tab after the slash) answered an
  address on another host carrying the one-time sign-in to the workspace's site. Such a
  path is now refused with a 400, and every address answered is checked to be on the
  workspace's own host. A path without a leading `/` is refused too, where it used to
  open the home page.

### Features

- **A schedule set in a workspace goes with its change (414).** A merge sets each page's
  schedule in Shared as the workspace has it, and its change carries it; set or cleared
  in a person's own workspace, it merges the page at once and is announced, though
  nothing is published yet. A schedule Shared changed meanwhile is a conflict
  (`schedule-changed`). When a schedule fires it raises `Crombolo.ChangePublished`
  naming the change that set it, on each site that fires it.

- **An unpublish, a move, a reorder and a delete are passed on (411).** Each closes the
  person's change and raises `Crombolo.ChangePublished` with `Change.Kind`
  (`unpublish`, `move`, `reorder`, `delete`), as a publish does; a delete names the page
  as `Change.Page`. The change carries them, and applying it does the same on the other
  site. In a person's own workspace each merges the page at once. A subscriber that
  ignores `Kind` sees publishes as before.
- **Unpublishing a page in a workspace that had not saved it there works (411).** It
  answered "The document could not be found."

- **A locked site's refusal says where content is edited (412).** With
  `CROMBOLO_CONTENT=locked` and `CROMBOLO_CONTENT_EDITED_AT` set, every refused write (a
  page, media, the Library, a type, a code file, an environment's value, a new workspace)
  says "This site's content is edited at <address>. Changes reach it from there." and
  carries the address as `editedAt`. The back office shows a notice beside the refused
  save, with a link to the same item there. With no address set, nothing changes.
- **Editing paused over HTTP, for a set time (409).** `POST <backoffice>/crombolo/api/maintenance`
  `{ action: 'pause' | 'resume', reason?, forSeconds? | until? }` pauses and resumes
  editing on a running site, and `GET` says whether it is paused. A pause with a time
  ends by itself, by each node's clock; `crombolo maintenance pause` takes `--for` and
  `--until`. It needs Apply changes (`Crombolo.Remote.ApplyChanges`), as applying a change
  does, and is audited (`docs/operations.md`).
- **Editors see a banner while editing is paused (409),** across the top of the back
  office, with the reason and when they can save again, which goes by itself when the
  pause ends.

### Upgrade notes

- **Migration 097** (`AddWorkspaceSchedules`) adds the `workspace_schedule` table and
  `content_schedule.change_key`.
- **A schedule set in a workspace before this release** is not carried by its merge, as
  before: set it again in the workspace to have it go with the change.
- **`Crombolo.ChangePublished` also comes from a schedule firing** (414), and from an
  unpublish, a move, a reorder and a delete (411), each with `Change.Kind`; a subscriber
  that passes every change on may hear of one it applied already.

## v0.76.0 — 2026-11-23

### Features

- **What a site shares, checked as a whole since a change (406).** `POST
  <backoffice>/crombolo/api/changes/check { since?, all? }` renders every page the
  changes after `since` affect, or every published page, and reports each that fails
  and each view that does not compile, in a workspace check's shape with `since` and
  `upTo`. The remote protocol answers it at `changes/check`, and `crombolo changes check
  --since <change>` asks it (`docs/changes.md`).
- **A workspace's conflicts in its listing (407).** Each workspace in `GET workspaces`,
  and one read alone, answers `conflicted` and `conflicts`, the items it was last found
  in conflict with Shared over; `crombolo workspaces` shows the count
  (`docs/workspaces.md`).
- **A workspace's errors answered for the whole site (408).** `errors?since` is read from
  rows every node writes, each with its `node`, so any node gives the same list and a
  restart keeps it. A page that fails through `render` is noted too. The newest 200 are
  kept, and none after a merge or discard (`docs/workspaces.md`).

### Upgrade notes

- **Migration 096** (`AddWorkspaceErrors`) adds the `workspace_error` table.
- **A workspace's `errors` items carry `node`,** and are no longer lost at a restart; a
  reader that kept its own copy to survive one need not.

## v0.75.0 — 2026-11-23

### Features

- **A managed user's sign-in, linked by the directory (404).** Where users are managed
  from outside (`users.managedBy`), the directory links each user it makes to their
  external sign-in: `PUT <backoffice>/crombolo/api/users/{key}/logins { provider,
  subject }`, `GET` and `DELETE …/logins/{provider}`. The person then signs in through
  the provider with the groups the directory set (`docs/configuration.md`).
- **User groups defined outside the site (405).** With `groups.managedBy`
  (`CROMBOLO_GROUPS_MANAGED_BY`) and `groups.managedAt`, only the named API clients
  create, change or delete a user group; User Groups is read-only in the back office,
  linking to where each is defined. A start node naming an item not here yet waits by
  key, giving no start until the item arrives, and a bundle or change carrying a group's
  definition is refused (`docs/configuration.md`).

### Fixes

- **A bundle carrying users is refused where users are managed (404).** A site import
  or bundle apply wrote its users past `users.managedBy`; it is refused at its check now
  (`users-managed`), and goes ahead with `--exclude-people`.

### Upgrade notes

- **Migration 095** (`AddGroupStartKeys`) adds `start_content_key`, `start_media_key` and
  `start_element_key` to `user_group`, where a start node waits for its item.

## v0.74.1 — 2026-11-23

### Fixes

- **A staged dictionary keeps what the bundle leaves out (402).** In 0.74.0, staging a
  site bundle (`changes/from-site`, `crombolo changes stage`) deleted every dictionary
  item Shared had and the bundle lacked, even without `prune`. Now such an item is kept
  unless `prune`; an item is matched to the site's by name when its key is unknown; and a
  translation for a language the site lacks is dropped and listed in `leftOut`. A
  checkout carries its `dictionary.toml`.
- **A staged change that needs what the site lacks is refused (403).** Staging or applying
  a change whose new page uses a content type the site does not have, or a block element
  type it does not have, answered 500. It is refused with 409 now, naming each, before
  anything is staged. A type the site has under the same alias but another key is used.

### Upgrade notes

- **A dictionary item removed in a workspace is accepted at the merge** (402), by name
  (`dictionary-item-removed:<name>`) or kind (`dictionary-item-removed`), as a deleted
  page is. A merge that removes one is refused until it is.

## v0.74.0 — 2026-11-23

### Features

- **A workspace says whether it is someone's own (398).** Each workspace the workspace
  routes answer, the list (`?all=true` too), one workspace and `mine`, and the remote
  protocol's, carries `personal`: `true` for a person's own unnamed workspace, `false`
  for a named one.
- **A workspace's life raised as events (400).** `Crombolo.WorkspaceOpened`,
  `WorkspaceMerged`, `WorkspaceDiscarded` and `WorkspaceConflicted` follow every
  workspace, each carrying it (`Personal` included) and who did it. A conflict is found
  as Shared is written, and raised once per item until it is settled
  (`docs/webhooks.md`, `docs/workspaces.md`).
- **A site bundle staged as a change (399).** A pipeline stages a site bundle, or a
  checkout with no database, into a workspace on a site:
  `PUT <backoffice>/crombolo/api/changes/from-site` or `crombolo changes stage`. The site
  measures the change from the source's last merge, so an editor's later edit to what the
  bundle left alone is kept, and deletes nothing unless asked. Its files, dictionary,
  pages, media and Library items travel; one that changes a component needs Install code
  (`docs/changes.md`).
- **An administrator reads any workspace, when they ask to (401).** With
  `includePrivate=true` (`--include-private`), an administrator reads a workspace they
  are not in, a person's own included, on every read route, and opens its site. Writes
  stay with its owner and members (`docs/workspaces.md`).

### Upgrade notes

- **Migration 093** (`AddWorkspaceConflictsRaised`) adds the `workspace_conflict_raised`
  table.
- **Migration 094** (`AddChangeSources`) adds the `change_source` and
  `change_source_staged` tables.
- **The workspace events are opt-in:** a webhook hears them only once its events include
  them. A host that filters on `Personal` leaves out editors' own workspaces.

### Releasing

- **A tag no longer runs CI again.** The Release pipeline runs the load test and
  benchmarks, then publishes; a release is tagged on a commit whose CI on `main` passed,
  with the full Postgres suite run locally beside it (`AGENTS.md`, "Releasing").

## v0.73.2 — 2026-11-23

0.73.1 was not released: its fixes are here.

### Features

- **A publish in a person's own workspace is passed on (397).** On a site that requires a
  workspace, an editor's publish merges that page into Shared and now raises
  `Crombolo.ChangePublished` for the merge's change, as a publish in Shared does. Its
  `Change` says `From: "own-workspace"`; a publish straight in Shared has no `From`. A
  named workspace's merge still raises none (`docs/webhooks.md`).

### Fixes

- **A page saves straight after it is created (172).** The back office now keeps
  the revision a new page was created at, so its first Save is no longer refused
  as missing the revision it was based on.
- **A page opened straight from its address saves in a workspace (172, 384).** On a slow
  load, the editor could read the page before the back office knew the tab's workspace,
  so it read Shared's copy and its Save was refused as missing the revision. The back
  office now opens its sections once it is set up, and waits for the workspace before
  any request.

### Upgrade notes

- **No migrations.**
- **A host subscribed to `Crombolo.ChangePublished`** on a site that requires a workspace
  now hears each editor's publish. One that should take only some of them can tell them
  apart by `Change.From`.
- **A back office extension's `onInit` now holds the sections** until it finishes, as
  Umbraco's app entry points already did. One that waits on something slow opens the
  back office that much later.

## v0.73.0 — 2026-11-22

### Features

- **What is live, for an editor where a site is made (395).** A host reports each change
  it applies to the served copy (`PUT <backoffice>/crombolo/api/changes/served`, Apply
  changes). From the first report, types, data types, templates, components,
  stylesheets and scripts are built in a named workspace and refused outside one; schema
  not yet on the served copy stays in Settings but is not offered for a new page, its
  templates or its blocks outside a named workspace. `Crombolo.ChangePublished` now names
  the change in its payload (`Change`), says whether a person or a tool acting for one
  made it, and lists what it `Needs`; setting or clearing a schedule raises it and the
  change carries the schedule. A host leaves a person a notice in the back office with
  `POST <backoffice>/crombolo/api/notices` (`docs/changes.md`, "What the served copy
  holds").
- **A workspace process that keeps failing is reported (396).** Each node records its
  workspaces' processes and their crashes, time-outs and failed starts;
  `GET <backoffice>/crombolo/api/workspaces/processes` (Settings) lists those running and
  those that failed three or more times in the hour, across every node, with who owns
  them; `/health` counts the failing ones and stays healthy; each failure logs
  `workspace.process.failed` (`docs/workspaces.md`).

### Upgrade notes

- **Migration 091** (`AddServedChanges`) adds the `served_change` and `backoffice_notice`
  tables. Nothing changes until a host reports a change.
- **Migration 092** (`AddWorkspaceProcesses`) adds the `workspace_process` and
  `workspace_process_failure` tables.
- **`/health` gains `workspaces: { failing }`.** It never fails a node; a monitor can
  alert on it.

## v0.72.0 — 2026-11-22

### Features

- **Moving a change through the Management API (394).** A recorded change or an open
  workspace is exported, and a change checked, staged or applied, at
  `<backoffice>/crombolo/api/changes`, with the remote switched off. The routes take a
  sign-in token in `Authorization`, never the back office's cookie, and ask the
  remote's rights and limits. With `CROMBOLO_APPLY_CHANGES_BY=exchange`, only a sign-in
  exchanged through a provider's new `remoteExchange.applyAudience` may stage or apply
  a change, here and on the remote (`docs/changes.md`, "Moving a change without the
  remote").

### Fixes

- **A change sent to the remote** (`PUT changes`) is taken up to
  `CROMBOLO_REMOTE_MAX_UPLOAD_GB`, as a push is, rather than the usual request limit.

### Upgrade notes

- No migrations. With workspaces on, the server listens with the remote's upload limit
  even when the remote is off; every other request is still held to
  `CROMBOLO_MAX_REQUEST_BODY_MB`.

## v0.71.0 — 2026-11-21

### Features

- **Users managed from outside the site (389).** With `users.managedBy` (or
  `CROMBOLO_USERS_MANAGED_BY`) naming the API clients a directory signs in as, only they
  add, change, disable, remove or regroup back-office people, in the back office, the
  Management API, the remote protocol and the command line; everyone else, administrators
  included, is told the site's people are managed outside it. Each person keeps their own
  language, avatar, password and two-factor; API users and what a group may do stay the
  administrator's; an identity provider signs in only people who exist and changes no
  groups. The Users section hides what it cannot do and, with `users.managedAt`, links
  each person to the directory (`docs/configuration.md`, "Users managed from outside the
  site").

- **A bundle's user groups arrive as they were (393).** A group the site does not have
  is created with the languages it may edit and its verbs on single pages, Library items
  and fields (`granular`), which an environment's export now carries. A language or item
  the site lacks is left out with a finding; a verb the CMS does not know holds the
  import up. `@crombolo/crombolo/transfer` exports the CMS's lists of sections, verbs and
  permission levels for a bundle written elsewhere (`docs/content-transfer.md`, "People").

### Upgrade notes

- No migrations.
- A bundle whose new user groups name a permission verb this release does not know is
  now refused until the verb is fixed or removed; before, it was saved as given. A group
  limited to some languages now arrives limited to them, not with every language.

## v0.70.0 — 2026-11-21

### Features

- **A hosted site's schema changes land in its code (374).** `crombolo types check
  --against <profile>` lists where a hosted site's definitions and the checkout's
  `schema/` differ; `types export --from <profile>` brings the site's into the files,
  saying what it adds, changes and removes first; and the type commands' `--to
  <profile>` change the files and then the site. A site changed since the files were
  is refused before anything is written, unless `--force`, and `--all` makes the site
  match the files. The site's version comes back into `schema.toml`, so a later deploy
  is never skipped as older. The remote protocol gains `schema-files` and
  `schema-edit` (`docs/schema-as-code.md`, `docs/remote-protocol.md`).

- **A workspace: pages changed apart from Shared (375).** With `CROMBOLO_WORKSPACES=true`,
  a person opens a workspace at `<backoffice>/crombolo/api/workspaces`, shares it with
  the people they choose, and changes, makes, publishes and unpublishes pages in it
  through the Management API with the `Crombolo-Workspace` header, while Shared, its
  published pages, its search and everyone else's workspaces stay as they were. Moves,
  reorders and deletes of Shared pages wait for the merge (380); media, the Library and
  the recycle bin are refused in a workspace. A workspace's change is audited, naming
  it, and announced nowhere else. Discarding one leaves no row behind
  (`docs/workspaces.md`).

- **Every place under Content has its own permission and address (385).** Pages, Media,
  Approvals, Structure, Code and Forms are each a grant a group holds, shown under Content
  in the group editor, and each needs Content too: the Management API, the command line,
  group files and bundles refuse a place without it. Settings no longer opens Structure
  or Code. Each place lives under Content's address (`section/content/media`,
  `/approvals`, `/structure`, `/code`, `/forms`), old addresses redirect, and the header
  has no Media tab (`docs/backoffice-hosting.md`).

- **Merging a workspace into Shared (380).** `GET <backoffice>/crombolo/api/workspaces/{key}/merge`
  says what a merge would do, and `POST` does it, all or nothing: each field comes from
  the side that changed it, a field both changed is refused and answered in the
  workspace (`POST /{key}/conflicts`), what the workspace published is published, its
  moves and deletes are done where Shared has not moved on, and the workspace closes.
  Publishing what Shared left unpublished, or a page Shared took down or deleted, is
  accepted by name first. Merging needs the new `Crombolo.Workspace.Merge` permission and
  each change's own; a page a workflow covers arrives as a draft sent for approval.
  Several workspaces merge as one with `POST /merge`, and a host merges through the
  remote protocol's `workspace-merge`. With `CROMBOLO_WORKSPACES_REQUIRED=true`, a page
  changes only in a workspace: the back office works in each person's own, and publishing
  a page there merges that page alone (`docs/workspaces.md`).

- **A workspace holds schema changes (376).** Opening a workspace takes a copy of the
  site's definition files, kept by hash; with the `Crombolo-Workspace` header a content,
  media or member type or a data type is saved in the workspace's own copy, and its
  pages use it, while Shared's types, values and files stay as they were. A merge brings
  the workspace's files into Shared three ways before its pages, refusing where Shared
  changed the same lines; `POST /{key}/update` brings Shared's later changes in, and
  `POST /{key}/files/resolve` answers a file's conflict. Shared refuses to delete a
  type an open workspace changed, unless an administrator forces it
  (`docs/workspaces.md`).

- **A workspace holds components, stylesheets and scripts (377).** Its copy of the site's
  files is taken as it opens; with the header a component, stylesheet or script is read
  and saved there, a component that does not compile refused, and a page rendered with
  its views (`GET /{key}/render?path=/`) shows its changes while Shared's pages do not.
  A merge writes them where they live, refusing one whose components would break
  against Shared's; a file the site reads only as it starts (`PUT /{key}/site-files`, an
  administrator) takes effect at the merge. A workspace that changed
  its views renders in a process of its own (378).

- **A change that loses data says so, and takes two steps (382).** Each kind of change to
  the definitions and files has one of four classes (`none`, `additive`,
  `data-requiring`, `breaking`) from one table. A merge lists each item with its class,
  and how many pages a lossy one touches, and is refused until whatever loses data,
  removes or renames is accepted by id or by kind; a page deleted in a workspace is
  accepted the same way. `CROMBOLO_PURGE_AFTER_DAYS` holds a purge back until a
  retirement is that many days old (`docs/schema-as-code.md`).

- **Every change is recorded, and every item has its history (381).** A merged workspace,
  and a type, data type or file edited straight in Shared, are changes with their
  author, each file's text before and after and their pages; a person's direct edits
  gather in one until ten minutes pass. `<backoffice>/crombolo/api/changes` lists them,
  shows a file's versions against the file now, and reverts one as a change of its own,
  refused where something later touched the same thing, optionally reopening its work
  as a workspace (`docs/changes.md`).

- **A workspace is looked at before it is merged (379).** With
  `CROMBOLO_WORKSPACES_HOST` (such as `{workspace}.preview.example.com`), or a cookie on the
  site's own host, a workspace's site shows its pages as it has them published, with its
  views and stylesheets, to a member who opened it (`POST /{key}/open`, a link used once)
  or to whoever holds a link a member made (`POST /{key}/links`, at most
  `CROMBOLO_WORKSPACE_LINK_MAX_DAYS`), never kept or indexed; the Delivery API on its host
  answers from it, and the preview link takes a workspace (`docs/workspaces.md`).

- **A workspace holds media and its files (390).** Media and Library items are made,
  changed, moved and deleted in a workspace as pages are; an upload or a replaced file is
  placed as any is and named only by the workspace's version, so Shared serves it as
  missing while the workspace's site serves it, and the merge makes it Shared's without
  moving a byte. A file replaced on both sides is a conflict; a discarded workspace's
  files go, unless something else names them (`docs/workspaces.md`).

- **A workspace's templates run apart from the site (378).** A workspace that changed a
  view renders in a process of its own, so a template that never finishes, crashes or
  grows takes only that process with it; the page names the workspace, and the site's
  pages are served throughout. `CROMBOLO_WORKSPACE_PROCESSES` (10),
  `CROMBOLO_WORKSPACE_PROCESS_IDLE_MINUTES` (30), `CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB`
  (1024) and `CROMBOLO_WORKSPACE_RENDER_SECONDS` (30) set its limits.

- **A change moves from one site to another (383).** The remote protocol's `changes`
  routes list a site's changes, say which it holds, and give one as a change bundle (a
  private package typed `change`), or an open workspace, or the page edits since a
  point; another copy of the site stages it, in a read-only workspace served at its own
  address, or applies it by that workspace's merge. Only what the change altered is
  written: a field the target changed since, a page made at the same address, or a
  delete of something edited or still used there, is a conflict that leaves the change
  in a workspace and changes nothing else. A change is applied once; one whose earlier
  change is missing is refused naming it; a lossy item needs accepting on the target.
  Applying needs the new **Apply changes** permission (`Crombolo.Remote.ApplyChanges`),
  and Install code for a change carrying templates. A whole site applied over one with
  pages is recorded as replacing everything. Administrators list every pending workspace
  and clear those idle too long (`docs/changes.md`).

- **Workspaces in the back office (384).** A switch at the head of Content says which
  workspace the tab is in, in its colour, and opens, shares, merges and drops changes from
  there; the trees mark what a workspace changed, a page's Info sets it against Shared, an edit
  begun in Shared can be saved in a new workspace, and an owner chooses who sees a workspace and
  whether others are told of an item it changed.
- **Workspaces and changes from the command line (386).** `crombolo workspace open|list|status|
  discard|share|unshare|diff|sync|conflicts|resolve|check|errors|pages|render|address|merge|push|pull`,
  `crombolo workspaces`, `crombolo changes` and `crombolo revert`, on this folder's site or with
  `--profile <site> --env <env>` on a hosted one, each saying where it acts and stopping with an exit
  code of its own (22 conflicts, 20 checks failed, 23 lossy not accepted). A local page change with
  workspaces on goes into your own workspace.
- **A property with a value per environment (387).** `CROMBOLO_ENVIRONMENT` names which
  copy a site is, `[environments] names` in `schema.toml` the ones that exist, and a
  property with `varies-by-environment = true` has a value per environment beside its
  shared one: each copy serves its own where it has one. They are edited from "Values per
  environment" in the field's actions, travel in changes and bundles, and are set from the
  command line (`--set title@production=…`) and content files (`"title@production"`).
  `CROMBOLO_ENVIRONMENT_VALUES_READONLY` takes them only by a change (`docs/environments.md`).
- **A site that takes its content by change (388).** `CROMBOLO_CONTENT=locked`
  (`contentEditing` in `crombolo.config.ts`) refuses every write of pages, media, the
  Library, types, data types and code in the back office and the API, saying so; a change
  applied to the site still writes, and members, form entries and visitors' uploads are
  written as before. Each item opens read-only with a link to where it is edited
  (`CROMBOLO_CONTENT_EDITED_AT`). On the site where content is made, a publish closes the
  person's change and raises the `Crombolo.ChangePublished` webhook naming it.
- **The code setting says what it locks (391).** `CROMBOLO_CONTENT_MODE` is now
  `CROMBOLO_CODE=editable|locked` (`code` in `crombolo.config.ts`), and Home says
  "Code: Editable" or "Code: Locked".
- **Languages, the dictionary, blueprints, forms and workflows in workspaces and changes
  (392).** Each is changed in a workspace without Shared changing, and merged into it:
  languages, forms and workflows as the workspace's copy of their files, the dictionary
  as a file of its own merged item by item, and blueprints as pages are. An item
  translated on both sides is a conflict, settled by choosing one. Removing a language
  that holds values, a form field that entries hold or a workflow with requests waiting
  is accepted by name first. A direct edit of each is recorded as a change, a change
  carries each to another site, the workspace's site shows its own languages and
  dictionary, and with `CROMBOLO_CONTENT=locked` each is read-only
  (`docs/workspaces.md`).

### Migrations

- **082 `AddWorkspaces`** (expand): the `workspace`, `workspace_member`,
  `workspace_document`, `workspace_document_culture` and `workspace_pending` tables, and
  a nullable `workspace_id` on `node`, `content_version`, `property_value` and
  `content_schedule`, each indexed.
- **083 `AddContentPlaces`** (expand): every stored group keeps what it could open. One
  holding Content gains Pages (`pages`); one holding Settings gains Structure and Code
  (`structure`, `components`); one holding Media, Approvals or Forms without Content gains
  Content, with Pages off.
- **084 `AddWorkspaceMerge`** (expand): `state`, `merged_at`, `merged_by` and `personal`
  on `workspace`; the published state a page began from on `workspace_document` and
  `workspace_document_culture`; and on `workspace_pending`, where the page stood when
  it was recorded and its name, for a page Shared deleted.
- **085 `AddWorkspaceSchema`** (expand): `file_blob` (texts by hash) and `workspace_file`
  (each workspace's list of path, base and hash); `workspace_id` and `origin_key` on
  `content_type` and `data_type`, `origin_key` on `property_type` and
  `property_type_group`, `schema_built` on `workspace`; Shared's content-type alias
  index is now over Shared's rows only.
- **086 `AddChanges`** (expand): `change_kind`, `name`, `change_key`, `made_by`,
  `workspace_key` and `closed_at` on `content_transfer_run` (every earlier run is a
  `bundle`), and `change_item`, each file a change touched with its text before and after
  by hash.
- **087 `AddWorkspaceLinks`** (expand): `workspace_link`, each link to a workspace's site by
  the SHA-256 of its secret, with its maker, expiry and withdrawal.
- **088 `AddChangeTransfer`** (expand): `applied_change`, each change from another site
  applied here by the key it carried, and `workspace.staged_changes`, the changes a staged
  workspace holds.
- **089 `AddEnvironmentValues`** (expand): `property_value.environment`, the environment a
  value is for, null for the shared value.
- **090 `AddWorkspacePrivacy`** (expand): `workspace.visibility` and `workspace.tell_others`, an
  owner's choice of who sees a workspace and whether others are told of an item it changed.

### Upgrade notes

- **A profile names a site now (386):** one that names an environment is refused. Add it again
  without one (`crombolo profile add <name> <url> --force`) and pass `--env` to the commands.
- **The remote environment defaults to `CROMBOLO_ENVIRONMENT` (387):** `local` in development,
  `production` otherwise; set `CROMBOLO_REMOTE_ENVIRONMENT` to keep another name.

- **`CROMBOLO_CONTENT_MODE` stops the server (391):** set `CROMBOLO_CODE=locked` where it
  said `production`, `CROMBOLO_CODE=editable` (or nothing) where it said `development`;
  `contentMode` in `crombolo.config.ts` becomes `code: 'locked'` or `'editable'`.

- Migrations 082 and 084–090 run on upgrade; they only add. Workspaces stay off until
  `CROMBOLO_WORKSPACES=true`, and are required only with `CROMBOLO_WORKSPACES_REQUIRED=true`,
  which refuses to start without them.
- Only administrators merge a workspace until a group is given `Crombolo.Workspace.Merge`.
- Only administrators apply a change from another site until a group is given Apply
  changes (383).
- A workspace merge that deletes pages, or removes or renames anything, now needs it
  accepted: `accept: ["page-deleted"]`, or the item's id, on `POST /{key}/merge`.
- **Group files need the new grants (385).** Migration 083 changes groups kept in the
  database; a group kept in `schema/user-groups/*.toml` is set from its file at the next
  sync, so it has only what the file names. Before deploying, add to each file's
  `sections`:
  - `"pages"` where it has `"content"` and its people edit pages;
  - `"structure", "components"` where it has `"settings"` and its people change types or
    templates;
  - `"content"` where it has `"media"`, `"workflow"` or `"forms"` without it, or the file
    is refused.
- Bookmarks of `section/media`, `section/forms`, `section/workflow` and Settings' Structure,
  Code, Forms and Workflows open the same screens at their new addresses.
- A site offers `schema-edit` at `CROMBOLO_REMOTE_ACCESS=content` or
  above, to people with the push permission and ApplyStructure, and only where its
  schema is writable.

## v0.69.1 — 2026-11-16

### Features

- **The host token names the person at the host's own provider (372).** With
  `host.provider` naming a locked back-office identity provider, each host token
  carries `host_sub` and `host_iss`, the subject and issuer the person's link to it
  recorded, so a host tool can act for the person it already knows. A host trusts
  the claim only from an installation that person may use (`docs/bundles.md`).

### Upgrade notes

- No migrations. Nothing changes without `host.provider`.

## v0.69.0 — 2026-11-16

### Features

- **A site arrives with a guide for coding agents (370).** `crombolo init` and a pull
  into an empty folder write `AGENTS.md`, with crombolo's guide in a block of its own
  and every other line left as the developer wrote it; `--no-agents` writes none. A
  remote's discovery can name a guide of its own (`agents.guide`, which the CMS sets
  from `remote.agentsGuide` / `CROMBOLO_REMOTE_AGENTS_GUIDE`), which a pull adds as
  its own block. `crombolo agents refresh` brings both up to date, and `agents link`
  and `unlink` choose the profiles whose guides it fetches.

- **A preview link for a rendered page (368).** `POST <backoffice>/crombolo/api/preview-link`
  answers a link that opens one page's draft in any browser, without a back-office
  sign-in in it: used once within five minutes, swapped for an httpOnly cookie that
  shows that page's draft for 30 minutes, as its person, and published content
  everywhere else. Each link is audited.

### Changes

- **A tool acting for a person never skips a workflow (367).** A sign-in through a
  provider is gated as the command line is, even when its person may skip or is an
  administrator: a covered page is sent for approval, not published, `on-edit` holds,
  a rollback can't skip approval, and a whole-site push is refused while any workflow
  exists. The person's own sign-in is unchanged.

### Upgrade notes

- Migration 081 `RenameSingleUseToken` renames `remote_exchange_id` to
  `single_use_token`, which the remote's exchange and preview links share.

## v0.68.0 — 2026-11-16

### Features

- **The history names the tool acting for a person (366).** An exchanged token's
  sign-in, and everything it does, is recorded as the person, through the
  provider, by the host's tool: the token's `act`, or else the app it was issued
  to, named by the provider's `remoteExchange.actors`. The signed-in device names
  it too, and audit records from `audit list`, `audit stream` and the remote gain
  `actor`.

- **A person's exchange works with the remote off (365).** With
  `CROMBOLO_REMOTE_ACCESS=off`, the remote's token endpoint still exchanges a
  token from a provider that opts in for a sign-in as the person, which works
  on the back office's API. Nothing else of the remote answers, and a CI token
  is told the site is not a remote, as before.

### Changes

- **The remote protocol moved to `/crombolo/remote/v1` (365),** with the rest of
  the CMS's own routes. Nothing answers at `/umbraco/remote/v1` any more. The
  command line and the conformance suite find it through discovery, so they
  follow on their own. `REMOTE_API_PATH` and `REMOTE_DISCOVERY_PATH` are
  exported from `@crombolo/crombolo`.

- **Entra's v1 tokens are refused with a reason (366).** The audit log says to set
  `requestedAccessTokenVersion` to `2` in the manifest of the API app the token
  was issued for, rather than recording a refused CI token.

### Upgrade notes

- Anything that calls the remote at a written-down `/umbraco/remote/v1`
  address, rather than through `/.well-known/crombolo-remote`, changes to
  `/crombolo/remote/v1`. A proxy that blocks `/crombolo/*` to hide the back
  office now blocks the remote too; move `backOfficePath` to lock the editor
  down alone.
- An Entra API app used for the exchange sets `requestedAccessTokenVersion` to
  `2` in its manifest; until it does, every exchange is refused.
- Migration 080 `AddExchangeActor` adds `actor_id` and `actor_name` to
  `device_authorization` and `audit_entry`. It only adds columns.

## v0.67.0 — 2026-11-16

### Features

- **A host's tools reach the remote as a person its provider signed in (364).** A
  back-office identity provider that opts in, with `remoteExchange` in the config or
  `CROMBOLO_REMOTE_EXCHANGE_PROVIDERS` on the server, lets a token it issued for the remote
  be exchanged at the remote's `/token` for a 15-minute sign-in as the person it names. The
  person is found as their last back-office sign-in through the provider recorded them, by
  `oid` for Entra, and their groups follow the token. The sign-in is one of their signed-in
  devices, and signing it out ends it. It never approves anything, and makes nothing that
  outlasts it: no command-line token, API key, password or two-factor change. An exchange
  never creates an account. Discovery lists the providers under `auth.people`, and
  `@crombolo/remote-conformance` checks the exchange. `docs/operations.md`, "Letting a
  host's tools reach the remote as a person", covers setting it up with Entra.

### Changes

- **Approvals says how many changes are waiting.** The Approvals screen of a site with no
  workflows counts the changes waiting for approval instead of explaining where workflows
  are set up, and the Approvals link under Content is hidden while there are no workflows
  and nothing is waiting, as the Approvals section already was.
- **Shorter wording in the back office.** Redirects with no rules says "No redirect rules
  have been configured. Add a new rule here."; Structure's opening screen says only how to
  choose what to edit.
- **The Harbourstone demos' compare view** centres the category tabs, the bottle cards and
  the "nothing chosen yet" line, moves each bottle's Remove button below its column, and
  drops the "Choose up to 4" heading from view. The footer reads "This is a Crombolo demo
  site. Nothing here is for sale."

### Fixes

- **A member saved with a group that doesn't exist is refused.** The back office's member
  API dropped a group key it couldn't find and saved the member without it, so a save could
  quietly leave someone out of a group. On Postgres, a group given by something other than
  its key failed the save outright. Both now answer 400, naming the group, and change
  nothing. A sign-in provider's group sync still skips a group that is gone.

### Upgrade notes

- **Back-office sign-ins through a provider now record who the person is at it (364).**
  Nothing to do unless a provider is to exchange tokens: then someone linked before this
  release signs in to the back office through it once before their first exchange.
- **Migrations:** 079 `AddRemoteExchange` (release 0.67.0) adds `identity_value` and
  `identity_issuer` to `external_login` and the `remote_exchange_id` table. Nothing to do.

## v0.66.0 — 2026-11-15

### Features

- **Harbourstone as a single-page app (347).** `crombolo init --template
  demo/harbourstone-spa` makes Harbourstone with an app in `web/` that Next.js builds as
  static files and that runs entirely in the browser: every page is read through the route
  lookup with `@crombolo/delivery-client`, typed by `crombolo generate --delivery`, with no
  key, so a publish shows at once with no rebuild. The contact form is drawn by the app and
  posted to the site; members sign in and out from the app with the authorization code flow
  and PKCE, and see the members' cellar only while signed in; the Preview button opens a
  draft in the app with its preview token. The site draws only the page members sign in
  on. `bun run dev` runs the CMS and the app; `bun run site demo/harbourstone-spa` builds
  the app and serves it beside the CMS, and `bun run smoke:spa` drives it in Chromium, as CI
  does. `docs/delivery-api.md`, "A single-page app", compares it with the server-rendered
  `demo/harbourstone-next`.
- **Media already in the library, from the command line (355).** `crombolo media list
  [--under <folder>] [--type <alias>]` and `media find --name <text>` give a page of items at
  a time with `--skip` and `--take`; `media show <item> [--references]` its type, folder,
  file, size, alternative text, focal point and who can see it, and with `--references` the
  pages and media that use it; `media update <item> [--name] [--alt] [--focal <x,y>] [--file
  <path>]` changes them, a new file going into the same item so what uses it keeps working;
  `media folder new <path>` makes the folders missing along a path. `crombolo media access
  show <item>` says who can see and change a folder or item, in the Permissions dialog's
  words, and `media access set <item>` sets it with the dialog's own rules: `--anyone`,
  `--back-office-only`, `--group <name>` with `--read`, `--change` or `--none`, `--inherit`
  and `--no-inherit`, keeping chosen members, member uploads and the settings for new files.
  `content show <page> --references` lists what uses a page. Each takes `--profile` and
  `-o json`, needs the Media section (`content show` the Content section), and changes go
  through the media operations as the person signed in, audited as theirs.
  `docs/operations.md`, "Media already in the library", and `docs/rendering.md`, "Protected
  media".
- **The remote protocol's `media-library`, `media-access` and `content-show` (355)** carry
  those commands to a hosted site under `media-items/…` and `content-items/{page}`, an item
  or page named by its key or its path, as the signed-in person and never as CI;
  `environments` says `may.mediaLibrary` and `may.contentShow`, and the conformance suite
  checks them.
- **`@crombolo/backoffice-host/media-access-rules` (355):** the Permissions dialog's rules,
  which the dialog, the command line and the server now share.
- **What an extension did, from the command line (362).** `crombolo extension activity
  <extension> [--kind changes|reads|requests|data|calls|screens|refused] [--user <who>]
  [--since <time>] [--until <time>]` prints the counts for the days the site keeps, then
  what the extension did, newest first, a page at a time with `--limit` and `--before`,
  each row worded as Installed → "See what it did" words it. The extension is named by its
  id or package name, and a removed one by its id; `--user` takes an e-mail, a login, a key
  or `itself`. `-o json` gives `{ summary, items, next }`, and `--csv` writes the screen's
  export to stdout or to `--file <path>`. It needs the Settings section and takes
  `--profile`. The screen's Person filter now also takes an e-mail or a login.
  `docs/extensions.md`, "Watching one".
- **The remote protocol's `extension-activity` (362)** carries that command to a hosted
  site: a page, the summary and the CSV file, as the signed-in person and never as CI;
  `environments` says `may.extensionActivity`, and the conformance suite checks it.
- **Library elements and menus from the command line (361).** The `content` commands take a
  Library item as `library:/<folder>/<name>`, or by its key: `content new library:/Menus/Footer
  --type menu` makes an element in a folder that is already there, and `update`, `show`,
  `find --under library:/`, `move` (an element or a folder, `--to library:/` for the top),
  `copy`, `delete`, `publish` and `unpublish` work on one as on a page. A path with no scheme
  is always a page. `sort` on a Library path is refused, since the Library keeps no order of
  its own. `crombolo content menu show <alias>` prints a menu's items as a tree, and `content
  menu add <alias> <page|media|url>`, `menu move` and `menu remove` change its draft, an item
  named by its labels from the top or its key, keeping each item's key and what was not
  touched; `--publish` takes the menu live, which is when templates and the Delivery API
  follow. Each needs the Library section and the Library verbs the back office asks for, and
  is audited as the back office's is. On this site's database only, with no `--profile`.
  `docs/rendering.md`, "Building a menu from the command line".
- **Search and sharing settings from the command line (360).** `crombolo seo show` lists
  the values every page falls back to, the robots file and the not-found page, each saying
  whether it was saved here, comes from the site's configuration or is the default, and
  says when `pages.notFound` in the configuration chooses the page instead. `seo set <field>
  [<value>]` saves one as Settings → Search & sharing saves it: `indexable` and `sitemap`
  take on or off, `defaultImage` a media item's path or an address, `notFoundPage` a page's
  path, `robotsTxt` its rules or `--file <path>`. `seo unset <field>` removes a saved value,
  so the configuration applies again. Both are audited as the screen's save is, and each
  command needs the Settings section. They change this site's database only, with no
  `--profile`. `docs/seo.md`, "From the command line".
- **Background jobs from the command line (359).** `crombolo jobs list [--state
  waiting|running|failed|done] [--owner <bundle|site>]` lists the site's and its bundles'
  jobs, newest first, a page at a time, as Settings → Background jobs does; `jobs show <id>`
  gives what one is, how far it got and the whole error it failed with, and `jobs retry
  <id>` runs a failed one again from its first attempt, audited as the dashboard's button
  is. A job is named by its id or a prefix of at least eight characters. Each needs the
  Settings section and takes `--profile`; on a hosted site the list warns when nothing is
  running the jobs. `docs/operations.md`, "Background jobs from the command line".
- **The remote protocol's `background-jobs` (359)** carries those commands to a hosted
  site, as the signed-in person and never as CI; `environments` says `may.backgroundJobs`,
  and the conformance suite checks it.
- **Blueprints from the command line (358).** `crombolo content blueprint new <name> --from
  <page>` saves a page's values, in every language, as a blueprint of its type; `content
  blueprint list [--type <alias>]` lists them with their type and folder, and `content
  blueprint remove <name> [--type <alias>] [--yes]` deletes one for good, asking first. `content
  new <path> --blueprint <name>` starts a page from one, `--set` changing what it gives and
  `--type` optional; a blueprint of another type is refused. Making one needs Create on the
  page and removing one the Settings section, as in the back office, and both are audited. A
  blueprint made from a page in several languages, in the back office too, is now named in the
  default language, as Umbraco names it, rather than keeping that language's page name.
  `docs/building-a-site-from-the-cli.md`, "Pages".
- **Every data type editor from the command line (357).** `crombolo types new data-type
  --editor` takes every editor the back office offers, by a short name or its full name
  (`Umbraco.ColorPicker`, `Umb.PropertyEditorUi.CodeEditor`): new are `markdown`, `code`,
  `email`, `decimal`, `slider`, `date-with-zone`, `date-only`, `time-only`, `date-time`,
  `checkbox-list`, `radio-list`, `tags`, `multiple-text`, `color-picker`, `eye-dropper`,
  `document-picker`, `member-picker`, `member-group-picker`, `user-picker`,
  `entity-data-picker`, `multi-url-picker`, `upload`, `image-cropper`, `label` and
  `list-view`, with flags for their main settings (`--color`, `--crop`, `--extension`,
  `--language`, `--range`, `--value-type`…). `content-picker` takes `--of
  pages|media|members`. A new data type starts with the settings the back office's data
  type editor would give it, so it opens there unchanged. `--min`, `--max` and `--step`
  take fractions, refused where only a whole number makes sense. `types new` takes `--set`
  as `types update` does; `types editors --all` lists every editor with its full names and
  settings, and an unknown name is refused with the closest named. `types show` gives a
  data type's editor UI and preset. The editor table is generated from the vendored back
  office by `bun run editors:table`. `docs/schema-as-code.md`.
- **A Markdown property gives HTML (357)** to a template and the Delivery API, as Umbraco's
  value converter does, on a page and in a block. Write it with `model.html(alias)`.
  Search still reads the Markdown's words.
- **Users and groups filled in from the command line (356).** `crombolo users update <user>
  [--name] [--email] [--group <alias>]... [--remove-group <alias>]... [--ui-language <iso>]`
  changes a user under the Users section's rules, saying what changed; `users remove <user>`
  removes someone who has never signed in. `users sessions [<user>]` lists the browsers and
  terminals signed in, with when, last used and the address, yours or anyone's for an
  administrator, and `users sessions end <id>` ends one. `users groups new|update` take
  `--start-at`, `--media-start-at`, `--library-start-at`, `--owner` and `--remove-owner`,
  kept with the database as the group screen keeps them, and `users groups show` shows them.
  Each but `users groups new` takes `--profile`; on a hosted site `users groups update`
  changes only what the database keeps. `docs/operations.md`, "Running a site from the
  command line".
- **The remote protocol's `users` (356)** carries those commands to a hosted site, as the
  signed-in person and never as CI; the conformance suite checks it.
- **Members from the command line (354).** `crombolo members list [--group] [--type]
  [--find]` and `members show <member>` give what the Members section shows, a member named
  by e-mail, login or key; `members new <email> --type <alias>` and `members update
  <member>` take values in the shorthand `content new` uses, and groups; `members
  approve|lock|unlock|remove`, `members reset-password` (a new password, made and printed
  once or read from `--stdin`, as the Members section gives one) and `members reset-2fa`
  do what their buttons do. `members groups list|new|remove` and `members groups add|leave
  <member> <group>` look after groups, and removing one a page's access names asks first.
  `crombolo content access show|set|clear <page>` sets who may see a page, by group or by
  member, with its sign-in and no-access pages, under the public access dialog's rules.
  Each takes `--profile`, and the audit log names the member by key only.
  `docs/operations.md`, "Members from the command line".
- **The remote protocol's `members` and `public-access` (354)** carry those commands to a
  hosted site, as the signed-in person and never as CI; the conformance suite checks both.
- **Undoing a change from the command line (353).** `crombolo content history <page>`
  lists a page's versions, newest first: when, who, saved or published, and which is the
  draft, live and kept. `content history show <page> <version> [--diff]` shows one as
  `content show` does, or only what differs from the draft; `content rollback <page>
  <version> [--publish]` makes it the draft, publishing it as `content publish` does,
  approvals included; `content history keep <page> <version> [--off]` keeps it from
  cleanup. A version is named by its key, `previous` or `latest-published`. `crombolo
  recycle-bin list` shows what is in the bin, by whom and where it came from, and
  `recycle-bin restore <item> [--to <parent>]` puts it back with what was below it, refused
  when its place has gone unless `--to` gives another. Each takes `--profile`, and is
  audited as the back office's own is. `docs/operations.md`, "Undoing a change".
- **The remote protocol's `content-history` and `recycle-bin` (353)** carry those
  commands to a hosted site, as the signed-in person and never as CI; the conformance suite
  checks both. A site from before them is told apart, and the command says it needs a newer
  crombolo.
- **Profiles in place of remotes (352).** The sites you reach are named once, in
  `~/.crombolo/profiles` (`CROMBOLO_PROFILES_FILE` puts it elsewhere), and chosen with
  `--profile` from any folder: a running site by its address, or a site folder on this
  machine. `crombolo profile add|list|remove` replace `remote add|list|remove`, and change
  only the profile they are about, comments included; `profile import` copies a site's
  `remotes.toml`. `--profile` replaces `--remote` on every command, and `login`, `logout`
  and `whoami` take it in place of their argument.
- **Which site a command acts on (352):** `--profile`, then `CROMBOLO_PROFILE`, then
  `CROMBOLO_PROFILE_URL` with `CROMBOLO_PROFILE_ENVIRONMENT`, then the `default` profile. The default is
  used only by `site deploy`, `remote trust` and `remote job` and for the side of `push`
  or `pull` it fills, so a command that can act on this folder's site never goes elsewhere
  by itself. With none of them, those commands are refused, listing the profiles there are.
- **`pull` and `push` between any two sites (352).** `--from` and `--to` name either side,
  a running site or a site folder: `push` goes from this folder's site to the default, and
  `pull` the other way round. Between two folders the copy is checked and backed up as
  `site apply` is; between two running sites it passes through this machine. The site
  replaced keeps its own checks, protection, approvals and sign-in level.
- **Sign-ins without a keychain (352).** A machine with no keychain, such as a container,
  keeps sign-ins in `~/.crombolo/credentials`, which only its owner can read, and `login`
  says which it used. `CROMBOLO_CREDENTIALS=keychain|file` chooses one.
- **`@crombolo/cli/plugin` (352)** adds `chooseSite`, `connectSite`, `hostedOrHere`,
  `profileFlags` and `hostedFlags`, so a plugin's commands choose a site as the CLI's do.
- **The command line signs in to the site it changes (350).** `cliAccess`, or
  `CROMBOLO_CLI_ACCESS`, is `open` or `sign-in`. At `sign-in` every command that reads or
  changes the site needs someone signed in, and acts as them: the audit log names them, and
  their groups decide what they may do, by the section each command's screen is in and,
  for pages and media, as the back office decides. At `open` a command runs as the command
  line, unless someone has signed in. A production server left at `open` says so when it
  starts. `docs/operations.md`, "Signing in from the command line".
- **`crombolo login` with no `--profile` signs in to this folder's site (350),** through
  its running server, so every way the back office signs people in works, two-factor
  included. The sign-in is a device under "Signed-in devices", kept where a hosted site's
  is, and lets commands run with the server stopped while it lasts. `logout` ends it in the
  site's database, and `whoami` names the person, the site and its access level.
- **`--skip-approval` is an administrator's once someone is signed in (350).**
- **`CROMBOLO_CREDENTIALS_FILE` (350)** puts the credentials file somewhere other than
  `~/.crombolo/credentials`.
- **Command-line tokens (351).** With `cliTokens` (`CROMBOLO_CLI_TOKENS=true`) a person
  makes a token for a script or a CI job, `crombolo tokens new --name <name> [--expires
  <days>]`, shown once, and lists and revokes theirs with `tokens list` and `tokens revoke
  <name>`; an administrator adds `--user` for anyone's. The back office has the same, in
  your profile beside signed-in devices and on a user's screen. A command run with
  `CROMBOLO_TOKEN` acts as the token's person, here or with `--profile`, with their
  permissions as they are then, and the audit log notes the token by name. A token lasts
  30 days unless asked and never more than `cliTokenMaxDays` (90), and is refused once it
  expires, is revoked, or its person is disabled, locked out or removed.
  `docs/operations.md`, "Command-line tokens" and "Running unattended at `sign-in`".
- **"Command-line tokens", a group permission (351),** `Crombolo.CliTokens.Create`, beside
  the Data Transfer ones. It is needed to make a token and checked each time one is used,
  and like "Install code" only a group that names it gives it, administrators included.
  The built-in Administrators group is given it.
- **Neither a token nor CI decides an approval (351).** The approvals engine now refuses
  both, as a held push already refused CI.
- **The Library's writes go through operations of their own (361),** in `@crombolo/content`,
  as pages' and media's do: the back office and the command line check the same Library
  verbs and write the same audit entries, in the change's transaction. What the back office
  does is unchanged.
- **`@crombolo/cli/plugin` (350):** a command declares `access` (`none`, `site` or
  `person`), and may declare its `section` and `adminOnly`. One that declares nothing is
  taken to be `site`.

### Fixes

- **An element can be copied into a Library folder (361).** Copying a Library element
  into a folder answered that the folder could not be found, in the back office and from
  the command line. A copy may now go into a folder, as a move already could.
- **An image in rich text shows its media item's file now (355).** A rich text image was
  rendered from the address saved with it, so replacing its file in the back office (or
  moving it) left the page showing a file that was gone. A rendered page now sets each
  image's `src` from the item it names, keeping its query string, as the Delivery API
  already did.
- **Date only, time only, date and time, and entity data picker values read back as
  saved (357).** The back office sends each as an object, which was kept as text and handed
  back as text, so the editor lost it. A template now receives the object too.
- **The site always keeps an administrator (356).** Taking the admin group off its last
  member, in the user editor or by setting their groups, and removing the last
  administrator, are now refused, in the back office and on the command line, with the words
  the group's own screen gave. The site's built-in administrator is never removed.
- **`users` commands name a user by their username (356),** as their help says, not by their
  display name.
- **A member saved by someone outside Sensitive data keeps their sensitive values (354).**
  The Members section withholds a sensitive value from them, and saving the member then
  dropped it; the save now keeps each value they were not shown.

### Upgrade notes

- **Markdown properties now reach templates and the Delivery API as HTML (357).** A site
  whose template converts a Markdown property itself, with `marked` or another converter,
  now converts it twice: remove that conversion and write the value with
  `model.html(alias)`. A Delivery API client that converted the text does the same. Nothing
  changes in what is stored or what search finds.
- **A data type made with `types new data-type` carries the back office's defaults (357):**
  a new `textstring` writes `maxChars = 512`, `autocomplete` and `inputType` as the data
  type editor would, and so on for each editor. Data types already written are unchanged.
- **`users` commands act as the person signed in (356).** Once someone is signed in to a
  site, each `users` and `users groups` command acts as them, with their permissions, rather
  than as the command line: someone who is not an administrator no longer sees or changes
  administrators, and hands out only the groups they own. `users groups new|update|remove`
  are for administrators. With nobody signed in (`CROMBOLO_CLI_ACCESS=open`) they act as the
  command line, as before.
- **Neither the back office nor the command line leaves the site without an administrator
  (356).** A change that would empty the admin group is refused; add another administrator
  first.
- **`remotes.toml` is no longer read (352).** In each site's folder, run
  `crombolo profile import` once to copy its remotes into your profiles; a command run where
  one is says so. Once everyone has imported it, the committed file can be deleted.
- **`push <name>` and `pull <name>` become `push --to <name>` and `pull --from <name>`
  (352),** and `login <name>`, `logout <name>` and `whoami <name>` take `--profile <name>`.
  `--remote <name>` is `--profile <name>` on every command. The old forms are refused,
  saying what to use.
- **CI jobs set `CROMBOLO_PROFILE_URL` (352),** with `CROMBOLO_PROFILE_ENVIRONMENT` when the site has more
  than one environment, in place of `--remote <name>` and a committed `remotes.toml`. The
  job's identity token signs it in as before.
- **Production commands need someone signed in (350).** `CROMBOLO_CLI_ACCESS` is
  `sign-in` when `NODE_ENV` is `production`. A deploy that runs data commands itself, such
  as `site apply` in its container, needs a command-line token (story 351): set
  `CROMBOLO_CLI_TOKENS=true` on the site, have an administrator make one with
  `crombolo tokens new`, and give it to the job as `CROMBOLO_TOKEN`. Or else set
  `CROMBOLO_CLI_ACCESS=open`. Starting, upgrading and `admin reset-password` need no
  sign-in.
- **Command-line tokens are off until turned on (351),** and only Administrators may make
  one. Give "Command-line tokens" to another group for its members to.
- **A plain `crombolo login` no longer signs in to the only remote (350).** With no
  `--profile` it means this folder's site, as `logout` and `whoami` do; a hosted site is
  named with `--profile <name>`.
- **Migrations:** 078 `AddCliTokens` (release 0.66.0) adds the `cli_token` table and gives
  the Administrators group `Crombolo.CliTokens.Create`. Nothing to do.

## v0.65.1 — 2026-11-14

v0.65.0 was tagged but not published: its release run's SQLite load test failed. This
release is v0.65.0's changes with that fixed; everything listed under v0.65.0 below ships
in it.

### Fixes

- **The large-site load test takes the slowest of its renders with a loop.** A fast run took
  more samples than a function call takes arguments, so `Math.max(...samples)` overflowed the
  stack; renders themselves were within budget.

### Migrations

- 077 `AddSessionViewAs` now names 0.65.1, the release it ships in, since 0.65.0 was not
  published.

## v0.65.0 — 2026-11-14 (not published)

### Features

- **A granted extension starts without a restart (346).** Granting an installed extension,
  or turning one on, starts it at once, on every node: its pages answer, its jobs and
  schedules run, it hears about content changes, and its tables are made. One that cannot
  start says why in the answer, in Installed and in the health check, and the site runs on.
  Turning one off stops it, its pages saying "Turned off"; removing one in Settings stops it
  and takes its pages away. A new version, changed settings and an extension the site's code
  imports still take effect at the next restart.
- **An administrator sees the back office as a group does (314).** "View as a group…" in an
  administrator's user menu turns their back office, in that browser, to exactly what the
  chosen groups may do, for up to an hour: their sections, trees, actions, start nodes,
  languages and approval stages, and none of the administrator's own. Changes are allowed as
  the groups would be, and audited as the administrator "while viewing as" the groups. A
  banner across the top says so, with Switch back. Other sessions, devices and tokens are
  unaffected.

- **The Delivery API serves what the site publishes, with no setup (348).** It is on by
  default and answers the published pages anyone may see, with no key, from any origin.
  Members-only pages still need their member's token, drafts a preview token, and an
  unpublished page is never served. `CROMBOLO_DELIVERY_API_PRIVATE=true` makes it private,
  every request needing the key; listing origins narrows who may read it from the browser.

### Migrations

- 077 `AddSessionViewAs`: two columns on `user_login_session`, the groups a session is
  viewing as and when that ends.

### Fixes

- **Taking a signer off Trusted signers switches off what it vouched for at once (335).** An
  extension that acts as you or runs unrestricted on that signer's word kept running until
  the site next restarted. Now it is switched off as the signer is removed, in Settings or
  with `crombolo keys untrust`, and the answer names it.
- **An extension installed as a dependency is told apart from a developer's link wherever the
  site's folder is.** A link anywhere above the package, such as macOS's `/var` to
  `/private/var` or a site reached through a linked folder, made every installed extension
  look like one linked from elsewhere, so `extension check` and the boot did not say it is
  installed the old way. Only the package's own folder being a link counts now.

### Upgrade notes

- **The Delivery API is on (348).** After this release a site's public published pages,
  members-only pages and drafts excepted, are readable as JSON at
  `/crombolo/delivery/api/v2/` and `/umbraco/delivery/api/v2/`, from any origin, with no
  key. A site that does not want that sets `CROMBOLO_DELIVERY_API=false` or
  `deliveryApi.enabled: false`.
- **`CROMBOLO_DELIVERY_API_PUBLIC` is refused (348).** A server that sets it stops at start.
  A site that set it to `false`, to keep the API private, sets
  `CROMBOLO_DELIVERY_API_PRIVATE=true` instead; one that set it to `true` removes it.
- **Migration 077** adds two columns to `user_login_session`; it runs as any migration
  does.

## v0.64.0 — 2026-11-13

### Features

- **The Single Block (345).** A Single Block property, one block rather than a list of
  one, now saves, renders through `<Blocks>` as one block or nothing, is typed by `crombolo
  generate` and `generate --delivery`, comes out of the Delivery API as one item or `null`,
  is written to content files as one block, and is added (replacing the one there), changed
  and removed with `crombolo content block`. `<SingleBlock>` renders it in a Next.js front
  end, and `crombolo types new data-type --editor single-block` makes one. A block grid's
  areas are now written to and read from content files too.
- **E-mail is set up in Settings (340).** Settings → Site → E-mail sets the
  provider, its key and the sender, and a test e-mail checks them. The change takes
  effect at once, with no restart. The card is marked while e-mail isn't set up, in place
  of the banner across the Settings page. E-mail set by the server's configuration
  wins, and shows there read-only.
- **A new site opens on a welcome page (341).** A plain `crombolo init` now gives the site
  a Content Page type (a title, an image and a description), its template, and a published
  Home page welcoming you to Crombolo with the Crombolo logo, all as files the site owns.
  `crombolo init --empty` scaffolds the files with no type, template or page, as a plain
  `init` did before; scripts that build a site from nothing should add it.
- **The schema is exported and imported from Settings (342).** Settings → Developers →
  Schema replaces Types for code: it downloads the site's types, data types, languages,
  forms, approval workflows, user groups and webhooks as TOML, and takes an uploaded zip or
  file from another site. An upload changes nothing until an administrator applies it on
  the Changes dashboard, where its files and findings are shown; where the schema changes
  only with a deploy, import is refused. The TypeScript types for templates still come from
  `crombolo generate`.
- **The content mode replaces `CROMBOLO_CONTENT_FILES_READONLY` (343).**
  `CROMBOLO_CONTENT_MODE=production` keeps templates, stylesheets and scripts read-only in
  the back office; `development`, the default, leaves them editable. Home's System
  information box shows the mode in words.

### Fixes

- **A back-office save the schema files can't take is refused (344).** Saving a type or data
  type that would leave the site's definitions invalid, such as a block list left offering a
  type that is no longer an element, is now refused with the problems, and nothing is kept.
  Before, it was saved to the database while its file was quietly left unwritten, so the
  change never reached the repository.
- **`gitHub` is exported from `@crombolo/crombolo`.** The source control setting the docs
  show, `git: { provider: gitHub({...}) }`, needed an import from `@crombolo/server`, which
  a site doesn't depend on.
- **Every config field in one example.** `docs/examples/crombolo.config.ts` sets every
  field of `crombolo.config.ts`, with the environment variable for each.
- **Built-in groups are read-only in the group editor (338).** Administrators, Sensitive data
  and Translators show their access, permissions, exceptions and data transfer settings, but
  none can be changed there, and each tab says why. The Administrators group shows Full
  control everywhere, since administrators can do everything whatever their group holds; it
  had shown Custom.
- **Each row on the Changes dashboard says whether it came from an upgrade or a bundle.**
  The Changes card in Settings now reads "View or approve system changes".

### Upgrade notes

- **`CROMBOLO_CONTENT_FILES_READONLY` is refused (343).** A server that sets it stops at
  start. Replace `CROMBOLO_CONTENT_FILES_READONLY=true` with `CROMBOLO_CONTENT_MODE=production`,
  and remove it where it was `false`.
- **A plain `crombolo init` now writes a welcome page (341).** A script that scaffolds a site
  and then builds every page itself should pass `--empty`.

## v0.63.0 — 2026-11-12

### Features

- **A group's owners decide who is in it (302).** Only an administrator creates, changes or
  deletes a user group. A group may name other groups as its owners, itself included, and
  the members of those groups add people to it and take them out, from the group or from a
  user's groups. Belonging to a group no longer lets someone put others in it, and taking
  someone out of a group needs ownership too. The administrators group, and a group that
  can move sites or install code, have no owners. Anyone else sees a group's screen
  view-only, and the group picker offers them only the groups they own. A group file may
  name its owners with `owners = [...]`.

- **A bundle's templates are installed as code (336).** Installing a bundle that adds or
  changes a template, which the server runs, needs "Install code on this site": over the
  remote API, and in the Transfer dashboard, where any Settings user could install one
  before. Reverting such a run needs it too, and so does a whole-site push, which replaces
  the site's templates. A site that doesn't install code while it runs refuses a bundle's
  templates, code and migrations alike, saying installing code while the site runs is
  turned off. Stylesheets and scripts install as before.

- **Templates, stylesheets and scripts can be made read-only (337).**
  `CROMBOLO_CONTENT_FILES_READONLY=true` stops the back office changing them, on the server
  as well as in the screens. The back office's production mode now follows this switch
  rather than the site's mode.

- **Only a signer the site trusts vouches for an extension (335).** Acts as you and
  Unrestricted need an extension signed by a key or a GitHub repository on Settings →
  Trusted signers, the list site bundles use, or vouched for by the host, or built here.
  Any other signature, key or Sigstore, only labels it, and the refusal names the signer.
  The panel and `bundle verify` say whether the site trusts the signer, and
  `bundle sign --key` signs an extension with one of your keys.

- **A user group is set up in levels (338).** The group screen has five tabs: Access, an
  on/off switch per area with how far into it; Permissions, a level per kind of content
  (None, See, Edit, Edit and publish, Full control for pages and the Library; See or
  Upload and edit for media; forms likewise), with Customise for anything in between;
  Exceptions, each per-page or per-field difference as a sentence, with an Add panel;
  Data Transfer, the moving-sites permissions in plain words, for administrators; and
  People, members and owners. A kind whose area is off shows "Access is off".

- **Fewer permissions (338).** Library folder permissions follow the Library's own;
  making a blueprint follows creating pages; following a page's notifications follows
  seeing it; and every field is shown to anyone who can see the page, so only changing a
  field is set per field.

- **Where a user may work comes only from their groups (339).** A user no longer has start
  nodes of their own: the user screen shows where they can work, worked out from their
  groups, and the start node pickers are gone.

- **Content settings in Settings.** Page addresses, redirects and relations are one card,
  Content settings, first under Site, with a tab for each: URLs, Page Redirects and
  Relations. Their old addresses still open them.

### Migrations

- 074 `AddUserGroupOwners`: the `user_group_owner` table.
- 075 `PruneGroupPermissions`: groups' permissions rewritten for the pruned verbs.
- 076 `DropUserStartNodes`: users' own start nodes, recorded on the Changes dashboard and in
  the audit log, then the `user_start_node` table dropped.

### Upgrade notes

- Users with the Users section who are not administrators can no longer create or change
  groups, nor put people into groups they belong to. No group has owners after the
  upgrade: set them on the groups those users should run.
- A whole-site push, and installing a bundle that adds or changes templates, now need
  "Install code on this site", which no one holds until a group gives it, administrators
  included. Give it to the group that deploys.
- A bundle refused on a site that doesn't install code while it runs no longer shows the
  host's "deploy it instead" text (`CROMBOLO_INSTALLS_ELSEWHERE_MESSAGE`); the Marketplace
  still does.
- Groups' stored permissions are rewritten (migration 075): Library folder permissions
  become the Library's, Create blueprint becomes Create, and Notifications and field
  Read are removed. A field that was hidden from a group is now shown to it, still
  unchangeable: hiding it never kept its value out of the API. A group file naming a
  removed permission still loads, and is rewritten on its next save.
- Users' own start nodes are dropped (migration 076). Someone who was held by them to part
  of the site now works wherever their groups do. The Changes dashboard names each one and
  where they had been held: put them in a group that reaches only there if that was meant.
- At the first start, an extension granted Acts as you or Unrestricted whose signer this
  site doesn't trust has its grant withdrawn, audited and logged. To keep one, add its key
  or repository in Settings → Trusted signers, then grant it again. Grants made by the
  site's code are kept.
- Production sites can now edit templates in the back office, which showed them read-only
  before. Set `CROMBOLO_CONTENT_FILES_READONLY=true` to keep templates, stylesheets and
  scripts read-only.

## v0.62.0 — 2026-11-11

### Features

- **A form sends only outside, and keeps its tokens on the site (304).** A send-to-URL
  workflow follows webhooks' rule: http and https only, never this server's own network
  (checked at the address connected to), redirects not followed, and only a short text
  answer kept in its log. A key or token it sends is a secret header: named in the form
  as `{ secret = true }`, set in the designer, sealed on the site, never shown back or
  written to the form's file, and sent only to the address it was set for. A header
  written in the form is sent exactly as written. An identity provider's test reaches
  only the same addresses and says whether it answered, never its status or body.

- **An identity provider can be locked, and its secret goes only where it was set for (305).**
  `locked: true` on a provider, or `CROMBOLO_LOCKED_IDENTITY_PROVIDERS` (ids, or `all`) on
  the server, and no administrator can change it: it signs in by the config alone. A kept
  client secret goes only to the issuer and client id it was set for, and the config's only
  to the config's own: changing the issuer, tenant or client id needs the new secret in the
  same save. Changes and resets of a provider are audited, without secrets.

- **A host installs extensions the CMS's own way (332).** `@crombolo/crombolo/host` exports
  `installExtension` and `removeExtension`, which put an extension into its root and record
  it as the Marketplace does, held to the site's `CROMBOLO_BUNDLE_SIGNATURES` and
  `CROMBOLO_BUNDLE_SOURCES` unless the host passes its own policy, and the record's readers
  (`readRecord`, `recordProblems`, `rootOf` and the rest). `installBundleCode` installs the
  extension roots a site package carries, and says which failed; `checkBundleCode` checks
  them and reports an extension listed as a dependency of the site.

### Changes

- **An extension that dies as it starts says why.** When the CMS could not send an extension its
  first message, because its process had already died, it reported that failure and hid the
  extension's own error output. It now reports what the extension wrote on its way out, and
  reads that output to its end before reporting any exit.

### Migrations

- **073 `AddFormWorkflowSecrets`** (expand): `form_workflow_secret`, a send-to-URL
  workflow's sealed secret headers (304).

### Upgrade notes

- **A provider whose issuer or client id was changed in the back office without a secret of
  its own stops offering sign-in** (305). It used to send the config's client secret to the
  new issuer. The boot logs each such provider; an administrator sets its secret on its
  screen (Settings → Advanced → Microsoft Entra), or puts it back to the code's settings.
- **`webhooks.allowPrivateAddresses` is now `CROMBOLO_ALLOW_PRIVATE_ADDRESSES`** (304), or
  `allowPrivateAddresses` at the top of the config, and covers forms and identity
  providers as well as webhooks. A config that still sets the old key does not start,
  naming the new one. A production site whose forms send to an intranet address needs
  it set, or those workflows now fail, saying why.

## v0.61.0 — 2026-11-11

### Features

- **An extension's screens are described, not shipped (323).** A server half declares
  `screens`, each a `view` and its `actions`, returning a screen from a small catalogue:
  tables, forms with the back office's own page, media and member pickers, buttons,
  notices, tabs and progress. The back office draws it with its own components, so none
  of the extension's code runs in the page and the screen needs no permission. A
  manifest entry names one with `"screen"` at `"crombolo.schemaVersion": 6`.

- **Redirects and Entra describe their screens (329).** Neither runs code in the back office
  any more: both install at the Limited level, asking only for their areas. The screens look
  and work as before. Screens gain a `list` field and read-only fields.
- **Removing an extension leaves nothing but its data (328).** Uninstall stops it, forgets its
  grant and settings, and deletes its files in one step. Its data is kept, under Installed,
  "Data left by…", until deleted there or with `--drop-data`; `--drop-content` takes out the
  content it added; `--no-verify` skips the question. Only an administrator removes one.
- **An extension's templates carry no script (330).** What an extension's component renders
  into a page is held to the HTML Sanitizer API's safe baseline: script, frames, objects,
  embeds, event handlers and `javascript:` links are removed, and the rest stays as written.
  Each removal is logged once a boot, naming the extension and the component.
- **What each extension did (327).** Installed shows, per extension, everything it did
  through the CMS and whom it did it for: its writes, reads counted per minute, requests
  out, rows in its own tables, calls, screens, and what its grant refused, with counts at
  the top, filters by kind and person, and an export. Nothing it sent or stored is kept,
  only what kind of thing it was. `CROMBOLO_EXTENSION_ACTIVITY_DAYS` (14) sets how long.
- **An extension installs into a root of its own (326).** `crombolo extension install` and
  the Marketplace install into `extensions/<id>/`, with its own lockfile, and record it in
  `crombolo.extensions.json`; the site's `package.json` and `bun.lock` no longer change.
  Commit the root's `package.json` and `bun.lock` and the record; `node_modules` stays
  ignored. A site package carries them, and an apply installs each root.
- **An extension acts for the person using it (325).** A new permission,
  `user.delegate`: "Act for the person using it in the back office: it can do anything
  they can do here, and everything it does is recorded against them." A job or an event
  acts for whoever granted it. It never installs or grants extensions, or changes users
  and groups, for anyone. The audit log records its writes as the person, with the
  detail "<Extension>, for <person>". It replaces `actAs`.

- **The install panel says what you accept at a glance (324).** Each extension shows one of
  three levels, Limited, Acts as you or Unrestricted, computed from what it asks for, with
  what it sees, changes, sends to and adds; each permission and its reason open on request.
  The same appears in Installed, on every row, and from `crombolo extension install` and
  `grant`, which ask at a terminal before granting either upper level.

### Changes

- **Only an administrator installs, removes or grants an extension (324).** Settings access
  no longer installs one from the Marketplace or removes one from Installed; it still turns
  one off and on. Acts as you and Unrestricted also need a package that is signed, vouched
  for by the host, or built on this machine.
- **An extension's refusals keep their words.** A capability an isolated extension was refused
  reached it with an empty message; it now says which permission it needed. And an answer
  that used one object in two places, such as two buttons sharing what they send, lost it from
  one of them on the way back from the extension's process.
- **Settings is one grant again (322).** Structure, Code and Workflow set-up follow the
  Settings section. The three grants story 296 added, Structure, Components and Workflow
  set-up, are no longer offered in a group's Sections, and the menu under Content shows
  Structure and Code to whoever holds Settings.

### Upgrade notes

- Someone who installed extensions with Settings access alone needs an administrator now,
  or a group that makes them one.
- **An unsigned extension that runs code in the back office, or acts for the person using
  it, can no longer be granted (324).** One already granted keeps running; a new grant, an
  upgrade that asks for more, or a fresh install needs a signed build. A host that wants
  Unrestricted extensions turned on only in the config sets
  `CROMBOLO_UNRESTRICTED_EXTENSIONS=config`.
- **Bundle schema 6 only (329).** An extension written for schema 5 or earlier is refused at
  install and at boot. `crombolo extension migrate <dir>` takes a schema 5 package to 6 and
  names the entries whose back-office code could become a described screen. The Redirects and
  Entra grants in a site's config drop `backoffice.code`: a config granting it to either is
  refused, since neither asks for it now.
- **`extension uninstall --revert-content` is `--drop-content` (328).** The old name is still
  read, with a notice, until a later release; so is a remote's `revertContent`. Uninstall now
  asks before going on: a script passes `--no-verify`.
- **An extension installed as a dependency stops (326).** One listed in the site's
  `package.json` is named at boot and in Installed and is not run. Remove it from
  `package.json` and install it again with `crombolo extension install`, which gives it a
  root of its own. A bundle the site's config wires in `bundles` is the site's own code and
  stays a dependency. A dependency that links to a workspace package still runs outside
  production, and is refused in production.
- **`actAs` is retired (325).** An extension asking for it is refused, and stops until a
  version asking for `user.delegate` is installed: `crombolo extension migrate <dir>`
  rewrites one, and an administrator grants it again. `extensions.<id>.actAs` is gone
  from the config, and `user.delegate` cannot be granted there: grant it in Settings,
  under Extensions, or with `crombolo extension grant --delegate-to <user key>`.
  `--act-as` is gone from `extension install` and `extension grant`.
- **Migration** `AddExtensionActivity` adds the `extension_activity` table (327).
- **Migration** `AddBundleGrantDelegate` adds `bundle_grant.delegate_key`, copying the
  installer from each grant that acted for its installer. `act_as` stays, unread, until
  a later release drops it, so this release upgrades node by node.
- Bundle schema 6 is what this release writes; schema 5 is still read, unchanged. An
  extension that wants a described screen moves to 6.
- A group that held Structure, Components or Workflow set-up without Settings loses those
  screens until it is given Settings. A group file in `schema/user-groups/` that names
  one of them still loads, with the alias dropped. Nothing else changes for a group that
  holds Settings.

## v0.60.0 — 2026-11-10

### Features

- **A host makes custom-table owners itself (321).**
  - `@crombolo/crombolo/host` exports `ownerSetup({ siteName, owner, database, grantee })`:
    the role, schema and statements the CMS would use for the site's tables or an
    extension's, with no connection. A host that never gives a site's database user
    `CREATEROLE` runs them as its own administrator before the site boots, and the
    boot finds them and carries on. `OwnerSetupNeededError` prints the same statements.
  - **A new permission, `data.tables`:** "Keep its own data in the site's database".
    An extension with tables asks for it, and one asking for it must have tables, so
    a host can tell from the package which extensions need a role and schema.

### Upgrade notes

- An extension with tables, at schema 4 or later, must ask for `data.tables`, or the
  boot refuses it. No extension crombolo ships has tables. An installed one asking
  for it in a new version is off until it is granted again.

## v0.59.0 — 2026-11-10

### Features

- **An extension's back-office code is asked for, built and kept apart (320).**
  - **The layout (bundle schema 5):** an extension keeps its server code in
    `src/server/` and its back-office code in `src/backoffice/`, and neither half
    imports the other's folder.
  - **The build:** back-office code may be TypeScript and import npm packages. The
    CMS builds it and serves only that build, so an extension's server source and
    `package.json` are no longer fetchable. Its server half's process can no longer
    read its back-office code.
  - **A new permission, `backoffice.code`:** any back-office code needs it. Its
    screens act as whoever is signed in, with everything that person can do, and
    nothing keeps them apart from the site. The Marketplace and Installed show it
    first, as a warning that names the publisher and what its signature shows, and
    ask for a confirmation of its own before installing or granting. The CLI prints
    the warning and asks.
  - **`crombolo extension migrate <dir> --reason "…"`** rewrites a schema 4
    extension into the layout.
  - **A refused package says why:** the Marketplace says why a package is not an
    extension this site takes.
- **Simple Redirects and Entra** use the layout, and ask for `backoffice.code`.

### Fixes

- **An extension whose event handlers send requests out** may ask for `http.outbound`
  for them; it was refused as a permission none of its capabilities uses.

### Migrations

- None.

### Upgrade notes

- **Every installed extension written before this release is refused** until its
  author runs `crombolo extension migrate` and publishes it again. Installed shows
  why. A site that depends on one stays on its current CMS release until then.
- **A site whose config grants Simple Redirects or Entra** adds `backoffice.code` to
  that grant, or the extension stays off, saying what was not granted:
  `redirects: { grant: ['backoffice.code', 'redirects.read', 'redirects.write', 'content.read'] }`.
- **A host that serves an extension's files itself** serves them from
  `.crombolo/extensions/<id>/backoffice/`, not the package.

## v0.58.1 — 2026-11-10

### Fixes

- **The release's demo bundles are signed when Sigstore's log is slow.** Signing gives
  the log a minute to answer rather than five seconds, after which the client retried an
  upload the log had already taken, and the retry was refused as a duplicate. 0.58.0's
  packages reached npm, but its demo bundles were not attached to the release.

### Upgrade notes

- None: install 0.58.1 in place of 0.58.0.

## v0.58.0 — 2026-11-10

### Features

- **An administrator sets where a page's search and sharing values come from (317).**
  - A content type's `[seo]` table gives its pages' title, description, sharing image
    and preferred address when a page gives none: fixed text, `{alias}` for a property
    of the page, `{#key}` for a dictionary word, or a mix.
  - A page's own Search & sharing fields take the same tokens.
  - In a page's Search & sharing view, an administrator changes each value in place,
    with the page's properties offered after `{` and dictionary words after `{#`.
    Saving asks "This page only" or "Every <type> page", and says how many pages the
    second changes. Where the schema files are read-only, only the first is offered.
  - The view says where each value came from, including the type's setting.
- **A host vouches for the site bundles it applies (319).** `contentImport` and
  `contentCheck` from `@crombolo/crombolo/host` take `{ vouchedBy: 'host' }` as a
  third argument: a production site applies the bundle without a signer of its own,
  still refuses an older version than one the host already vouched for unless
  `allowDowngrade` is given, and still meets the value-migration gate. The run is
  recorded as signed by `host`, and `site runs` lists it as vouched for by the host.
  No request can vouch: the remote protocol, the transfer dashboard and the back
  office's install never pass it.

### Fixes

- **A host's tool reaches its own service from the back office again (318).** The back
  office's content security policy lets its screens reach `config.host.origin`, the
  one origin it already vouches its user to.

### Migrations

- `AddContentTypeSeo` (070): a nullable `seo` column on `content_type`, holding a
  type's `[seo]` values.

### Upgrade notes

- **A host that passed `provenance: 'local'`** to `contentImport` or `contentCheck`
  passes `{ vouchedBy: 'host' }` as the third argument instead. The field is gone from
  `TransferInput`. A bundle vouched for this way still meets the downgrade check and
  the value-migration gate, which `provenance: 'local'` skipped.
- **A page title with braces in it,** such as `{beta}`, now reads `{beta}` as a
  property of the page. Write `{{beta}}` to keep the braces.

## v0.57.0 — 2026-11-10

### Features

- **A site package says what it is (306).** Every bundle states its `bundleType`: `"site"`,
  the site or a part of it moved elsewhere, or `"extension"`, someone's addition to a site.
  - Each way in takes only its own kind: `site apply`, `push`, `pull` and `site deploy` take site
    packages; `bundle install` and the Marketplace take extensions. A site package is never
    installed from a registry.
  - Applying a site package opens with what it replaces: its config, its `package.json`, and the
    dependencies that adds and removes.
  - The integrity hash now covers `bundle.json` and the package's identity, and an empty hash is
    refused.
  - `site runs` labels each run with its kind. `bundle uninstall --revert-content` puts back an
    extension's content.
  - `bundle build <name>` builds a Bundle Editor bundle as an extension, and `bundle check`
    validates an extension package.
  - A remote names the bundle formats it reads, and the CLI checks before building.

- **Each permission an extension asks for says why (308).** Bundle schema 4 gives each
  permission a reason, which the install shows. Every area asks to read and to write apart:
  content, media, members, users (read only), forms, form entries, the dictionary, content types,
  webhooks, workflows, redirects and sign-in providers. `http.outbound`, `routes.public`,
  `events.content` and `actAs` are new too.
  - Extensions reach the areas through the Management API with the new `api` capability, held to
    their grant.
  - Acting as itself, an extension holds nothing it was not granted, and is never an
    administrator.
  - The install has no separate question about server code.

- **A grant is what lets an extension run (309).** An extension runs only while its grant covers
  what its installed version asks for: one that asks for more waits for a grant, and one that asks
  for less stays on, narrowed.
  - Its screens and files are off with it, and every capability call is held to the grant.
  - Installed shows **Grant** for one waiting, and `crombolo bundle grant` grants from the CLI or
    on a remote.
  - An extension wired in the config is "Developer installed".

- **A granted extension runs without wiring (310).** Installing an extension and granting it is
  all it takes: nothing is imported into `crombolo.config.ts`, and it runs after a restart.
  - A site that grants from its code lists the extension under `extensions` in the config, naming
    what it grants; that is shown as "Developer installed".
  - An extension may declare settings, which an administrator sets in Installed or with
    `crombolo bundle settings`. A value in the config's `extensions` entry locks it, and secrets
    are stored sealed. Changed settings take effect when the site restarts.
  - Simple Redirects and Entra offer the section they appear in as a setting.

- **Each extension runs in a process of its own (311).** An installed extension's server half
  runs under Deno, apart from the site, and can reach only what it was granted: no environment
  or secrets, none of the site's files, no database connection, and only the addresses its grant
  names.
  - Its own tables are reached through the site, which runs one statement at a time on the
    connection that reaches only them, and refuses `ATTACH` and role changes.
  - One that throws, hangs or stops fails that request, and the site keeps serving. It is started
    again for the next.
  - One that cannot run apart is left off, and Installed and the health check say why.
  - Extensions are written against the new `@crombolo/extension` SDK.
    `@crombolo/crombolo/bundle` still works.

- **An extension's components render in its own process (312).** An extension's components stay
  in its package and render apart from the site; the page, its layouts and the site's components
  render as before.
  - Its content types name them by its id, `brochures/brochure`, and the template picker lists them
    under its name, read-only.
  - `<Extension use="brochures/card" />` puts one in a site component.
  - Its page templates sit in a site layout picked when it is installed, or later in its settings.
  - It needs the `templates` permission. A render that fails leaves its place empty, and the page
    still renders.
  - Components an earlier install copied into the site are named by `bundle list` and Installed,
    to review.
  - The Bundle Editor makes two kinds of bundle: an extension for other sites, whose templates and
    partial views render in its own process, or a site bundle to move this site, applied with
    `site apply`.

- **A site bundle is applied only from a signer you trust (316).** Every site bundle a site makes
  is signed with its own key, and in production a site applies one only when a key or a CI build
  it trusts signed it.
  - Settings → Trusted signers lists them, as GitHub lists SSH keys: this site's own key, keys of
    people and other sites, and CI builds. Administrators add, rename and remove them, and each
    change is audited.
  - `crombolo keys create` makes a key of your own; `site build --sign-with` signs with it.
    `crombolo keys trust`, `keys untrust` and `keys trusted` manage the list, and `crombolo site key`
    shows this site's key.
  - An older version than one already applied from the same signer is refused, unless
    `--allow-downgrade`, which the audit log records.

- **The back office reaches only the addresses extensions declared (313).** Every back-office page
  sends a content security policy: it talks to the site, and to the addresses granted extensions
  declare, and the browser blocks the rest. What it blocks is written to the site's log. An
  extension's `http.outbound` now says it covers its screens in your browser too.

- **Extensions, by name.** An npm package that adds to a site is an extension everywhere: Settings
  → Extensions (`dashboard/extensions`, the old address redirecting), its words, and
  `crombolo extension install`, `uninstall`, `list`, `grant`, `settings`, `disable`, `enable`,
  `purge`, `check` and `build`. The old `crombolo bundle …` names say where each went. A bundle is
  the file format, and a site bundle a whole site's package.
  - Extensions are published with the `crombolo-extension` keyword. The Marketplace still finds
    those with `crombolo-bundle`.
- **Settings, tidied.**
  - Every tool opens with a title section under its breadcrumb, and Umbraco's own tools, such as
    Webhooks, have shorter headers to match.
  - Search & sharing and Search indexes are one tool, Search, with a tab for each.
  - Relations is under Site, Trusted signers has a description, and Redirects reads "Configure the
    site's redirect rules".
  - CI access says when pull and push are off, and how to turn them on.
  - Trusted signers has **Add my key**, with the steps to make one.
- **Every box in the back office**, and the Settings cards, heads its title on a pale
  brown band. A page's Search & sharing
  view is one card: the result as a search engine shows it, with the page's name, then its
  searchable property values: a value nothing sets says "Not configured", and an empty one shows
  `-`.
- **The demo site** says what Crombolo does for editors and for developers.

### Migrations

- 065 `AddTransferRunBundleType`: a nullable `bundle_type` column on `content_transfer_run`.
- 066 `AddBundleGrantReach`: `origins` and `act_as` on `bundle_grant`.
- 067 `AddExtensionSettings`: the `extension_setting` table, an extension's saved settings.
- 068 `AddBundleKind`: a `kind` column on `bundle`, what a Bundle Editor definition builds.
- 069 `AddTrustedSigners`: the `trusted_signer` table, and `signed_by` on `content_transfer_run`.

### Upgrade notes

- **Breaking, the CLI (306):** the site commands moved under `crombolo site`, and the old names
  now only say where:
  - `export --site` is `site export`, and `import` is `site import`;
  - `bundle build` is `site build`, `bundle apply` is `site apply`, `bundle deploy` is
    `site deploy`;
  - `bundle runs` is `site runs`, `bundle revert` is `site revert`, `bundle check-code` is
    `site check-code`;
  - `bundle export --root` is `site export --subtree`, and `bundle export --source` is
    `content export`.
  - `bundle build <name>` is now the extension build.
- **Breaking, bundles (306):** bundle format 8 is the oldest read. Build site packages again with
  `site build` or `site export`, and download Bundle Editor bundles again.
  - An installed extension whose `package.json` has no `"crombolo.bundleType": "extension"` is
    turned off, and the site starts without it. The health check names it. Its author adds that
    one line and publishes a new version.
  - The CLI and a remote must be on releases that read the same bundle format: upgrade the
    remote first.
  - The product site's committed bundle is format 8, so the platform reads it only once it runs
    this release.
- **Breaking, extensions (309):** an extension installed before this release and not wired in the
  config has no grant, and is off after the upgrade, its screens included. Grant it in Bundles →
  Installed, or with `crombolo bundle grant`. Simple Redirects and Entra, wired in the config,
  are granted by it.
- **Breaking, extensions (308):** bundle schema 4 is current. `documents.read` is now
  `content.read`. A schema 3 extension already installed keeps running, but a new install or an
  upgrade to a schema 3 version is refused. Its author moves `permissions` to an object, a reason
  for each, and `"schemaVersion": 4`. Event handlers then need `events.content`, and site routes
  `routes.public`.
- **Breaking, extensions (311):** an extension's server half runs under Deno.
  - **Containers:** an image must be glibc-based, such as `oven/bun:1-slim`. Alpine has no Deno
    build, and on it extensions do not start. `CROMBOLO_DENO` names a Deno binary to use instead.
  - **Extension authors:**
    - Bun's own APIs (`Bun.file`, `bun:sqlite`) are not available. Use web APIs, the `node:`
      built-ins Deno supports, and the host's capabilities.
    - `context.site()` is not offered: read content through `bundle.api`.
    - An extension can no longer offer `middleware`, nor add form field types until story 312.
  - **Imports:** a server half the site's config still imports runs inside the site, unconfined,
    as before. List it under `extensions` instead.
- **Breaking, extensions (312):** an extension's payload may not carry `components/` or value
  migrations (`schema/migrations/*.ts`): both are code. Its author moves its components into the
  package, declares them in the factory's `components`, names them in its schema as
  `<id>/<component>`, and asks for `templates`. Its components carry no browser code.
- **Breaking, site bundles in production (316):** a production site applies a site bundle only
  when a signer it trusts signed it. Before upgrading production:
  - set `CROMBOLO_SECRET_KEY` on each site that makes site bundles, so it has a key to sign with;
  - on production, trust the sites and people that make its bundles: `crombolo site key` on
    staging, then `crombolo keys trust Staging "<its line>" --site` on production, or Settings →
    Trusted signers;
  - a site that deploys from CI with `--sign` adds its repository as a trusted CI build, or lists
    it in `CROMBOLO_BUNDLE_SOURCES`, which is now read as one.
- **Extensions (313):** an extension's screens may reach only the origins it declares in
  `http.outbound`. One that calls another service from the browser adds that origin, with a reason.
- **The CLI and extensions:** `crombolo bundle install` and the other extension commands are now
  `crombolo extension …`; scripts change the word. `bundle sign`, `verify` and `digest` stay.
  Publishers add the `crombolo-extension` keyword.
- **Breaking, the CLI (310):** `bundle install --wire` is gone. Importing an extension's server
  half in `crombolo.config.ts` still works, with a warning at boot: replace it with an entry under
  `extensions`, `{ redirects: { grant: ['redirects.read', 'redirects.write'] } }`, and drop the
  import and its `bundles` line.

## v0.56.0 — 2026-11-08

### Features

- **Site code writes content and handles its events (298).** `site().content` reads, creates,
  updates, publishes, unpublishes and deletes pages, values by alias, as the API user the config's
  `content.actAs` names, through the same checks, permissions and approval workflows as the back
  office. `events` in the config handles content events by the names webhooks use, each run as a
  site job with the site's tables and `site()`. Every change is audited as the API user, naming
  the route, action, job or event that made it.

### Security

- **Checking a bundle runs none of its code (300).** A check never imports the value migrations a
  bundle carries (`schema/migrations/*.ts`); it lists them as running at install. Installing one
  is installing code: it needs code installs on (`runtimeInstalls`) and install code asked for
  (over the remote API, `Crombolo.Remote.InstallCode`). `bundle apply --local` is unaffected.
- **A webhook reaches only what it should (301).**
  - A header's `env:NAME` takes only a variable starting `CROMBOLO_WEBHOOK_`,
    `CROMBOLO_REVALIDATE_SECRET`, or one listed in the config's `webhooks.headerVariables`.
  - Deliveries, and a bundle's event `fetch`, go to no loopback, private, link-local, CGNAT,
    multicast or mapped address, and connect to the address that was checked.
    `webhooks.allowPrivateAddresses` allows them, and is on by default for a development site.
  - The delivery log keeps the status, `Content-Type` and 1 KB of a text answer, nothing else.

### Fixes

- Leaving a page, a media item or a blueprint while it opens no longer reports an error, or
  takes you back to it after you have gone elsewhere.

### Upgrade notes

- **Breaking, webhooks (301):** a webhook header naming any other server variable stops
  delivering, and its log says why. List the variable in `webhooks: { headerVariables: [...] }`,
  or rename it to start `CROMBOLO_WEBHOOK_`. A production webhook sending to a private address,
  such as a Next.js front end on the same host, needs `webhooks: { allowPrivateAddresses: true }`.
- Delivery log entries from before the upgrade keep the whole answer until they are pruned after
  `CROMBOLO_EVENT_RETENTION_DAYS` (30 by default). A site that keeps them forever (`0`) should
  clear `webhook_log` itself.
- A bundle bringing schema migrations now needs install code asked for (300).
- `site().content` needs nothing unless the site wants it: without `content.actAs`, it refuses
  every write, saying why (298).

## v0.55.0 — 2026-11-08

### Changes

- **Aliases come from names in the form and workflow designers,** as in Umbraco's own editors.
  A new form, field, workflow or stage has its alias follow its name or caption, locked, until it
  is saved or unlocked and written by hand; a caption naming a dictionary item gives the item's
  name. A saved one keeps its alias when renamed, and unlocking it says that what used the old
  alias stops finding it.
- **The form designer's Alias field has no line under it.**
- **The Crombolo logo at the top left no longer lights up on hover;** it is a link home.
- **A page's history opens in a panel.** The History box on the Info view says when the page last
  changed and who changed it, and View all changes slides in every version of the page, newest
  first. Choosing one shows what changed from the version before: each property, its value before
  and after, with who made the change and when. On a page in more than one language, chips by
  culture code, `en-GB`, choose the language, the default first.
- **The tree beside Approvals is one Pending folder** of every request still pending, those
  waiting for you first and marked with an inbox icon. Waiting for me and Decided are gone from
  the tree; the list still shows decided requests.
- **Dictionary words in more of a form,** the default value of a short or long answer among them.
  Typing `{#` anywhere in a box offers the dictionary's items, and the one chosen goes in where the
  cursor is, so `Ask for {#contact.name}` is one box.

### Fixes

- **Every box and switch in the form designer, and on the sign-in screens, has a label,** so screen
  readers name it and the browser console no longer warns that one is missing.

## v0.54.1 — 2026-11-08

v0.54.0 was tagged but not published. Its notes apply to this release.

### Fixes

- **A page opened again before its last load finished** no longer reports an error: the editor
  is loading once, not twice.

## v0.54.0 — 2026-11-08

### Features

- **Dictionary words as chips, in forms and on pages (297).** `{#key}` names a dictionary item
  in a form's words and in a page's text boxes, text areas and rich text, inside blocks too, and
  reads as the item's words in the page's language. In the back office it shows as a chip: click
  its words to see and change them in every language, or × to remove it. Typing `{#` offers the
  items. Search finds a page by the words, and a block label's `{#key}` shows them too.

### Changes

- **Workflows are in Structure, below Forms.** Their tree, with folders, sits beside the list and
  the designer. The list has no Create button: the "+" beside Workflows or a folder starts one,
  as for forms and content types, and Forms' tree has the same "+". Someone with Workflow setup
  and not Structure finds them under Structure, beside forms.
- **Approvals is in the menu under Content,** after Pages, and has no header tab. It is always
  there for groups that have it, and says when no workflow is set up yet. Its three tabs are now
  one list, pending requests by default, with Pending and Decided to choose what it shows and
  pages of 25. The tree beside it has two folders, Waiting for me and Decided. A request, in
  either, opens its page's Workflow tab.
- **Send for approval is in the bottom bar,** beside Save and publish, on a page its workflow
  covers; Request unpublish is in Save and publish's menu. Each asks for a note, and the times
  where the workflow allows them. The Workflow tab shows where a request stands and its history.
- **A page's template is picked in a panel that slides in,** from a tree of every component's
  folders, the first level open, with a search above it that narrows the tree by name. On the
  Info view, one
  the content type does not allow says so, and someone with Structure allows it right there:
  the type gains it, and it can be picked like the others.
- **JSX is coloured in the component editors.** Tags, attributes and their values, and `{…}`
  inside markup, have colours of their own, in page templates and blocks alike.
- **One width for the tree on the left.** Structure and Code now have the same draggable edge as
  Pages, Approvals and Forms, and the width you drag it to is kept for all of them.

### Upgrade notes

- Forms write a dictionary item as `{#key}` now, not `#key`. A site whose schema the server may
  write has its form files rewritten as it starts; elsewhere `#key` still reads for this release,
  and `bundle build --check` reports each one as `bare-dictionary-word`. Write them `{#key}`.
- `section/forms/view/workflows` and `section/settings/dashboard/workflows` still open the
  workflows; Approvals keeps its address, `section/workflow`.

### Fixes

- **Document Blueprints keep the Structure tree.** Opening them no longer hides the tree beside
  them or shows a Settings trail; the menu under Content marks Structure, as for content types.

## v0.53.2 — 2026-11-08

v0.53.1 was tagged but not published. Its notes, and v0.53.0's, apply to this release.

### Features

- **The Library in content files (242).** Folders under `content/library/` are Library folders,
  nested, with their elements, and a page's Form picker can name a Library form by its path, or a
  form by its alias. `bundle export --source` writes both back the same way.
- **Code, not Components or Templating.** The row under the header and the tree beside it now
  share one name for components, modules, stylesheets and scripts.

### Fixes

- **The local Postgres suite has room for its shards (231).** The compose `db` allows 400
  connections, so six shards side by side no longer run out. Run `docker compose up -d db` once.
- **A node records itself in one step.** A node registering at boot and on its first poll at once
  could both find no record of it and both try to add one, and the second failed.

### Upgrade notes

- **No migrations.**
- **A developer's local Postgres** needs `docker compose up -d db` once, for its new connection
  limit. Sites are unaffected.

## v0.53.1 — 2026-11-08

v0.53.0 was tagged but not published. Its notes apply to this release.

### Fixes

- **Leaving a page while it opens no longer throws.** The editor went on loading after it had been
  closed, and reported an error that changed nothing. Clicking from one place to another quickly
  could set this off.
- **The menu under Content follows Home** however Home is reached.

## v0.53.0 — 2026-11-07

### Features

- **Choose what a group sees under Content (296).** A user group can be given Structure,
  Code, Forms or Workflow setup, in its Sections, each without the rest of Settings. The
  server enforces each one, and the row under the header follows them.
- **Forms is part of Structure.** It is a node in Structure's tree, with its folders, forms and
  entries, so the row under the header is now Pages, Structure, Code and Workflows. Create
  under Content Types offers Form. Someone with Forms but not Settings finds their forms under
  Structure too, and old addresses still work.

### Upgrade notes

- **No migrations.**
- **No group loses anything.** Groups keep their sections, and whoever holds Settings has Structure
  and Code. An administrator has Workflow setup. To narrow a group, take Settings away from it
  and give it what it needs in Users, or in its `schema/user-groups/*.toml`:
  `sections = ["content", "structure"]`.
- **Workflow setup is a new choice.** Setting up workflows was for administrators only, and it
  still is until a group is given it. Deciding on a page, in Approvals, is unchanged.
- **Links to Forms keep working,** with Structure marked in the row under the header. The Forms
  folder in Content Types no longer shows there, though the types in it are still in use.

## v0.52.2 — 2026-11-07

v0.52.1 was tagged but not published: a browser test of ours clicked on while a page was still
opening. Its notes and v0.52.0's apply to this release.

### Features

- **Modules beside your components (292).** Plain `.ts` files in `components/` now show in the
  back office, and Module in the create menu starts a new one. They open, save and rename as
  components do, and are checked as `.ts`.
- **One form in every language (293).** A form's words can name dictionary items, such as
  `caption = "#contact.name"`, so a translated site needs only one form. Plain words are
  unchanged. `bundle build --check` reports a name the dictionary doesn't have.
- **Dictionary suggestions in the form editor (294).** Typing `#` in a form's text box lists
  dictionary items, and it says what one reads as.
- **A field's help and messages in the form editor (295).** Help text, the message when a field
  is left empty, and a pattern with its message can now be set there, not only in the file.
- **Entries know their language (293).** A submission saves the language it was filled in, and
  Entries can filter by it.

### Fixes

- **A site built into a bundle keeps its `.ts` files (292).** They were left out, so a view
  importing one failed once the bundle was applied.

## v0.52.1 — 2026-11-07

### Fixes

- **The view editor knows your site's views.** An import such as `../shared/layout.tsx` no
  longer shows as an error in the back office's code editor, and one that really is wrong
  still does. A view opens in its own folder, with the site's other views beside it.
- **The demo site's dates are right in any time zone.** v0.52.0's tests failed on a server
  east of Greenwich, which stopped that release reaching npm.
- **A session ending asks you to sign in, on every screen (291).** Screens such as Forms used
  to show an error, or look empty, with no way back. They now open the sign-in dialog, and
  carry on once you have signed in.
- **The word "false" no longer shows above Forms and Workflows.**

### Upgrade notes

- Nothing to do. v0.52.0 was tagged but not published, so its notes below apply to this
  release.

## v0.52.0 — 2026-11-07

### Features

- **Home is where the back office opens (288).** The Overview is now Home: signing in
  opens it and the logo leads back to it, for anyone with the Content section. It holds the version and
  system information, which replace the logo's popover. Opening Content now goes
  straight to your first page, or says there are none yet. Settings has a breadcrumb
  on its cards, and every trail there starts at Home.
- **A menu under Content (289).** Pages, Structure, Components, Forms and Workflows now sit
  together in a row under the header, showing what you may open. Forms has left the header,
  and Settings no longer has its Build group. Old addresses still work.
- **Forms and workflows have folders (289).** Both list in a tree beside the editor, and can
  be organised into folders, which are real folders of files in `schema/`. The Forms root
  lists every form's entries, and each form has an Entries tab.
- **From a page to what defines it (289).** A page's tree actions offer Edit content type and
  Edit template.
- **Anything turned off says why (289).** Forms and workflows say so up front when a site
  can't change them, and offer no way to try, in place of an error on saving.
- **A full demo site about Crombolo (290).** `crombolo init --template demo/crombolo` starts
  a site with a home page built from blocks, features filtered by category, people from the
  Library, a blog with tags and paging, search, a contact form and site settings, all in
  English and Spanish, with its content published.
- **A language can live at a path on any hostname (290).** `host = "/es"` in `domains.toml`
  serves Spanish under `/es` wherever the site runs, with no hostname to set.
- **Forms opens on the list of forms,** with Entries after it.
- **The theme is chosen in your profile.** The header's theme button is gone. A choice
  made in the profile now follows you to another browser, as the button's did.
- **Settings' e-mail notice is shorter.** "E-mail is not set up." expands to the details,
  with what is unavailable as a list.
- **A template's element has its name (287).** An element picked from the Library
  has `name`, in the page's culture, so a list of labels such as a post's
  categories can show it. A block's element has `name` as `null`. The Delivery API
  gives a picked element its name too, where it always sent an empty string.

### Fixes

- **Block labels show their values.** A block's label in a data type file uses `{=heading}`.
  The form the docs gave, `{{heading}}`, was shown as written, and the demos now use the
  right one. Renaming a property follows it.
- **Library elements are read in the page's language (290).** They always showed the default
  language's values, whatever the page's language.

- **Home after signing back in (288).** When a session ended, the page could stay on an
  error after signing back in. It now waits for the sign-in and loads.
- **A date is the same on any server (286).** On a server not on UTC, a date
  picker's value moved by the server's offset when a template read it, so a site
  in Australia showed a date before 10am as the day before. The value stored was
  right, and the back office showed it correctly.
- **A date with a time in a content file keeps it (286).** Built on a machine not
  on UTC, a content file's date and time was stored moved by that machine's
  offset. A date alone was not affected.
- **A date filter with a time compares the right moment (286).**

### Upgrade notes

- **A site with `{{heading}}` in a block's label:** change it to `{=heading}` in its data type
  file, or the label stays as written.
- **The product site's id is now `product/crombolo` (290),** and `demo/crombolo` is the new
  demo. Its committed bundle keeps the name `demo-crombolo`, so what the platform receives
  has the same identity. A site's `site.json` can name its bundle with `"bundle"`.

- Nothing needs migrating for dates entered in the back office: they read correctly
  once upgraded.
- A date and time that came from a content file built outside UTC is stored moved,
  and cannot be told from a real value. Correct it in the back office, or change
  and re-apply the file.
- A template that added an offset to work around this should stop.
- No migrations.

## v0.51.1 — 2026-11-07

### Fixes

- **An import reaches every running node (285).** A `bundle apply` or `import`
  run in a process of its own, such as a cron job or a one-off container, wrote
  the files and told no one. Views stayed old, `asset()` kept writing addresses
  that answered `404`, and on a network folder new `public/` files were missing
  until a restart. Nodes now pick up all of it, and a `bundle revert` does the
  same.
- **An import from the back office takes effect at once (285).** It, and a bundle
  installed from the Marketplace, left the node's views as they were.
- **A node that lost touch for over a day catches up (285).** One that missed
  instructions now looks at its views, stylesheets, scripts and `public/` again.

### Upgrade notes

- During a rolling upgrade, a node not yet on this release empties its page and
  media caches when it reads a `public/` change. It is slower for a moment, and
  serves nothing wrong.
- No migrations.

## v0.51.0 — 2026-11-06

### Features

- **A site's public folder (284).** Files in `public/` are served at the root of
  the site at the same paths, so a logo, a font, a favicon or a verification
  file needs no media item or route. `asset()` gives them a hashed address kept
  for a year, a site's middleware runs on them, and `public/.well-known/` is
  served. Bundles, `push` and `pull` carry the folder. `crombolo components
  check` names a file that clashes with a reserved path or a route, and the
  server logs a file that hides a page. `CROMBOLO_PUBLIC_DIR` sets the folder.
- **The dictionary as a file (168).** `crombolo dictionary import` and `export`
  take a `.toml` file you can write by hand, chosen by its extension, and
  `content/dictionary.toml` works among a site's content files. New commands:
  `dictionary set` for one translation, and `dictionary list --missing <iso>` to
  find what is untranslated. `dictionary import` gains `--dry-run`.
- **One media file from the command line (168).** `crombolo media import` takes
  a file as well as a folder, with `--name`, `--alt` and `--focal x,y`.
- **Alt text on images (168).** The Image media type has an `altText` field on
  every site, for editors and for templates to read as a field.

### Fixes

- **`crombolo dictionary import` reaches running servers (168).** It changed the
  database without telling them, so they showed the old translations until they
  next refreshed.

### Upgrade notes

- Bundles are now format 7. A site on 0.50 or earlier refuses one, saying to
  upgrade, so upgrade the destination first. Format 5 and 6 bundles still load.
- A `public/` file now wins over a page, a route or the generated `robots.txt`
  at its address. A site that already has a `public/` folder should run
  `crombolo components check` and read its server log before upgrading.
- A `crombolo.code` glob no longer matches `public/`, which travels on its own.
- A whole-site `pull` or `push` replaces `public/`, so a file only on the
  destination is removed. `push --dry-run` lists it.
- A site that overrides Image in `schema/media-types/` should add `altText` to
  that file. Without it `--alt` is refused, and the next schema change drops
  the field.
- In `crombolo media import`, the JSON and help now call the argument `path`,
  not `dir`.
- Migration `AddImageAltText` adds the field to Image. A site with its own
  `altText` keeps it.

## v0.50.0 — 2026-11-06

### Fixes

- **Library folders travel with their elements (283).** A bundle now carries the
  folders above an element, and a folder can be chosen as a root. An element keeps
  its folder, and a picker that starts at one still works. A revert removes the
  folders an import made unless something else now sits in them. A whole-site
  export used to leave out elements in folders; it now carries them.

### Upgrade notes

- Bundles are now format 6. A site on 0.49 or earlier refuses one, saying to
  upgrade, so upgrade the destination first. Format 5 bundles still load.
- No migrations.

## v0.49.0 — 2026-11-05

### Features

- **A marked gap in a template (281).** `<Gap reason="…" was="…">` marks a part
  a template could not keep: visitors see its children or nothing, and an
  editor's preview shows a grey box saying what is missing. `crombolo components
  gaps` lists the gaps in a site, and `components check` lists them too, without
  failing.
- **A site can be written from the public package (278).**
  `@crombolo/crombolo/transfer` gives a tool outside this repository the schema
  and bundle writers, under the same compatibility promise as the rest of the
  package.

### Removed

- **`crombolo import umbraco` (279).** The `report` and `apply` commands and
  `@crombolo/import-umbraco` have left the CMS. The command now says the
  importer has left the CMS. `crombolo import <file>` stays.

### Upgrade notes

- A script that runs `crombolo import umbraco` needs replacing, as it now refuses.
- No migrations.

## v0.48.1 — 2026-11-05

### Fixes

- **A request made just after a restart reaches the new server.** During a
  supervised restart the old server kept listening on the shared port for a
  second, so a page asked for right after `bundle deploy` or `crombolo
  restart` could come from the server it replaced, with what it had cached:
  a page missing, or no template. It now stops listening as soon as the new
  one serves.
- **A pushed or applied template takes effect at once.** A push, a bundle
  applied to a remote, or a revert wrote the new views, but the running server
  kept the old ones until it restarted. It now reloads them, and tells the
  site's other servers.
- **A deploy from GitLab CI signs in once.** A remote takes each identity
  token once, and GitLab gives a job one, so `bundle deploy`'s second sign-in
  (to apply, after checking) was refused. A command now signs in once per
  remote.

- **`crombolo status` no longer goes to npm.** In a folder with no
  `node_modules` above it, the check that views can load made Bun try to install
  the package, which could hang a read-only command. It now answers at once
  that views cannot load from there.

### Tests

- `tests/integration/remote-deploy.integration.ts`: a template edited on one
  machine reaches a second running server by `push` and by `bundle deploy`,
  through the real command line. The test image has `git`, which `bundle
  deploy` needs.

### Upgrade notes

- No migrations, and nothing to do.

## v0.48.0 — 2026-11-05

### The back office

- **Publishing a Library element publishes only the languages chosen, and
  "Schedule…" waits for its date** (266). Before, publishing one language of
  an element published all of them, and scheduling one published it at once.
  Element schedules are run with the pages' by scheduled publishing.
- **"Public access" opens on the rules a page already has** (267). Pages
  protected directly or through a page above them now say so in the tree,
  list views and search, so the dialog loads their rules rather than
  starting empty. How protected pages are served is unchanged.
- **Pages and elements with a publish to come are marked** (268), with
  Umbraco's clock sign in the tree, list views and the Library.
- **A page's list view searches, sorts and names who edited** (269). The
  search box and the built-in columns' sorting work, in the language shown,
  and "Created by", "Last edited by" and whether a page has children are
  filled in.
- **"Ignore user start nodes" works on pickers** (270). A content, media or
  URL picker with it on lets an editor kept to part of the site browse and
  pick from all of it; everywhere else their start nodes still apply.
- **The copy dialog no longer offers "Relate to original"** (271), which had
  no effect: copies are not related to the page they came from.
- **A list view sorts by its property columns** (276): numbers and dates in
  their own order, text in the language shown, pages without a value last.

### Search

- **Search through providers a site can replace** (273). Back-office search
  and site search each go through a provider, the database's own by default,
  and `search: { backoffice, site }` in `crombolo.config.ts` replaces either.
  A provider is given each item's text, and told of moves and deletions. A
  failure leaves the work queued, and the status checks gain a Search group.
  `searchProviderConformance` checks a provider. See `docs/search.md`,
  "Providers".

### Planned

- Stories for what Umbraco's back office and roadmap have that Crombolo does
  not yet: shared Library elements inside block editors and the Single Block
  editor (272), the back office on Umbraco 19 (277), who else is editing a
  page (274), and an accessibility pass over Crombolo's own screens (275).

### Migrations

- **063 `AddSearchRemovals`:** the `search_removal` table, which records what
  a delete for good takes away, for providers outside the database. Additive,
  and applied by `crombolo upgrade`.

### Upgrade notes

- Run `crombolo upgrade` for migration 063. A site keeping the database's
  own search needs nothing else: it searches exactly as before.
- A site that replaces a search provider should rebuild that index from the
  Search indexes dashboard, or with `crombolo index rebuild`, so the provider
  starts from every item.

## v0.47.0 — 2026-11-04

### Behind a CDN

- **A CDN's check is answered without rendering, when a site asks** (258).
  With `cache.validator = 'published'` (or `CROMBOLO_CACHE_VALIDATOR`), a
  page's or Delivery API answer's ETag comes from what was last published,
  the site's code and the Crombolo version, not from its body. Each server
  remembers what it last sent each address, so a CDN checking back gets a
  `304` with no render, and any publish changes every ETag. Public access is
  still checked on every `304`, and a request from a signed-in member always
  renders. A type can keep `validator = 'body'`, for pages that show the time.
  Off unless turned on.
- **Changing who may see a page now tells every server** (258), as a publish
  does, so a page listing only what a visitor may open is fresh everywhere.
- **`cache.mode: 'check'`** (259), for a CDN with no purge set up: copies are
  kept, served at once, checked back with the site behind the visitor, and
  served for a week while the site is down. With `validator: 'published'`
  each check is answered without rendering; with the default ETag a copy is
  kept a minute first, so a page is rendered at most once a minute per CDN
  location. `CROMBOLO_CACHE_MODE`, `CROMBOLO_CACHE_STALE_IF_ERROR`,
  `CROMBOLO_CACHE_CHECK_FLOOR`.
- **Every kept copy may be served while the site is down** (259): each
  lifetime now carries `stale-if-error`, a week unless set.
- **Stylesheets and scripts at addresses that change with their content**
  (260). `asset('/css/site.css')` gives `/css/site.3f9a1c2b.css`, kept for a
  year, and an address whose hash is no longer the file's answers `404`. The
  plain address is asked for again each time, now with an ETag. The scripts
  Crombolo writes (forms, bundle, islands and deferred loaders) are kept a
  year at their own hashed addresses, and their plain addresses drop from an
  hour to `no-cache`. The site templates link their stylesheets with
  `asset()`.

### Members and shared pages

- **Pages are shared with signed-in members unless they show them** (263). A
  page used to be private whenever a member was signed in. Now it is private
  only when a view it renders, or anything it imports from the views,
  mentions `member`. A page that does says `Vary: X-Crombolo-Member`, so a
  CDN that sets that header from the member cookie shares every other page
  with members too ("Members and a shared cache" in `operations.md`).
- **`'use deferred'` parts** (263). A view file starting with
  `'use deferred'` is fetched by the browser in a request of its own, for the
  visitor, so the page around it stays shared: `<Greeting fallback={…} />`
  writes its fallback into the page, and `/crombolo/deferred.js` puts the
  visitor's part in its place, from a signed, private address.
- **The back office shows which pages are shared, and helps share them**
  (264). A page's Info tab says how long its copies are kept and which files
  make it each member's own, each linked to its editor; the view editor notes
  a line that mentions the member; Insert offers "A personalised part", and
  the partial view insert is back, writing its import; "Personalised part"
  and "Interactive part" are snippets to start a view from; and Preview
  switches between signed out and a chosen member, for users with Members,
  each switch in the audit log. The Insert menu's new entries are a commit on
  the back-office fork (`umbraco/crombolo`).

### Telemetry

- **Traces, metrics and logs over OpenTelemetry** (262). Set
  `OTEL_EXPORTER_OTLP_ENDPOINT`, or `telemetry` in `crombolo.config.ts`, and
  every role sends each request, render, database statement, Delivery API
  answer, job run, webhook delivery and e-mail as spans, the request, render,
  cache, job and webhook metrics, and its log lines under their trace, to
  Datadog, Grafana, Honeycomb or any collector. Nothing personal is sent, and
  log lines go as their templates, never their values. Unset, nothing is
  loaded or sent. A request's `traceparent` is followed only from
  `CROMBOLO_TRUSTED_PROXIES` (`trustedProxies` in code); webhooks send theirs
  on. The log file records each line's `TraceId` and `SpanId`, and System
  information says where telemetry goes. Idle, it costs about a third of a
  percent of a core and 13 MB.

### Getting started

- **"A site from the command line" is a walkthrough.** A step at a time, with
  Back and Next, the commands to copy, and what you will see after each. It
  starts by checking your system, Bun and, for Postgres, Docker; switches
  between SQLite and Postgres; and its first part ends with the site running
  and you signed in, with a prompt to note the password `bun start` prints.
  Your own pages come next, then forms, groups, workflows, webhooks and
  shipping. The integration suite runs the page's own commands.

### Migrations

None.

### Upgrade notes

- **A view or package that reads the member some other way.** A page is now
  shared with members unless a view it renders mentions `member` (263). Code
  outside the views is not read: a component from a package that calls
  `usePage().member` itself, without a view passing the member in, would be
  shown to one member and shared with the next. Pass the member to it as a
  prop from a view, or make it a `'use deferred'` part.
- **A CDN that skipped its cache for the member cookie** can keep doing so.
  To share pages that do not show the member with members too, set
  `X-Crombolo-Member` from the cookie instead.
- **Lifetimes gain `stale-if-error=604800`** (259): a CDN or browser may serve
  a kept copy for a week while the site answers with errors. Set
  `staleIfError: 0` to keep the old header.
- **Link stylesheets and scripts with `asset()`** to have them kept for a year:
  `<link rel="stylesheet" href={asset('/css/site.css')} />`. The plain
  addresses still work, asked for again on every request.
- **New dependencies:** OpenTelemetry's API and SDK packages, loaded only when
  telemetry is turned on.

## v0.46.1 — 2026-11-03

- **`bundle deploy` checks for uncommitted changes first** (256). 0.46.0 raised
  the definitions' version before that check, so a site with uncommitted
  changes could be refused for something else, such as a type removed with its
  pages still there. Uncommitted changes are now refused first, as before 0.46.0.
  The version is raised only on a clean site, and the deploy then asks for that
  commit.
- **The large benchmark** signs in again after generating its site, and has
  limits on how long its job, its tests and its generation may take.

## v0.46.0 — 2026-11-03

- **Getting started from the command line** (256). The product site's Getting
  started section now has:
  - a walkthrough that builds a site with commands alone, from `crombolo init`
    to pages served and shipped as a bundle;
  - a page for each template site, saying what is in it and how to create and
    start it. Each page is generated from the template's manifest, with its
    `TEMPLATE.md` folded in.
- **The command line's spec in the repository** (256). `docs/cli/clispec.json`
  and `docs/cli/commands.md` describe every command, its arguments, flags,
  outputs, errors and exit codes. Both are generated from the commands by
  `bun run cli:spec`, and a test fails when they are stale, so a change to a
  command shows in review.
- **The guides written command line first** (257).
  - Content types (formerly Schema as code) is built around the `types`
    commands, with the files as a short last section.
  - Forms, and Users and groups, are new guides.
  - Deploying opens with shipping a site by bundle, deploy or push.
  - A test checks every `crombolo` command line in the guides against the
    CLI.
- **`bundle deploy` raises the version too** (256). Like `bundle build` and
  `push`, it raises the definitions' version when they changed since it was
  first applied. A deploy sends only what is committed, so it then asks for
  that commit.
- **Compositions shown and checked** (255).
  - **`types show`:** a composed type lists the properties it takes from its
    compositions, in their tabs, each marked with where it comes from. In
    `-o json` each property has `from`, plus `via` when it comes through a
    composition's own composition.
  - **Clashes refused:** a property whose alias a composition already has is
    refused, as are two compositions bringing the same alias. That holds for
    every command, for a hand edit and when a site starts. The refusal names
    the command that fixes it.
  - **`types new`:**
    - with `--compose`, a type gets no `title` of its own when a composition
      has one;
    - `--no-title` leaves the title out of any type;
    - a new element type starts with no properties and outside the Library.
      `--title` and `--library` add them, where before it had both unasked.
  - **Upgrade note:** a site whose definitions already have such a clash no
    longer applies them. Run `crombolo types check` before upgrading, and
    remove each property it names with the command it gives.
- **Permissions, sections and events by plain names** (254).
  - **Listings:** `crombolo users groups permissions`,
    `crombolo users groups sections` and `crombolo webhooks events` list what
    the group and webhook commands take, each with a line on what it allows.
    Each listing takes `-o json`.
  - **Permissions** are named `area:action`, for example `content:publish`,
    `library:read`, `media:update`, `forms:manage` and `form-entries:view`. A
    bare `publish` is refused with the areas it could mean. Groups keep the
    stored names (`Umb.Document.Publish`), which the commands still take, and
    `users groups show` prints the plain ones.
  - **Events** are named from what they say, such as `content-published`.
    `Umbraco.ContentPublish` still works.
  - **An unknown name** is refused with the names allowed.
  - **Form types:** `forms field add --type` and `forms workflow add --type`
    take kebab case (`long-answer`, `send-email`), as `--editor` does. Camel
    case still works, and `--editor` takes it too.
- **The command line speaks in the site's terms** (252). A problem names its
  definition and the part of it, with the command that changes it: *The content
  type "Content page", its property "body": unknown data type "nothing"
  (`crombolo types property update contentPage body`)*.
  - **Files that won't read:** a file that does not read at all is named by its
    file and line. The problems it causes elsewhere, such as an unknown type it
    would have defined, are left out.
  - **No file names when adding:** `types new`, `forms new`, `workflows new`,
    `webhooks new` and `languages add` say what was added, not the file
    written. `languages list` says "The site is in English (en-US) only".
  - **`crombolo init`** says what it set up and leads with the next commands.
    `schema/` is named once, as what to commit, and `--verbose` lists the files.
  - **`crombolo site show`** is the site in one place: its languages, page
    addresses, types by kind, forms, workflows, user groups and webhooks. Each
    line names the command that shows more. `crombolo status` points at it.
  - **The version, raised when shipped:** `bundle build` of a site, and
    `push`, raise its definitions' version a minor step when they changed
    since that version was first applied there. A production site refuses
    changed definitions under the same version, and only a hand edit could
    raise it before.
  - **Error details print in words:** they no longer print as
    `[object Object]`, as some of `bundle apply`'s did.
  - **Upgrade note:** in `-o json`, the `problems` of `types check` and
    `types sync` are now objects (`text`, `message`, `definition`, `part`,
    `file`, `line`) rather than strings. A script that read them as strings
    should read `text`.
- **Pages written from the command line** (253). `crombolo content new <path>
  --type <type>` makes a page with its values. `content update` changes its
  values, name and view, and `content show` shows its values and blocks. The
  values are given in the shorthand content files use: Markdown, paths, and
  JSON for toggles, numbers and lists.
  - **Blocks:** `content block add|update|move|remove` edits a page's blocks,
    each named by its alias or key.
  - **Saving:** pages are saved as drafts, through the same rules as the back
    office. `--publish` saves and publishes in one step, so a page that cannot
    be published is not changed.
  - **Keys:** a new page has the key its content file would have.
- **Block aliases** (253). A block can be given an alias, unique within its
  list:
  - set in the back office or in a content file (`alias = "hero"`);
  - read in a view with `model.value('blocks').byAlias('hero')`;
  - carried by the Delivery API on the block item.

  A save where two blocks share one is refused.
- **Blocks from content files open cleanly in the back office** (253). Each
  value in a block is stored with its editor, as the back office stores it, so
  opening the page no longer logs "Editor alias not found".
- **Renames that keep their content** (250): `crombolo types rename <alias>
  <new>` renames a content, element, media, member or data type, and `crombolo
  types property rename <type> <property> <new>` a property. Each keeps its key,
  so pages, items and values stay with it. A rename is refused while anything
  else names the old alias, listing each place; `--everywhere` renames it in the
  other definitions, the site's content files and its views in one step, and
  writes the views' model types again. `types show` now lists the content files
  and views that use a type, and applying a release says what it renames.
- **Every site definition changed from the command line** (251), each checked
  against the site before anything is written and applied at once, with
  `--dry-run`, `--no-apply` and `-o json`:
  - **Forms:** `crombolo forms list|show|update|remove`, `forms field
    add|update|move|remove` (with `--show-when` conditions), `forms page …`,
    `forms group …` and `forms workflow add|update|remove`. A form a page or
    Library form uses is not removed.
  - **Approval workflows:** `workflows list|show|update|remove` and `workflows
    stage add|update|remove`; removing a workflow withdraws its waiting
    requests, saying how many.
  - **Webhooks:** `webhooks list|show|update|remove`; a secret header only as
    `env:NAME`.
  - **Languages:** `languages update|remove`; a language pages have a version in
    is not removed.
  - **User groups:** `users groups list|show|new|update|remove|export`; a group
    made in the back office is exported to become one of the site's own before
    the CLI changes it, and one with users is removed only with
    `--move-users-to`.
  - **Page addresses:** `crombolo site urls --hide-top-level|--show-top-level`.

- **Data types changed from the command line** (249): `crombolo types update
  <data type>` stores any setting with `--set` (as given; it takes effect when
  the editor uses that name), takes the named settings `types new data-type`
  does, adds and removes a block list's blocks, and sets a picker's allowed types
  and start node by a page's path. `types remove` removes a data type nothing
  uses, and `types editors` lists the editors and their settings.

- **Types changed from the command line** (248): `crombolo types update` (a
  type's settings, allowed children, compositions and views), `types remove`
  (refused while pages use it; `--retire` keeps them), `types property
  add|update|move|remove` and `types tab add|rename|move|remove`. Each is
  checked against the site before anything is written, applied at once, and
  takes `--dry-run` and `--no-apply`.
  - **`types add-property` is now `types property add`**, with no alias kept.
    It no longer leaves a changed definition behind when the site refuses it.

- **`crombolo types list` and `types show`** (247): every content, element,
  media, member and data type the site has, and one in full, with its tabs and
  properties, what uses it (child rules, compositions, block lists, pickers),
  how many items use it, and whether it is applied yet.

- **The Media section at a million items** (246).
  - **The tree lists a folder's sub-folders before its files**, a page at a time
    with **Load more**. Editors see the change wherever a folder's manual sort
    order mixed folders and files: folders now come first. Opening the tree at an
    item no longer reads its whole folder.
  - **A folder's grid and list views** page in the database, so a folder of any
    size opens as quickly as a small one.
  - **Moving a folder** is one change however much is in it, and **trashing,
    restoring, moving or deleting more than 5,000 items, or emptying a bin that
    large, runs in the background**: the header shows its progress, and the tree
    refreshes when it ends.
  - **Migration 062** (`AddMediaTreeOrder`) adds `node.tree_group` and an index.
    It only adds.

- **A bundle installed from a file is kept in the site** (245):
  `crombolo bundle install ./x.tgz` copies it to `bundles/<name>-<version>.tgz`
  and installs it from there, so it is committed with the site and installs the
  same way everywhere; it used to name the file wherever it was downloaded. A
  site bundle carries the files its `package.json` names, so a deploy installs
  them on the remote too.

- `/crombolo/bundle.js` is served on an `api` node as well (220), as the other
  site scripts already were, so a proxy that sends `/crombolo/*` to the api
  node no longer breaks `crombolo.fetch` on the site's pages. The paths a proxy
  must send to a node that serves the site are listed in `docs/rendering.md`,
  "Behind a proxy".

- **A host checks a bundle's signature from `@crombolo/crombolo/host`** (244):
  `verifyPackage`, `verifyProvenance`, `provenanceProblem`, `describeProvenance`
  and their types, so a host that installs bundles itself holds them to the
  site's rule, in the back office's words.
  - **A new signature state, `unchecked`:** when Sigstore's trusted root cannot
    be fetched and none is cached, a signed bundle is *Couldn't be checked right
    now* rather than *Signature not accepted*. It is still refused under every
    policy; trying again later may succeed. Code that matches on states should
    handle it.

## v0.45.0 — 2026-11-02

- **Signed bundles** (060). A bundle can say where it was built:
  `crombolo bundle sign` (or `bundle build --sign`) signs it in GitHub Actions
  from the commit or tag it was built at, with Sigstore and no keys, and writes
  `provenance.json` into it with links to the commit, the tag and the public log.
  Signing is optional.
  - **Checked wherever a bundle arrives**, before anything is written. A
    signature that does not check out is always refused. The install panel,
    Settings → Bundles → Installed and `bundle list` show *Signed: built from
    github.com/org/repo at v1.2.0* or *Not signed*. `crombolo bundle verify`
    checks one without installing it.
  - **Two new settings:** `CROMBOLO_BUNDLE_SIGNATURES=required` refuses unsigned
    bundles, and `CROMBOLO_BUNDLE_SOURCES` says which repositories signed
    bundles may come from.
  - **Crombolo's own bundles are signed** from each release tag: the Redirects
    and Microsoft Entra bundles on npm, and each demo site, now also attached
    to the GitHub release as a signed bundle (`demo-harbourstone-<version>.tgz`
    and the others). `CROMBOLO_BUNDLE_SOURCES=kineco-au/crombolo-cms@v*` takes
    only ours.
  - **From a private repository**, `bundle sign` stops unless given
    `--public-log`: the public log records the repository's name, workflow, tag
    or branch and commit, though never the bundle or its code.
- **Bundles, installed and deployed from the command line** (241).
  - `crombolo bundle list`, `install`, `uninstall`, `disable` and `enable`
    do what Settings → Bundles does, here or with `--remote`. `--grant` names
    every permission a bundle asks for; a version asking for more is refused.
  - `bundle install --wire` adds the bundle's server code to
    `crombolo.config.ts`, for you to commit; `bundle install <site-bundle>
    --code-into <dir>` replaces `bundle install-code`, which is gone.
  - **Applying a bundle installs the code it carries**, which it used to leave
    for a host. A site bundle now always carries `package.json`, `bun.lock` and
    `crombolo.config.ts` once the site has a lockfile, so a new dependency and
    its import travel with `bundle apply --structure`. `bundle revert` puts the
    code back.
  - `bundle deploy --remote <name>` builds what is committed, checks it on the
    remote, applies it and restarts the remote.
  - **`crombolo start` supervises the server**, and `crombolo restart [--remote]`
    restarts it: the old server serves until the new one is healthy, and keeps
    serving if it is not. Nothing else restarts a site; installed code waits,
    and Settings → Bundles and the health checks say so.
  - **A new permission, "Install code on this site"**
    (`Crombolo.Remote.InstallCode`), is needed to install bundles or a bundle's
    code on a remote. **Administrators do not have it** unless a group gives it
    to them: give it to a group of its own. A CI trust rule can name it.
  - **Upgrade note:** nobody holds the new permission after upgrading, so a CI
    job or person that applies bundles with code needs a group, or a trust
    rule, that names it.

## v0.44.0 — 2026-11-02

- **Forms in the Library** (239). Each of a site's forms is a type in
  Library → Create, and an editor's Library form gives it a heading, an
  introduction, the submit button's text, a thank-you or a page to go to, and
  who is e-mailed. One form can back several Library forms. A page's Form
  picker picks a Library form; a page that names a form itself still works, in
  the form's own words. Entries record the Library form they came through, and
  Entries can filter by it.
  - **Migration 059** (`AddFormLibrary`) adds `content_type.form_key` and
    `form_entry.library_key`. It only adds columns.
- **Deploying from CI** (160): a GitHub Actions or GitLab job can pull and
  push with no person and no stored secret. An administrator trusts the job
  under **Settings → CI access**, or with `crombolo remote trust`, naming its
  repository and branch, tag or environment and what it may do. The job's
  provider-signed identity token is exchanged for a 15-minute token that acts
  as that rule. CI never approves a push. Every sign-in, refusal and action is
  audited.
  - **Remotes are HTTPS only:** the CLI no longer reaches a remote over plain
    HTTP, except one on the same machine.
  - **Migration 061** (`AddRemoteTrust`) adds the trust rules and CI tokens.
- **A site is built and changed from the CLI with bundles** (167). The seed
  commands are gone; bundles do what they did, locally or on a remote:

  | Was | Now |
  | --- | --- |
  | `seed check` | `bundle build --check` |
  | `seed apply`, `content import` | `bundle apply [--dry-run] [--publish]` |
  | `content check` | `bundle apply --dry-run` |
  | `seed export` | `bundle export --source` |
  | `content runs`, `content revert` | `bundle runs`, `bundle revert` |
  | `bundle check` (code) | `bundle check-code` |
  | `start --seed` | `start --bundle .` |

  `bundle apply --remote <name>` sends a site's content to a remote, or with
  `--structure` its content types, views, styles and code too, and `bundle runs`
  and `bundle revert` take `--remote` as well.
  - **Content files move:** a site's `seed/` folder is now `content/`, with
    `pages/` (was `seed/content/`), `library/` and `media/`. A site with a
    `seed/` folder is refused with the command that moves it:
    `git mv seed content && git mv content/content content/pages`.
  - **`CROMBOLO_REMOTE_ENABLED` is replaced by `CROMBOLO_REMOTE_ACCESS`:**
    `off` (the default), `read` (pulls), `content` (bundles of content) or
    `all` (whole-site pushes and bundles that change structure). A site that
    still sets `CROMBOLO_REMOTE_ENABLED` refuses to start, naming the new
    variable. **Upgrade note:** a site that took pushes needs
    `CROMBOLO_REMOTE_ACCESS=all`.
  - **A new permission, "Change a site's structure and code"**
    (`Crombolo.Remote.ApplyStructure`), for groups and CI trust rules, is
    needed for a whole-site push and a bundle that changes structure.
    Administrators have it. **Upgrade note:** give it to any other group, or
    CI rule, that pushes.
- **Bundles is in Settings** (238): the Bundles card, under a new Extensions
  group, opens Marketplace, Installed and Created as tabs. The header has no
  Bundles tab, and an old Bundles address opens the same screen in Settings.
  Extension insights moves to a new Developers group.
  - **Who can use it changes:** anyone whose group has Settings can open
    Bundles. Bundles had its own section permission, which is gone.
  - **Upgrade note:** a group your site gave Bundles but not Settings loses
    Bundles. Give it Settings if it should keep it.
  - **Migration 060** (`MoveBundlesIntoSettings`) removes that permission from
    every group.
- The Overview's greeting and empty lists are shorter (236).

- Settings cards head their title on a dark band in white, in light and dark
  mode (234).
- Each bundle's Settings cards are a group of their own, under the bundle's
  name with a link to the bundle, and show the description its manifest gives,
  as the redirects bundle's now does (234).
- Extensions (Settings) no longer lists Umbraco's internal loaders, such as
  "Umb.Bundle.HealthCheck", which read as bundles but are not ones you install.
- The Settings landing page scrolls when its cards run past the window (234).

## v0.43.1 — 2026-11-01

v0.43.0's release pipeline stopped at the browser suite, so it was never
published; this is it. Three browser tests still assumed the back office as it
was before this release: one found a page by a name the Overview now shows too,
and two waited for a sidebar that Settings' tools now hide.

## v0.43.0 — 2026-11-01

- **Signing in opens on an Overview** (story 236) in place of the Welcome page.
  It shows:
  - the pages changed most recently, with their type, status, when and who;
  - how many pages are drafts and how many are published, each listing those
    pages;
  - what people did lately;
  - New content.

  Each person sees only the pages they may see.
- **The back office's new look** (story 237):
  - a white header, with the current section in terracotta;
  - one deep terracotta accent with white text on buttons, links, the active
    tab and the selected item;
  - the sidebar a white panel beside the cream page;
  - soft-shadowed cards on the Overview and in Settings.

  Dark mode follows the same pattern, and every pairing passes the WCAG AA
  contrast check.
- **Redirect URL Management is the Redirects card in Settings** (story 237),
  so the Content section opens on the Overview with no tabs. Only people with
  Settings can manage redirects now. A page's own redirects are still on its
  Info tab.
- **A quieter console.** The back office no longer logs Umbraco's internal
  deprecation notices, such as "Implicit classic tree view fallback … removed in
  Crombolo 20", or Lit's development-only warnings ("scheduled an update after
  an update completed"). It now ships Lit's production build, as Umbraco does.
- **Lato's licence ships with the fonts.** `@crombolo/backoffice-dist` now carries
  the SIL Open Font License beside the Lato font files it serves, and `NOTICE`
  names them.
- **A new site's empty page is a getting-started guide** (story 236). Until
  something is published, the site shows "Nothing is published yet" and a
  link to the back office. A click opens four steps to a first page (sign in,
  configure page metadata, write its template, publish) and where things live.
  It is styled as Crombolo in light and dark, and still answers 404.

- **Settings opens on a page of cards** (story 234). The cards are grouped Build,
  Site, Health, History and Other, each saying what the tool is for, in place of
  a row of tabs beside a tree. Every page under Settings is headed by the same
  breadcrumb trail, such as Settings › Health Check or Settings › Structure.
  Structure (content, media and member types, data types, languages)
  and Code (components, stylesheets, scripts) each open their own tree, and no
  other tool shows one. Logs, Extensions, Relations and Webhooks, which were in
  the tree, are cards. A card shows only to someone who can open it, and a
  bundle's Settings dashboard shows under Other. Bookmarked addresses still open,
  and the Welcome tab's address opens the cards. If e-mail isn't set up, a
  banner above the cards says so.
- **Workflows are set up from Settings, and the Workflows section is now
  Approvals** (story 234). The list of workflows and the designer are a
  Workflows card under Build, for administrators. Approvals holds Waiting for me,
  which it opens on, In flight and Decided. User groups keep the section as they
  had it.
- **Approvals shows only when it has something to show** (story 234). The
  section and a page's Workflow tab appear while the site has a workflow or a
  request is open. Saving the first workflow brings them in at once.
- **Deleting a workflow withdraws the requests waiting under it** (story 234),
  whatever its `on-change` says, and the designer names those pages before it
  deletes. A workflow removed by a deploy does the same. Each request's history
  says the workflow was removed. Before, a `keep` workflow's requests stayed
  waiting for an approval that guarded nothing, since a page no workflow covers
  publishes directly.
- **`@latest` in the docs.** The docs now run `bunx @crombolo/cli@latest`, so
  `bunx` fetches the newest CLI rather than one it cached, which makes a site on
  an older crombolo.

## v0.42.1 — 2026-10-31

v0.42.0's pipelines failed to build the back office, so it was never published;
this is it, with:

- **A fresh clone builds the back office.** The build asked git whether the
  pinned commit of the fork of Umbraco's client was present in a way that answers
  yes for any commit ID, so a clone without the fork's branches, as CI's is,
  never fetched them. It now checks for the commit itself.

## v0.42.0 — 2026-10-31

- **The back office is built from Crombolo's fork of Umbraco's client** (story
  235). Crombolo's changes to Umbraco's back office are commits on the fork's
  `umbraco/crombolo` branch, in this repository, instead of patches over
  Umbraco's built code and runtime rewrites of its internals. The plugin now
  reaches the back office only through the extension registry and the fork's
  seams (`umbCromboloHooks`), and a test holds it to that. The back office
  behaves as before. Building it from source needs Node 24 and npm 11 as well
  as Bun; a site needs neither.
- **Sites installed from npm get the back office as built.** The packaged
  back office (`@crombolo/backoffice-dist`) kept the version of the Umbraco
  release it vendors, so npm still served its first build, from 14 October,
  and none of the changes since reached a site installed from npm, such as
  Settings being left out of the section tabs. It now shares crombolo's version
  and ships with every release.
- **Page addresses, Changes, Audit log and Background jobs open again.** Each
  failed in Settings with "provideContext is not a function". Settings gives
  every dashboard a context, which they could not take.
- **Examine Management is now Search indexes**, saying what it manages.
- **The Workflows section opens on the list of workflows** for administrators;
  everyone else still opens on *Waiting for me*.
- **Plain Signal's mammogram article** shows a mammogram with a small cancer
  marked, in place of a photograph of one being taken.

## v0.41.1 — 2026-10-31

v0.41.0's release pipeline failed, so it was never published; this is it, with:

- **Tags keep the spelling of the page that used them first.** Two pages
  spelling a tag differently ("News" and "news") showed whichever the database
  read first, which on Postgres could change from one listing to the next.
- Migration 058 records 0.41.1, the release it ships in.

## v0.41.0 — 2026-10-31

- **The Bundle Editor** (story 233). Creating or editing a bundle in Packages →
  Created opens Crombolo's own editor in place of Umbraco's package builder.
  It holds what the builder did, in four tabs (Content, Types, Code and
  Language), opens and saves the same definitions, and says "bundle"
  throughout. It is what lets a bundle carry more than Umbraco's builder knows.
- **Bundles carry forms, approval workflows and user groups** (story 226). The
  Bundle Editor's Forms, Workflows and User groups tabs pick the site's own. A
  workflow brings the document types it covers and the groups that approve
  it, and a form brings the document type its "save as content" step creates;
  each is ticked, saying what added it, and can be left out with a warning.
  Migration 058 adds where a bundle keeps these picks.

- **Plain Signal, a magazine demo** (story 232). `crombolo init --template
  demo/plain-signal` makes a mock AI magazine for a general reader: sections,
  six articles on real advances with openly licensed photographs, their
  credits and their sources, a site-settings footer, a two-stage approval
  workflow (sub-editors, then editors) with its groups declared in
  `schema/user-groups/`, and a contact form drawn by a React island from the
  Delivery API, with the server's form as its fallback.
- **Dates in seed files** (story 232). An unquoted TOML date, such as
  `publishedOn = 2024-12-05`, was refused by every seed; it is now read, and a
  date picker's value is stored as a save stores it, so a seed exported and
  applied again is unchanged.

- **User groups as files** (story 228). A site declares the user groups its
  code relies on, such as the approvers an approval workflow names, in
  `schema/user-groups/*.toml`: name, icon, sections, permission verbs and
  languages, synced at every boot. Start nodes, per-page permissions and members
  stay each environment's, set in Users. In development the Users section writes
  a change back to the file; elsewhere the file's fields are read-only there.
  Bundles and site files carry the groups with the rest of `schema/`.

- **No visitor waits out a rebuild** (story 230). A visitor whose request
  meets a rebuild of the published cache waits at most 50 ms for it, then is
  answered from the version before; an editor's own change still waits for
  the rebuild that holds it. At 25,000 pages the slowest render through a
  burst of publishes is now about 55 ms, down from over a second. The
  benchmark gains a 1,000 ms budget for the slowest render.

**Upgrading:** migration 058 adds a column to `bundle`, run by `crombolo
upgrade` or at the next start.

## v0.40.0 — 2026-10-31

- **Server actions** (story 219). A form, or an island, calls a function on
  the server directly, as Next.js's `'use server'` does. List a module of them
  in `crombolo.config.ts` (`actions: { profile }`); `<form
  action={profile.save}>` then posts to it without JavaScript and returns to the
  page, where `actionState(profile.save)` reads how it went. An island given an
  action as a prop calls it from the browser and gets a `Result` back, and it
  works with React 19's `<form action>` and `useActionState`. Posts go through
  route handlers' checks: CSRF, the rate limit and the time limit. Views import
  actions as `#actions/…`; new sites get the mapping in `package.json`, and an
  existing site adds `"imports": { "#actions/*": "./actions/*" }` to use them.
  The Harbourstone demo's bottlings gain a "Remind me" form.

- **Translations and site settings reach the app** (story 058). The Delivery
  API answers `GET dictionary`, every dictionary item in the request's culture
  as key to text, with the same language fallback as `dictionary()`, and
  `?keys=` to narrow it. A content type marked `site-settings = true` is a
  site's settings: its page, directly below the site's root, has no address,
  is read by templates as `settings` and by apps from `GET settings`, and is
  left out of navigation, menus, the sitemap and search. A status check names a
  second settings page under one root, or one deeper in the tree.
  `@crombolo/delivery-client` and the Next.js client have `dictionary()` and
  `settings()`. The Harbourstone demos' footers now come from a settings page.
  Migration 057 adds the flag.

## v0.39.1 — 2026-10-31

- **Publishing many pages at once is faster** (story 175). Each publish waits
  for the published cache to rebuild, and changes made while it rebuilt each
  started a rebuild of their own, competing with the rest. They now share one
  rebuild after the one running, so 1,000 publishes through the API on a
  25,000-page site take about half as long. Nothing to do but upgrade.

## v0.39.0 — 2026-10-31

- **A route handler's signal ends once it has answered** (story 224). A route
  whose code listened to `signal` and never stopped kept every request in
  memory for good, about 5 KB each. The signal is now aborted once the answer
  has been sent, its body read to the end, failed or cancelled, so a streamed
  body still reads from it to its last chunk. Work a handler leaves running
  after it answers, still listening to the signal, is now stopped then.

- **Bundles in the site's code are approved, and an administrator can disable
  one** (story 225). Wiring a bundle in `crombolo.config.ts` now approves it:
  it runs from its first boot, and the boot records what it may do as approved
  by the site's code, in the audit log too. In Packages → Installed,
  **Disable** turns a bundle off (its pages answer 503, its jobs wait, its
  screens are hidden) and **Enable** turns it back on; a disabled bundle stays
  off through updates until it is enabled. A bundle still declares its
  permissions and is still held to them. Migration 056 records who disabled a
  bundle.

  **Upgrade:** a bundle waiting for approval runs once you upgrade. A bundle
  whose approval you withdrew in 0.38 runs too: disable it in Packages →
  Installed if it should stay off. `crombolo bundle grant` is gone; remove it
  from any pipeline.

- **A worker from the host entry** (story 223). `createWorker`, `WorkerHandle`
  and `WorkerHealth` are exported from `@crombolo/crombolo/host`, so a host
  that boots its nodes itself can boot a worker without reaching into
  `@crombolo/server`. Nothing changes for a site.

## v0.38.1 — 2026-10-30

v0.38.0 was tagged but never published: its release checks failed. This is
v0.38.0 with those fixed, and nothing else changed for a site.

- The browser test of a picked image expects the `rnd` cache buster crop URLs
  carry since story 199.
- The release's Small benchmark, and the weekly Large one, name the benchmark
  as a path, so it runs; a failed Large run now fails its workflow.
- Migrations 054 and 055 record v0.38.1, the release they reach sites in.

## v0.38.0 — 2026-10-30

- **A node that runs only the background jobs** (story 223). Set
  `CROMBOLO_ROLE=worker` on a node that should run only the jobs:
  - scheduled publishing, webhooks, form e-mails, notifications, search
    indexing, and the site's and its bundles' own jobs;
  - it answers `/health` and nothing else, so a long import never competes with
    editors or visitors;
  - set `CROMBOLO_JOBS=off` on the `api` node to leave its jobs to the worker.
    The `api` node still queues work and wakes the worker at once, so webhooks
    and search follow a save as quickly as before;
  - if no worker has been running for five minutes, the `api` node says so in
    `/health` and on Settings → Background jobs, and keeps working.

  A worker needs Postgres and never migrates. A single-process site, and
  `api` plus `web` without a worker, are unchanged.

  **Upgrade:** nothing to do unless you add a worker; docs/operations.md,
  "A worker for the jobs", shows the topology.

- **Page renders no longer leak memory** (found by story 175's benchmark).
  Every page render was kept in memory for good, so a busy site grew until it
  ran out; a site under steady traffic now stays level. Nothing to do but
  upgrade.

- **Pages keep serving while the published cache rebuilds** (story 175). A
  publish rebuilds the cache; a visitor arriving meanwhile used to wait for the
  whole rebuild, about 0.6 s at 25,000 pages. They are now served the previous
  version until it finishes, and the request that made the change answers only
  once its rebuild is done, so the editor sees it at once. The release now
  measures 1,000- and 25,000-page sites on both engines, and a weekly run
  measures 100,000; docs/performance.md lists the supported workloads and
  what they need.

- **Rich text as JSON** (story 216). The Delivery API answers every rich-text
  value as a tree of elements, Umbraco's `RichTextOutputAsJson` form, so an app
  renders each tag with its own component and needs no HTML parser. Links to
  pages carry their route, links to media and images their media URL, and
  blocks their place in the text. `@crombolo/delivery-client` types the tree
  (`RichTextValue`) and adds `walkRichText` and `decodeEntities`;
  `crombolo generate --delivery` types rich-text properties as
  `RichTextValue | null`. In a Next.js front end, `<RichText>` renders the tree
  and takes `components` per tag and `blocks` per element type.

  **Upgrade:** the `{ markup, blocks }` form is gone, with no setting to bring
  it back. A Delivery API client that reads `markup`, including one written for
  Umbraco's default output, must read the tree instead. In a Next.js front end,
  replace `ApiRichText` with `RichTextValue`; `<RichText value={…}>` keeps
  working. Sites that render with crombolo's own templates are unaffected.

- **Live reload and a better error page in development** (story 214).
  - **Open pages reload** when you save a component (on disk or in the back
    office's template editor), change the schema, publish, unpublish or delete
    content, or the server restarts.
  - **A template error** shows the code around the failing line and the
    components that were rendering, as well as the message and stack.
  - **Type errors** are checked in the background after each save. They're
    printed in the terminal and shown in a banner on open pages, and never
    stop a page rendering.
  - **Next.js front ends** get `<CromboloLiveReload />`, which refreshes the
    page when content or the schema changes. The `next` template includes it.
  - `CROMBOLO_LIVE_RELOAD` turns it on or off. It is on in development, and
    off in production and under `bun test`.

- **One way of building SQL** (story 221). crombolo's queries are now built
  with Kysely, a typed query builder, in place of hand-written SQL strings, and
  checked against the types of its tables on SQLite and Postgres both. Nothing
  changes for a site or its editors: no migration, no setting, and the same
  behaviour on both databases. `crombolo upgrade --plan` shows a bundle's
  table changes in lower-case SQL.

- **Background jobs** (story 187). The site and its bundles queue work that
  does not fit in a request, such as an import or a nightly export, and run it
  on a schedule. The site lists job modules in its config (`jobs`) and queues
  one with `site().jobs.enqueue(…)`; a bundle declares `jobs` and uses
  `context.bundle.jobs`. Schedules are cron expressions in a timezone, and
  exactly one server runs each. A failed job is tried again a few times, then
  waits in **Settings → Background jobs**, where it can be run again. Migration
  055 adds the queue.

- **Bundles ask for permissions** (story 222). A bundle's package now lists
  what it may do with the site, such as reading redirects or adding media for a
  signed-in member, and an administrator approves all of it before the bundle
  runs: in the install panel, or with **Approve and turn on** on its card in
  Packages → Installed, and withdrawn there. Until then the bundle is off: its
  routes say it is waiting, its events wait, and its screens are hidden. A new
  version that asks for more is off until that is approved. Each environment
  keeps its own approvals, and `crombolo bundle grant <id>` approves one from a
  pipeline. Migration 054 adds the table they are kept in.
  - **Upgrade note: approve your bundles.** After upgrading, every wired bundle
    with a server half is off until it is approved, Simple Redirects and
    Microsoft Entra included. Approve each in Packages → Installed, or run
    `crombolo bundle grant <id>` on each environment.
  - **Upgrade note for bundle authors: schema 3.** A server half declares
    `"crombolo": { "schemaVersion": 3, "permissions": [...] }`, with `[]` for one
    that needs nothing; a package written for schema 2 is refused. Using `media`
    needs `member.delegate` as well as `media.read` or `media.write`.
    `docs/bundles.md`, "Permissions", lists them.

- **Crop URLs with Umbraco's options** (story 199). `cropUrl()` takes the
  options of Umbraco's `GetCropUrl` as one object: a named crop at another
  size, `quality`, `anchor`, `preferFocalPoint`, `useCropDimensions`, `ratio`,
  `cacheBuster` and `furtherOptions`, as well as the size, mode and format it
  took before. `cropUrl('hero')` works as it did. Image URLs now carry a cache
  buster (`rnd`) from the image's last change, so a replaced image is fetched
  afresh by browsers and CDNs; `cacheBuster: false` turns it off. The image
  route reads `ranchor`, and serves `format=avif` as AVIF where the server can
  encode it and as WebP where it cannot.

- **Tables of the site's own** (story 189). A site declares tables in its
  config with `defineSiteTables`, migrated with crombolo's, and queries them
  through named queries: modules listed in `queries`, called from pages and
  routes as `site().queries.<module>.<name>(…)`. Queries are written with
  Kysely, so the same code runs on SQLite and Postgres, with joins, grouping
  and aggregates. The builder gains decimals, foreign keys between a site's or
  bundle's own tables, unique columns, and descending and partial indexes, and
  a site's step may be SQL. On Postgres each owner's tables are in a schema of
  their own under a role made for this database; on SQLite, in a file beside
  crombolo's. Backups copy them; `crombolo export --with-site-data` carries
  them sealed in a whole-site file, an import writes them back, and a pull
  carries them. `database.anonymise` (and `crombolo.anonymise` in a bundle's
  `package.json`) says what an anonymised copy may keep; any other table
  arrives empty.
  - **Upgrade note: bundle tables move.** A bundle's tables are no longer
    `bundle_<id>__<table>` tables in crombolo's schema behind the `tables`
    capability. They are made afresh in the bundle's own schema or file, and a
    bundle's handlers use `context.bundle.database`, a Kysely handle; the
    `tables` capability, `BundleTablesCapability`, `TableHandle`, `Where` and
    `site().sql` are gone. Data in old `bundle_` tables is not moved: copy what
    you need, then drop them.
  - **Upgrade note: database roles.** On Postgres the CMS's database user needs
    `CREATEROLE` and `CREATE` on the database for a site or bundle with tables,
    or the first boot prints the SQL for an operator to run once.

## v0.37.0 — 2026-10-29

- **Pages with the site's own logic, the Next.js way** (story 206). A template
  can read the request and end the page early, with the App Router's names:
  - `@crombolo/crombolo/navigation`: `redirect` (307), `permanentRedirect`,
    `notFound`, `forbidden`, `unauthorized` and `rethrow`, plus `foundAt` (302),
    `movedPermanentlyTo`, `seeOther`, `badRequest`, `gone` and
    `unprocessableContent`. Each throws from any depth and the page answers its
    status. Unsafe redirect targets are refused.
  - `@crombolo/crombolo/headers`: `cookies()` and `headers()`. Pages get
    `searchParams` as a promise.
  - `@crombolo/crombolo/server`: `site()`, the site's services as the visitor,
    returning a `Result` that ends with `unwrap()`. `site().media` answers only
    what the visitor may read.
  - **Status pages**: `pages: { notFound, unauthorized, error }` in
    `crombolo.config.ts` name pages by path, rendered with the status at the
    address asked for and told what happened through `usePage().outcome`. Any
    other case shows a generic page.
  - **Caching is inferred**: a page that reads the request is sent
    `private, no-store`. `export const dynamic` and `revalidate` override that.
  - `generateMetadata` feeds `<SeoHead>`, and a template may be a folder with a
    `page.tsx` (`crombolo components new --folder`).
  - In preview, a page that redirects shows the editor a notice instead.

- **A Next.js front end** (story 208).
  - **`crombolo init --template next`** scaffolds an empty site with a Next.js
    App Router app in `web/`, already wired for preview, revalidation and member
    sign-in. `--next` adds the same app to any template. `bun run dev` starts the
    CMS and the app together.
  - **`@crombolo/next-integration`** reads the site:
    - `page()` returns a `Result`, and `resolvePage()` ends it with Next's own
      `redirect` or `notFound`;
    - `metadata()` gives Next's `Metadata`;
    - answers are cached by tag on Next.js 16, or under one site tag on 15;
    - pages rendered per request revalidate with `If-None-Match`;
    - it handles Draft Mode, members' sessions (sealed and refreshed),
      protected media, an image loader, `<RichText>`, and block lists and grids.
  - **The proxy** answers CMS redirects with their own status, misses with a
    real 404, and sends visitors to sign in for members-only pages.
  - **`demo/harbourstone-next`** is Harbourstone on Next.js, with a whisky
    comparison page. Visitors choose up to four bottlings, side by side, and
    the selection is kept in the link.
  - **A webhook file can set `payload = "crombolo"`** to be sent the item's
    content type and its ancestors. They are captured with the change, so a
    delete still says where the page was.
  - **The Delivery API's route lookup** names the page `pages.notFound` gives.
  - **The delivery client** gained preview, `seo`, sitemap, forms, answer keys
    and tags, and conditional requests.
  - **CI** builds and runs a scaffolded app on Next.js 15 and 16
    (`bun run smoke:next`).

- **Interactive islands** (story 209).
  - **A component whose first line is `'use client'` runs in the browser,** as
    in Next.js. A template uses it like any other. Its props travel as JSON,
    its `children` are rendered on the server and passed to it, and `load`
    and `fallback` say when it mounts and what shows until then.
  - **The browser code is built with each generation of views** and served
    for good, so a page and its islands always match.
  - **`<Island name>`** mounts a Vue, Lit or plain module's
    `mount(element, props)`.
  - **`islands.manifest`** serves a site's own Vite build instead.
  - **A client component importing server code** is refused, naming both
    files.
  - **No inline script:** a strict `script-src 'self'` policy works, and pages
    stay cacheable.
  - **The TSX `demo/harbourstone`** gains the whisky comparison page as an
    island, the same page harbourstone-next draws in Next.js.

- **Middleware** (story 210).
  - **A site lists its middleware in `crombolo.config.ts`** by stage:
    - `request` runs before redirects and content finding;
    - `route` runs once the page is found;
    - `page` runs after public access.

    Each stage is an onion: answer outright, change the request (headers and
    cookies reach the page), rewrite to another of the site's pages, or change
    the answer.
  - **Public access is always checked** on the page that finally renders.
  - **The contract is published** in the new `@crombolo/common`, so a package
    or a server bundle can offer middleware. Only the config adds it to the
    chain.
  - **Matchers** take Next.js's syntax, and `fromNextMiddleware` brings an
    existing Next.js middleware in as one link.
  - **Caching and limits:** reading or setting cookies keeps the answer
    private. The whole chain has one time limit,
    `CROMBOLO_MIDDLEWARE_TIMEOUT_MS`, which doesn't count the page's
    rendering.
- **Route handlers** (story 211).
  - **A site lists its own endpoints in `crombolo.config.ts`**:
    `routes: [route('/api/records/:species', { GET, POST }, options)]`, from
    `@crombolo/crombolo/routes`. A route answers at its path ahead of content
    finding. When it hides a published page, the new "Routes and pages" status
    check says so.
  - **A handler** gets the request and a context: `params`, `cookies`,
    `setCookie`, `site()`, `member()` and an abort `signal`. It returns a
    `Response`, or a `Result`: the value is sent as JSON, and an outcome
    answers its status. Errors are problem+json, or the status page for a
    browser. A 500 carries a reference that the log line shares too.
  - **Safe by default:**
    - answers are `private, no-store` unless a read sets its own caching;
    - a member's cookie-authenticated write must come from the site itself,
      or carry the anti-forgery token;
    - every route has a flood limit of 2000 requests a minute per caller
      (`CROMBOLO_ROUTE_RATE_LIMIT_PER_MINUTE`);
    - a handler has 10 seconds (`CROMBOLO_ROUTE_TIMEOUT_MS`).

    Per route: `members`, `csrf`, `rateLimit` and `cors`.
  - **`fromRouteModule`** takes a Next.js `route.ts` as it is.
  - **A server bundle's routes are route handlers too.** Its site routes
    answer at the paths it declares, wherever the site lists the bundle, and
    its back-office routes stay under the back office with
    `audience: 'backoffice'`. `simple-redirects` and `entra` have moved over.
- **`@crombolo/common`** holds the contracts outside code is written against:
  `Result` and `Outcome` (from 206), the middleware contract and the route
  contract.
  `@crombolo/next-integration` now uses it rather than a copy. The same names
  come from the same entry points as before.

### Upgrade notes

- **Bundles with a server half must be updated** (story 211, no
  compatibility layer).
  - **Removed:** the old route objects (`ServerBundleRoute`, `audience:
    'member' | 'public'`, `BundleRequest` and their kin), and the site
    routes under `/crombolo/bundle/<id>/`.
  - **What a bundle changes:** it declares its routes with `route()` and adds
    `"schemaVersion": 2` to its package's `crombolo` field.
  - **Refused until then:** a server bundle without it, at install and at
    boot.
  - **The steps:** `docs/bundles.md`, "Routes". Browser code that called
    `/crombolo/bundle/<id>/…` calls the route's new path.
- **A site that uses islands installs `react` and `react-dom`.** Crombolo
  depends on neither, and a site without islands needs neither.
- **A template error now answers an HTML error page**, not plain text. It shows
  a reference that the log line carries too. `CROMBOLO_SHOW_ERROR_DETAILS`
  (`errors.showDetails`) adds the message, file and line, and stack. It is on
  when `NODE_ENV` is not `production`, as the old development text was.
- **A page rendered for a signed-in member** is still never cached. A template
  that exports `dynamic = 'force-static'` is the exception: it renders without
  the member, so it can be shared.
- **`pages.notFound` wins over Settings → Search & sharing's not-found page**
  when set. A site that sets neither keeps the plain `Not Found`.

## v0.36.2 — 2026-10-29

- v0.36.1 was tagged but never published: the server-bundle routes tests reset
  the Postgres database while the previous test's site was still running,
  which could deadlock. Each site now closes before the next starts, as the
  import tests do (story 200). No change to the CMS itself.

## v0.36.1 — 2026-10-29

- v0.36.0 was tagged but never published: the browser test for media Public
  Access (story 205) opened the item's actions menu before it was ready. It
  now retries opening it, and names its member group and member uniquely so a
  retry can run. No change to the CMS itself.

## v0.36.0 — 2026-10-29

- **Media permissions are a Public Access section that inherits** (stories
  203–205). A media folder or item's **Permissions** dialog holds **Public
  Access** with two toggles. Read is **Enabled** (the default: anyone with the
  link), **Disabled** (back-office users only) or **Custom**. Write is **No
  Public Access** or **Custom**. Public write is never allowed.
  - **Custom names member groups, individual members, or both**, separately
    for reading and writing. A member in a chosen group or chosen by name
    gets in.
  - **Inherit parent permissions** is ticked on a child file or folder unless
    it has settings of its own. It follows the nearest folder above that has
    settings, or the defaults when none has. Unticking it starts the item's
    own settings from what it inherited. A root item has no checkbox.
  - **Inheritance is live.** New files and folders follow their folder, so a
    change to a folder applies straight away to everything below that
    inherits. Before, a new file was given a copy of the folder's settings
    when it was added.
  - The line above the section, and the media workspace's info panel, say
    where the settings come from and who they let in.
  - Serving, crops, the Delivery API's media lists and items, member writes
    through server bundles, caching and content bundles all apply the same
    grants. A bundle carries individual grants by member key, without needing
    the members in it; a member who is absent gains no access.

  **Upgrade notes.** Existing settings are kept. Files given a copy of their
  folder's settings by an earlier release show as overrides, with
  **Inherit parent permissions** unticked: tick it to have them follow the
  folder. An "all signed-in members" read and a folder's "only the member who
  added it" setting for new uploads keep working, though the dialog no longer
  offers them. `docs/rendering.md`, "Protected media".

  **Migration:** 053 `AddMediaMemberGrants` (expand): `media_access_member`,
  one row per rule and member with separate read and write flags.

- **A page's form picker shows its form and its fields** (story 202). The
  dropdown was empty even with a form saved. It now lists the forms and shows
  the saved one, and **View form fields** expands the form's pages, groups,
  fields, required markers, help and choices without changing it. An
  unavailable saved form stays visible until cleared. `docs/forms.md`.
- **`crombolo init` needs an empty directory.** It scaffolds either a plain
  site or one from `--template`, once. In a directory that is not empty (a
  `.git` folder aside) it now fails with exit code 8, rather than skipping the
  files already there and leaving a template half-applied. `--force`
  scaffolds anyway, overwriting them. Its JSON output no longer has
  `existing`.
- The release's Postgres load tests and benchmarks run as three parallel jobs
  (story 201), so publishing waits for the slowest rather than all three in
  turn.

## v0.35.2 — 2026-10-28

- The bundle import tests finish the source site's background work before
  resetting the database for the target (story 200), which could deadlock on
  Postgres and had failed a release run. No change to the CMS itself.

## v0.35.1 — 2026-10-28

- v0.35.0 was tagged but never published: the browser suite's own test page
  read a media picker without awaiting it (story 197). It now awaits it.
- **Security fixes.**
  - `crombolo seed export` no longer writes outside `seed/`. A media folder
    named `.` or `..` was written as that path segment, so an editor could
    have a file written anywhere the operator's account can write. Such a
    folder is now exported as `item`, and every write is checked to stay
    under `seed/`.
  - A member deleting or moving a media folder through a server bundle now
    needs write permission on everything in it (story 198). Before, write
    permission on the folder alone took every other member's files to the
    recycle bin with it.
  - `crombolo bundle check` and `checkBundleCode` no longer run the bundle's
    `crombolo.config.ts`. They check the packages it declares instead, and
    report the server bundles those carry as `serverBundles` in place of
    `wired`. The wiring is checked when the host first starts the code.
- **`bundle check` is only the code check.** It had also been an alias of
  `content check`, which the code check hid. Use `content check` for a
  bundle's content.

### Upgrade notes

- A host that read `wired` from `bundle check` or `checkBundleCode` reads
  `serverBundles`, and starts the installed code once before serving from it
  to catch wiring problems.

## v0.35.0 — 2026-10-28

- **A server bundle can manage media as the signed-in member** (story 198).
  A bundle asks for the new `media` capability and declares the folders it
  uses by path, `media: { folders, types?, maxBytes }`. It creates, reads,
  changes and deletes media items as that member, under the media permissions,
  or as the user on a back-office route; a public route may not use it.
  - **A declared folder that does not exist refuses the boot**, naming the
    bundle and the path. The back office shows which bundle uses a folder and
    asks before renaming, moving or deleting it or a folder above it.
  - **The member is recorded as the file's creator**, the folder's defaults
    are stamped on it, and the audit log names the member and the bundle.
  - **What members may upload is set per folder**, in the Permissions panel:
    "File types members may upload here", ticked from a list, and an optional
    largest size. Nothing is accepted that is not ticked. A file is recognised
    by its first bytes, and its extension must agree.
  - **A member's image is stored upright and without its metadata**: no
    location, camera or time is ever served. What it said is handed to the
    bundle instead. An image that cannot be prepared on the server is
    refused.
  - Back-office uploads are unchanged.

  `docs/bundles.md`, Part 3, "Media as the member"; `docs/rendering.md`,
  "What members may upload".

  **Migration:** 052 `AddMediaMemberUploads` (expand): `member_types` and
  `member_max_bytes` on `media_access`.

- **A server bundle can serve members and visitors** (story 186). A route
  declares an `audience`: `'backoffice'` (the default, so every existing route
  is unchanged), `'member'`, `{ member: { groups } }` or `'public'`. Member
  and public routes answer at `/crombolo/bundle/<id>/…` on `all` and `web`
  nodes, never on `api` nodes.
  - **The member** is the one the site's cookie signs in, or a Delivery API
    member token names. The handler gets them as a frozen `BundleMember`:
    key, name, username, e-mail and groups. A visitor gets 401, and a member
    outside the route's groups 403.
  - **A cookie-driven write needs an anti-forgery token.** Put
    `<AntiforgeryMeta />` in the layout and load `/crombolo/bundle.js`, whose
    `crombolo.fetch` sends it. A request with a member token needs none.
  - **Rate limits** per route, `rateLimit: { max, perSeconds, by }`, by member
    or by caller, answering 429 with `retry-after`. Each server counts on its
    own, so behind N servers a route allows up to N times its limit.
  - **Other origins** on the Delivery API's allow-list get CORS headers.
  - **Every handler gets `caller`**, saying who the host resolved the request
    to.
  - A route group that does not exist is reported at boot as a warning.

  `docs/bundles.md`, Part 3, "Routes for members and visitors".

- **Media cached apart from pages** (story 197). A media library can grow to
  millions of items without every server holding it, and an upload no longer
  makes a server rebuild its pages:
  - **The page snapshot no longer holds media.** Its memory and build time no
    longer grow with the library.
  - **A media cache** holds the items used most recently, within a memory
    budget: `CROMBOLO_MEDIA_CACHE_MB` (`mediaCacheMegabytes`), 64 by default.
    It fills from indexed lookups by key and by file address.
  - **A media change drops only what it touched**, on every server: the item,
    and what is below it when it moved. It no longer rebuilds the pages, and a
    page change no longer drops media. A server that missed changes empties
    its media cache and refills it as items are asked for.
  - **`/media/…`** finds its item through the file address index, with no map
    over all media.
  - **The Delivery API's media endpoints** page in the database, in the same
    order and with the same documents as before.
  - **`crombolo media import`** tells the servers about the items it made a
    batch at a time.
  - **Adding to a large folder** no longer reads every item already in it to
    find the new one's place.

  **Migration:** 051 `AddMediaPagingIndexes` (expand): an index on `node`
  for a folder's children in order, and one on `cache_instruction.checkpoint`.

  **Upgrade notes — views must await media.** This release breaks views, as
  story 173's promise says a minor must not without a deprecation first.
  Keeping media synchronous for one more minor would have meant keeping every
  media item in every server's memory for that minor, which is what this
  release fixes. Each accessor that can resolve media now returns a promise:

  | Accessor | Now | The change to make |
  | --- | --- | --- |
  | `model.media(alias)` | `Promise<MediaWithCrops[]>` | `const [hero] = await model.media('hero')` |
  | `model.value(alias)` for a Media Picker | a promise of the pick, the picks or null | `await model.value('hero')` |
  | `model.value(alias)` for a Multinode Treepicker | `Promise<Array<PublishedContent \| PublishedMedia>>` | `await model.value('related')` |
  | `model.value(alias)` for a Multi URL Picker | `Promise<Link[]>` | `await model.value('links')` |
  | `model.html(alias)` | `RawHtml`, or a promise of it when the text links to media | none: `{model.html('body')}` renders either |
  | `model.value(alias)` for rich text | the markup, or a promise of it | write rich text with `html()` |
  | `model.text(alias)` for rich text | links to media are `#` | write rich text with `html()` |
  | `effectiveMeta(…)`, `<SeoHead>` | promises | `await effectiveMeta(…)`; `<SeoHead>` needs nothing |

  - A component that awaits one is declared `async`:
    `export default async function Home({ model }: PageProps)`. JSX renders
    async components as any other.
  - Elements have the same, a block's `content.media('image')` among them.
  - `<div setInnerHTML={{ __html: model.text('body'), dangerously: true }} />`
    still renders, but a link to media in the text is `#`: write
    `<div>{model.html('body')}</div>`.
  - `crombolo components check` reports each `media()` used without `await`,
    with its line and the change to make; with `typescript` installed, the
    compiler reports the rest.
  - `crombolo generate` now types media pickers, tree pickers, link pickers
    and rich text as promises. Run it again.
  - `menu()`, `text()` and every other editor's value are unchanged.
    `MediaWithCrops` and `PublishedMedia` are exported as types.
  - Every view in this repository's sites and the `basic` template is updated.

- **Media only the right people can read** (story 196). A media folder or item
  has **Permissions** in the back office:
  - **Who can see and change it,** by member group. A folder's permissions
    cover everything below it, and a nearer folder or item can set its own:
    stricter, looser, or open to anyone again.
  - **What files added to a folder later get:** who can see them (anyone with
    the link, the folder's groups, or only the member who added the file) and
    who can change them. Each new file keeps what it was given, and its own
    setting can be changed.
  - **The member who added a file** is recorded with it.
  - **A "Protected" badge** in the media workspace.

  Serving follows them:
  - A protected file, and its crops, go only to someone allowed to read it:
    a member of its groups (by the site's cookie or a Delivery API member
    token), or an editor with the Media section within their start nodes.
    They are streamed with `Cache-Control: private, no-store`, and never sent
    to a store's public address. Anyone else gets 404.
  - A `/media/` address that no media item, page upload field or user's avatar
    owns now answers 404.
  - The Delivery API leaves protected media out of its lists, and its item
    answers 401 or 403. A page's media picker keeps only the item's id and
    name for someone who cannot read it.
  - The permissions travel with content transfer and whole-site files.

  **Migration:** 050 `AddMediaAccess` (expand): `media_access`,
  `media_access_rule` and `node_file`, and `file_url`, `creator_member_key`,
  `read_policy` and `write_policy` on `content`. Existing media items get their
  `file_url`, and pages their uploads, as it runs.

  **Upgrade notes:**
  - A file in the media store that no media item or page upload names is no
    longer served. One placed there by hand needs a media item.
  - A file in the recycle bin is now served only to back-office users.
  - A file a visitor uploaded through a form is no longer served at its
    address. A workflow that attaches uploads still attaches it.
  - A CDN or public bucket in front of the media store serves everything it
    holds to anyone: keep protected files out of it (`docs/rendering.md`,
    "Protected media"). The server warns at boot when a store has a public
    address.

- **A bundle's media files are listed in `media.json`, and left out unless
  asked** (story 195). Bundle format 5:
  - **The list.** Every media file the content names is listed in `media.json`
    at the package root, which the integrity hash covers. A carried file has
    the URI `bundle://<bundle id>/media/<key>`.
  - **The bytes** sit under `media/`, where they sat under `blobs/`.
  - **What is refused.** A file under `media/` that `media.json` does not
    list, and a URI pointing outside the bundle.
  - **The option.** Every command that writes a bundle leaves media out unless
    given `--with-media`: `bundle build`, `content export` (with
    `--include-content`) and `export`. The back office's created-package
    download offers "Include media files", unticked.

  **Upgrade notes:**
  - `export` no longer includes media by default: pass `--with-media`.
  - `--with-blobs` and `--no-media` still work for this minor, deprecated.
  - A bundle written before this release is refused with a message saying to
    rebuild it.
  - `pull` and `push` are unchanged.

## v0.34.0 — 2026-10-28

- **A supported API, with a compatibility promise** (story 173). `@crombolo/crombolo`
  is now the one supported package, split by audience:
  - `@crombolo/crombolo` for a site;
  - `@crombolo/crombolo/bundle` for a server bundle's author;
  - `@crombolo/crombolo/host` for whoever runs sites, including the upgrade,
    import and export operations that came from `@crombolo/cli`.

  A patch never breaks it, and a minor does so only after one minor of
  deprecation. Every other `@crombolo/*` package is internal and says so in
  its README. A committed snapshot of every exported name, and a test of who
  imports what, hold the boundary. `docs/api.md`.

  **Upgrade notes:** nothing breaks in this release.
  - The bundle and host names that sat at the root still work there,
    deprecated, through 0.34. Their new homes are listed in `docs/api.md`,
    "Moving to the entry points".
  - A bundle that imported types from `@crombolo/server` imports them from
    `@crombolo/crombolo/bundle`.
  - A host that imported from `@crombolo/cli` imports from
    `@crombolo/crombolo/host`.
  - `@crombolo/simple-redirects` and `@crombolo/entra` no longer depend on
    `@crombolo/server`. Their peer on `@crombolo/crombolo` is all they need.

- **Installing a bundle that runs code on the server takes an explicit yes**
  (story 194). On the Marketplace:
  - a bundle with server code is tagged "Runs code on the server", in warning
    colour;
  - installing one opens a panel in its card that says what the code can reach
    and names the publisher;
  - the install button stays disabled until "I trust this publisher with the
    site's server" is ticked.

  The server enforces it, and every install is safer:
  - Without the yes the install is refused, and a version that turns out to
    have server code is removed again.
  - Only bundles are installed: a package that is not one, or one whose
    contents the registry cannot confirm, is refused.
  - Installs run with `--ignore-scripts`.
  - Each install and uninstall is recorded once in the audit log, naming the
    package and whether server code was accepted.

  **Upgrade notes:** a script that calls `POST …/bundles/install` for a bundle
  with server code sends `"acceptServerCode": true`. A call for a package that
  is not a bundle is now refused, where before it was installed.

## v0.33.1 — 2026-10-28

- **Bundles say which layout they are in.** 0.33.0 moved `bundle.json` to the
  package root without raising the bundle format, so an old and a new bundle
  carried the same version numbers. Every bundle is now written as format 4,
  whatever it carries. A bundle older than 0.33.1, whether at format 1, 2 or 3
  or with `"content"` naming a folder, is refused with a message saying to
  rebuild it with the command that made it. Before, it got an error about a
  missing `bundle.json` (story 193).

  **Upgrade notes:** rebuild any bundle written by 0.33.0 or earlier.

## v0.33.0 — 2026-10-28

- **One manifest for the whole bundle** (story 193). A bundle package now has
  `bundle.json` at its root, beside `package.json`, and everything it carries
  beside them: nodes, media, sealed values, people, the sections, and a site's
  code. One integrity hash in `bundle.json` covers all of it. Code is a
  section like `schema/`, listed under `carries.code`, so the second hash in
  `crombolo.code` that 0.32.0 wrote is gone. `crombolo.content` is now `true`
  rather than a folder name, and `files` lists what the bundle carries.

  **Upgrade notes:** a bundle written before this release, with its payload in
  `content/`, is not read. Rebuild it with the command that made it
  (`bundle build`, `content export`, `export`, or a created package's
  download). A bundle you publish yourself changes `"content": "content"` to
  `"content": true`, and moves `content/*` to the package root.
- **v0.32.0 was tagged and not published.** Its Release run failed on the
  concurrency load test. The cause was in the test, not the CMS: a save raced
  a permanent delete and was refused for naming no revision rather than for
  the missing page. Everything in v0.32.0 ships in this release.

## v0.32.0 — 2026-10-28

- **A site's bundle can carry its code** (story 192):
  - **Building it.** `crombolo bundle build` packs the files the site's
    `package.json` names in `crombolo.code`, or that `--code` names, under
    `code/`, with `package.json`, `bun.lock` and `crombolo.config.ts`. A hash
    of its own covers them. Secrets, databases, `node_modules` and the
    folders the bundle already carries are never packed.
  - **Checking it.** `crombolo bundle check <bundle>` installs the code from
    its lockfile with no install scripts and reads its config in a process
    with an empty environment. It lists every problem with the server bundles
    the config wires, by the rules the boot applies.
  - **Installing it.** `crombolo bundle install-code <bundle> <dir>` installs
    the code where a host starts it.
  - **Importing it.** `content import` and `start --bundle` leave the code
    alone, and say the bundle carries some.
  - **For hosts.** Both are exported as `checkBundleCode` and
    `installBundleCode` from `@crombolo/crombolo`.
- **A new site lists `@crombolo/*` as peers.** `crombolo init` writes
  `@crombolo/crombolo`, and any `@crombolo` server bundle a template wires,
  under `peerDependencies`, so a host that runs the site provides the CMS.
  `bun install` still installs peers, so nothing changes locally. Bundle
  discovery and the Marketplace read peers as well as dependencies.

  **Upgrade notes:** an existing site keeps working as it is. A site whose
  bundle will carry its code moves its `@crombolo/*` entries from
  `dependencies` to `peerDependencies`, which `bundle check` asks for.

- **A site's `server.ts` boots with its own `crombolo.config.ts`.** The
  `server.ts` that `crombolo init` wrote called `crombolo()` without the
  config, so `bun run dev`, and any host that runs `server.ts`, started the
  site without its name, its server bundles or anything else the config set.
  `crombolo start` was unaffected: it reads the config itself.

  **Upgrade notes:** an existing site fixes its `server.ts` by hand:

  ```ts
  import { crombolo } from '@crombolo/crombolo'
  import config from './crombolo.config.ts'

  export default await crombolo(config)
  ```

## v0.31.0 — 2026-10-27

- **An apostrophe in a site's name no longer splits its package name.**
  `crombolo init --name "Harbour's Edge"` names the package
  `harbours-edge`, not `harbour-s-edge`.

## v0.30.3 — 2026-10-27

- **A new site type-checks out of the box.** `crombolo init` now adds
  `@types/bun` to the site's `devDependencies`, which its `tsconfig.json`
  already named. Before, `crombolo components check` on a freshly scaffolded
  site failed with `TS2688: Cannot find type definition file for 'bun'`. An
  existing site fixes it with `bun add -d @types/bun`.
- **The docs scaffold a site with `bunx @crombolo/cli init`.** `bunx crombolo
  init` named an npm package that does not exist. Inside a site, after `bun
  install`, `bunx crombolo` still runs the installed command line.

## v0.30.2 — 2026-10-25

- **A stopping server waits for a background job already running** before it
  closes its database. Before, a job such as a search-indexing pass could be
  left holding row locks, which deadlocked the next thing to use the database.
  A Postgres CI run hit it, and v0.30.1's release was held back by it.

## v0.30.1 — 2026-10-25

- **The command line no longer loses the end of its output on a slow pipe.**
  It waits for stdout and stderr to drain before it ends. Before, output piped
  to a busy reader could arrive cut off, with exit code 0: `upgrade --plan`
  stopped at 47 KB of 170 KB on a CI runner, and v0.30.0's release was held
  back by it.

## v0.30.0 — 2026-10-25

- **Blocks render their own components** (story 184): `<Blocks
  items={model.value('sections')} />` renders each Block List or Block Grid
  block with `components/blocks/<element alias>.tsx`. A template can map a
  type to its own component, and a missing component shows only in preview. A
  grid renders Umbraco's block-grid markup.
  - `crombolo components new --block <alias>` scaffolds a typed block
    component, and `components check` warns of one that names no element
    type.
  - Block Grid values now carry their areas' aliases and spans, and the
    grid's column count.
  - The Harbourstone demo's highlights are blocks now.

- **Find pages by their facts** (story 183): `POST
  <backoffice>/crombolo/api/content-query` and `crombolo content find` find
  pages by type, place, dates, state, name, full text and up to five value
  comparisons, as the signed-in user, over the drafts. Numbers and dates
  compare as numbers and dates. A filter on a property the user may not read is
  refused. `content find --remote` searches a hosted site through the new
  `content-query` remote capability.

- **Side panels** (story 182): a bundle's `sidePanel` docks beside the
  back office's view, keeps its state as the editor moves around, and is
  remembered per user. It can be resized, becomes a sheet on narrow windows,
  and gets a header toggle with `meta.toggle`. Extensions control it through
  the `Crombolo.Context.SidePanel` context.

## v0.29.1 — 2026-10-25

- **CI only; no change to the packages' behaviour.** Two tests that failed by
  chance on a busy runner are fixed. One matched a member's name inside a hash;
  the other boots four sites within CI's 5s limit. The pipeline's Postgres now
  runs with `fsync`, `synchronous_commit` and `full_page_writes` off, to shorten
  the Postgres test and benchmark jobs.

## v0.29.0 — 2026-10-25

- **A demo site in three commands** (story 164): `crombolo init`, `crombolo
  bundle build sites/harbourstone --out <dir>` (or `--template
  demo/harbourstone`), then `crombolo start --bundle <dir> --publish`.
  - `bundle build` turns a site directory (schema, views, styles and seed) into
    one bundle, compiling the seed against that schema with no database of its
    own.
  - `start --bundle` now installs a bundle that carries schema and views, then
    boots again to load them.
- **The demo sites are seed files.** Their pages, Library elements and
  photographs live in each site's `seed/`. `crombolo init --template` copies
  them, and the new site's `start` script is `crombolo start --seed
  --publish`, so its starting content is files to edit. Templates no longer
  ship pre-built bundles, and the TypeScript builders are gone. Node keys are
  kept, so a site that already holds a demo sees no change.
- **`crombolo seed export --all`** writes every page, Library element and media
  item (with its file) as seed files, in the shorthand `seed apply` reads back:
  rich text as `{ html }`, pickers and links as paths, blocks as tables.
- **`crombolo content export` is `crombolo bundle export`**; the old name still
  runs, and says it is deprecated. `seed build` is now `bundle build`.
- **A site built from a config that names a dialect boots on that dialect**,
  where `bootstrapDatabase` used to follow `CROMBOLO_DB` instead.
- **Schema files carry no keys** (story 161). Sync derives each type's,
  property's and data type's key from its alias, so two nodes syncing the same
  new files assign the same keys. A production node no longer refuses a file
  without keys, and nothing is written back for a new type.
  - **Data types name types by alias:** picker filters, allowed element types,
    and a block editor's blocks, which can now be written as
    `[[data-type.block]]` tables with named groups and grid areas. `types
    check` names an alias that is not there.
  - **Nested config is written as TOML tables,** not JSON strings.
  - **Webhook files are `schema/webhooks/<alias>.toml`,** with content types
    by alias.
- **A site never started holds images in its folders** (story 180). Opening
  the database and every schema sync now let the built-in Folder hold the
  built-in media types, as a server's start did. So `media move` into a folder,
  or a seed with an image in one, works from the first command. An empty
  directory reaches a published site, signed in and checked, through the
  command line alone (`docs/operations.md`).
- **A host can install a site's bundles** (story 181). `cromboloServer()`
  returns the server handle, and its `reloadBundles()` takes up packages the
  host wrote to `package.json` and `node_modules` without a restart. Open back
  offices are told "Extensions changed — reload to use them". A server half is
  never mounted by a reload. `installsElsewhere` (`CROMBOLO_INSTALLS_ELSEWHERE_MESSAGE`
  and `_URL`) replaces the Marketplace's deploy wording with the host's own.
  `validateBundlePackage` and `peerRangeProblem` are exported from
  `@crombolo/crombolo`.
- **Schema from the command line:** `types new content-type` takes
  `--compose`, `--allow-child`, `--vary-by-culture`, `--vary-by-segment`,
  `--library` and `--list-view`. `types new data-type <alias> --editor
  <preset>` writes a data type for twelve common editors. There are new
  commands: `languages add` and `languages list`, `forms new`, `workflows new`
  and `webhooks new`. Each refuses an alias that names nothing before it
  writes.

**Upgrade notes:** a site's existing keys stay: a row is found by alias, and a
development sync writes its key back where it differs from the derived one, so
existing files and content are unchanged. Deleting a key line changes nothing
on a database that has the row. On a fresh database it gives the derived key,
and block values store element type keys, so content moved there must come
with its schema. The demo sites' schema files are now keyless, so a demo installed
fresh gets new type keys. One already installed keeps its own.

**Upgrade notes:** a site scaffolded from a template before this release keeps
its `start --bundle bundles/<template>` script and bundle, and still works.
Moving it to its seed is `crombolo seed export --all`, then switching the
script to `crombolo start --seed --publish`.

## v0.28.0 — 2026-10-25

- **Seed files** (story 163): a site's starting pages, Library elements and
  media as TOML files under `seed/`, written in a shorthand per editor
  (Markdown, paths for pickers, blocks as tables), with `crombolo seed check`
  (every problem by file and line), `seed build`, `seed apply [--publish]
  [--dry-run]`, `seed export` and `start --seed` (applied once per change).
  An empty directory now reaches a served page through the command line alone.
- **Imports compare three ways.** Every import records what it applied to each
  node, so the next one takes a change only the bundle made, keeps one only the
  site made, and asks only when both changed. Names, place and order follow the
  same rule. Pulls, pushes and `start --bundle` get it too.
- **An unchanged re-import writes nothing**, where it used to add a version to
  every page.

**Migration:** 049 `AddContentApplied` (expand), a table of what each import
applied.

**Upgrade notes:** nodes imported before this release have no record, so the
first import after upgrading compares them as before, and any difference is
still a question. Every import after that is three-way.

## v0.27.0 — 2026-10-24

- **Move, copy, sort and delete from the command line** (story 165):
  `crombolo content move|copy|sort|delete` and `crombolo media move|delete`.
  Each takes `--dry-run`, checks everything named before changing anything,
  writes the audit entry under the operator's name, and a move keeps the old
  addresses working as an editor's move does.
- **A page or media item goes only where its parent's type allows it**, through
  the Management API as well as the command line. Until now only the
  backoffice's pickers held to this, so a script could create a page under a
  type that does not allow it. Approvals, schedules and form workflows are not
  affected, and nor are seeds or `content import`.
- **Media writes are recorded with the change**, as page writes are: the audit
  entry and webhook event commit in the same transaction, from the backoffice
  and the command line alike. `recycle-bin empty` now deletes media the same way.
- **A rename published from the command line records its redirect.** The
  command line's own published cache was not dropped after a change, so the
  tracker compared the new address with itself.

- **The audit log from the command line** (story 156): `crombolo audit list`
  pages it newest first, with a cursor, and `crombolo audit stream [--follow]`
  prints NDJSON for a log store or SIEM. Both have filters for time, person,
  category, action and item. They read through a connection that cannot write,
  and `--remote` reads a hosted site through the remote protocol's new `audit`
  capability, for people with the Settings section.
- **An integration test walks a site from an empty directory** to a served
  page through the CLI alone (`tests/integration/hello-world.integration.ts`).
  Its steps that need seed files wait for story 163; the gaps it found are
  story 180.

**Upgrade notes:** a script that creates or moves pages through the Management
API under a type that does not allow them now gets a 400; allow the type on the
parent, or place the page where it is allowed.

## v0.26.0 — 2026-10-23

- **The AI assistant has left the CMS.** The back office's assistant drawer,
  its changesets, its MCP endpoint and its Bedrock provider are gone, and so
  is the CMS's only cloud SDK. An assistant is now something a host provides:
  browser code it lists as `hostProvided` (`177`), working through the
  Management API as the person signed in, and telling the host's own service
  who that is with a host token (`178`). `bundles.md`, "Tools a host
  provides", shows how. `179`
- **Migrations:** 048 drops the assistant's two tables, `assistant_changeset`
  and `assistant_change`. It is the first migration that removes something;
  before 1.0, any release may.
- **Upgrade notes:**
  - **Apply or discard any open assistant changesets before upgrading.** They
    are dropped with their tables, not carried anywhere.
  - Remove `assistant` from `crombolo.config.ts`: a config that still names
    it refuses to start, saying why.
  - `bedrock`, `AssistantProvider`, `BedrockOptions`, `ConverseInput` and
    `ConverseResult` are no longer exported from `@crombolo/crombolo`.
  - `CROMBOLO_ASSISTANT_MODEL`, `CROMBOLO_ASSISTANT_MCP` and `AWS_PROFILE` are
    no longer read. The other AWS variables remain, for SES e-mail.
  - `@crombolo/assistant` is no longer published with the rest. Its existing
    versions stay on npm.
  - This release removes something from the database, so upgrade a cluster in
    one step rather than one server at a time: an older server still running
    would look for the dropped tables.
- **The back office can vouch for its user to a host's own service.** With
  `host` set in `crombolo.config.ts`, a host's back-office tool can ask for a
  five-minute signed token saying who is signed in, and send it to the host's
  service, which checks it with its key alone. Nothing changes without
  `host`. `178`
- **A host's own bundles stay with the host.** An installation that runs sites
  for other people lists the packages it provides to every site as
  `hostProvided` in `crombolo.config.ts`. A whole-site file no longer names
  them, so a site exported from the host starts anywhere with only the bundles
  it chose itself. `177`
- **The APIs move off `/umbraco`.** The Management API and the back office's
  live updates are served under the back office's own path:
  `/crombolo/management/api/v1` by default, following `backOfficePath` when a
  site moves it. The Delivery API is at `/crombolo/delivery/api/v2`, wherever
  the back office is. The back office, the served API description and the
  typed Delivery API client use the new paths.
- **Upgrade notes:**
  - Umbraco's paths keep working, so nothing that calls the API breaks:
    `/umbraco/management/api/…`, `/umbraco/delivery/api/…` and the hubs.
    Change your own API clients to the new paths when convenient. The old ones
    will go in a later major release.
  - `@crombolo/delivery-client` now asks at `/crombolo/delivery/api/v2`. For a
    site on 0.25 or older, pass `apiPath: '/umbraco/delivery/api/v2'`.
  - External sign-in callback addresses do not change, so nothing needs
    re-registering with a sign-in provider.
- **Every server knows which published changes it shows.** Each change to
  published content gets a number, in the order the changes were saved. A
  server compares the number it serves with the latest, and catches up
  automatically. A change can no longer be missed because its notice arrived
  late or got lost, as could happen with long imports and schema syncs. `174`
- **Each rebuild of a server's published content is one consistent moment.**
  It never mixes before and after a change, and never shows something another
  request has not finished saving. On SQLite, a rebuild no longer holds up
  saves. `174`
- **See it.** `/health` and the Servers health check show which change each
  server serves, and warn when one has been behind for over a minute.
  `crombolo cache rebuild` now waits until every server has rebuilt. `174`
- **Fixes:** `174`
  - Dictionary edits, deleted pages and redirects now reach every server.
    Before, the other servers kept the old content until something else
    changed.
- **Import a file without its people.** `--exclude-people` on `crombolo import
  --replace`, `content check` and `content import` (and `excludePeople` in
  `@crombolo/transfer`) leaves the members, users and groups a file carries
  out, so content can arrive without anyone who signs in. The site's own
  people are untouched, and a file with open content needs no passphrase for
  the people it leaves.
- **Migrations:** 047 adds the change counter, and records on each server
  which change it serves.
- **Upgrade notes:**
  - Set `CROMBOLO_NODE_ID` to a stable name per server, so the Servers check
    follows the same server across restarts.
  - Changes to different kinds of published content (pages, media, schema,
    domains) now save one at a time; pages already did.

## v0.24.1 — 2026-10-22

v0.24.0 was tagged but never published: two of its release checks still
expected a page save without the new revision. This is the first 0.24 release
on npm, and everything below ships in it.

- **An older copy of a page can no longer overwrite a newer one.** When someone
  else saved, published or rolled back a page after an editor opened it, that
  editor's save is refused instead of silently replacing their work. The editor's
  changes stay on screen, and a banner offers to open the latest version in a new
  tab. `172`
- **Approvals publish what was approved.** A page changed after it was approved,
  without the request following the change, goes back to its editor to be
  approved again. `172`
- **The assistant cannot overwrite a change made while you reviewed its
  proposal.** Its check and its save now happen as one step. `172`
- **Webhooks and change e-mails survive a crash.** Every page and media change
  records what it announces in the same step as the change. A restart, a crash
  or a command-line publish can no longer lose a webhook or a change e-mail,
  and a quick publish then unpublish sends both. `171`
- **See and resend what failed.** `crombolo events status`, `crombolo events
  failed` and `crombolo events retry` cover webhooks, change e-mails and the
  changes waiting between them. A new health check, Outgoing changes, warns
  about failures or a backlog. `171`
- **Fixes:** `171`
  - A webhook delivery left behind by a server that stopped mid-send is sent
    again after 15 minutes.
  - Old deliveries, delivery logs and cache records are pruned.
  - A slow background job no longer delays scheduled publishing.
  - Emptying the recycle bin in the backoffice raises a "deleted" webhook for
    each page, as the command line does.
- **Migrations:** 046 adds the outbox of changes waiting to be passed on, and
  links webhook deliveries and change e-mails to the change they came from.
- **Upgrade notes:**
  - Deliveries carry a new `Webhook-Event-Id` header. Receivers should still
    de-duplicate on `Webhook-Delivery`, since delivery is at least once.
  - A page change's audit entry is now saved with the change: if it cannot be
    written, the change fails too.
  - New setting `CROMBOLO_EVENT_RETENTION_DAYS` (30): how long delivered
    webhooks and their log are kept.
  - Management API clients that save pages must read the page first and send its
    `ETag` back as `If-Match`. A user's save without one is refused with `428`,
    and a save from an older copy with `412`. `If-Match: *` overwrites
    deliberately. Command-line, scheduled and imported changes are unaffected
    (`docs/api-contract.md`).

## v0.23.0 — 2026-10-22

- **The same rules from everywhere.** Every way of changing a page follows the
  same permission, approval, audit and webhook rules: the backoffice, the command
  line, approvals, scheduled publishing and form workflows. `170`
- **The command line respects approval workflows.** `content publish` and
  `content unpublish` refuse a page an approval workflow covers, and say why.
  `--skip-approval` goes ahead anyway, and the audit log records that it did.
  `170`
- **Command-line changes name who made them**: `CROMBOLO_ACTOR`, else the
  operating-system user. Publishes by approval name the approver, scheduled ones
  "The schedule", and form workflows "The form "<name>"". `170`
- **Fixes:** `170`
  - `content unpublish --at` scheduled a *publish*. `--at` is now when the
    command's own action happens, and `--until` the opposite.
  - Publishing several pages from the command line, and create-and-publish, now
    succeed or fail as one change.
  - Scheduling from the command line covers every language named.
  - A publish that only schedules no longer fires a webhook.
  - Scheduled publishing tracks redirects.
  - Restoring a page fires a "moved" webhook. New "sorted" and "rolled back"
    webhook events.
  - Saving a form submission as a page is now in the audit log.
- **Migrations:** none.
- **Upgrade notes:**
  - Scripts that publish pages under an approval workflow are refused unless they
    pass `--skip-approval`.
  - Check scripts that use `content unpublish --at`: it now does what it says.
  - A new package, `@crombolo/content`, ships with the rest.

## v0.22.0 — 2026-10-22

- **Apps on other websites can call the Delivery API**, from the addresses in
  `deliveryApi.cors.allowedOrigins` or `CROMBOLO_DELIVERY_API_CORS_ORIGINS`.
  None by default. `051`
- **A typed client for apps.** `crombolo generate --delivery --out <file>`
  writes types for every content and media type. `@crombolo/delivery-client` is
  the client, installed in the app. `052`
- **Draft preview in an app**, with a preview key or a short-lived editor token,
  and a "preview in app" button in the backoffice once it is set up
  (`preview.url`, `preview.tokenMinutes`). `053`
- **One call answers an address.** `GET v2/route` returns the page, a redirect or
  the not-found page, minding domains and languages. `054`
- **Search and sharing details for apps.** `seo=true` adds meta tags, language
  versions and the public address. The sitemap is available as data, and
  `seo.publicUrl` / `CROMBOLO_PUBLIC_URL` sets the public address. `055`
- **Apps can render forms themselves** (`GET v2/forms/{key}`), and take
  submissions from allowed addresses. **Security fix:** a form picked on a page
  no longer exposes its workflows' settings through the Delivery API. `056`
- **Caching for CDNs.** Cache lifetimes for pages and API answers can be set
  site-wide, per type, and per page or media item ("Keep copies for"). Pages
  get ETags, and cache tags are optional. Members-only pages, previews and form
  answers are always private. `057`
- **Navigation menus.** Editors build menus in the Library, by alias, for
  templates and `GET v2/menus/{alias}`. The starter site's header uses one.
  `141`
- **Migrations:** none.
- **Upgrade notes:**
  - Caching is off by default.
  - Members-only and preview responses are always private, whatever is
    configured.
  - Other websites are refused until you allow them.
  - A user without media Change permission sees media read-only.

## v0.21.0 — 2026-10-20

- **Read-only groups only read.** `088`
  - Media gets Browse and Change permissions, enforced on every media change and
    hidden in the backoffice.
  - Library element permissions are enforced by the server.
  - A save that changes a property the user may only read is refused, naming
    the property.
  - Asking to publish or unpublish a page needs Read and Update on it.
  - Turning URL tracking off site-wide needs Settings.
- **Fix:** external sign-in (Google, Microsoft and the like) returns visitors to
  the address they used, not always the configured application URL.
- **Migrations:** 045 gives every group with the Media section the new media
  permissions.
- **Upgrade notes:**
  - No group loses media access. Untick Change to make a group's media
    read-only.
  - Writers can no longer delete, move, publish or unpublish elements through
    the API.
  - Register each address the site answers on as a callback with your sign-in
    provider.

## v0.20.0 — 2026-10-19

- **Scheduled publishing through approval.** When a workflow allows it ("Requests
  can say when to publish", off by default), an editor sends a page with a
  publish or unpublish time, and approval schedules it. `029`
- **A scheduled request stays open until it runs.** Edits meanwhile follow the
  workflow's on-edit rule. A direct publish by someone who may skip supersedes
  the request, and withdrawing it clears the schedule. A time already passed
  publishes at once. A page that cannot be published at its time goes back to
  its editor. `029`
- **Migrations:** 044 stores requested times on approval requests.
- **Upgrade notes:**
  - Requests already in progress are unaffected.
  - Times are stored in UTC and run within about a minute.

## v0.19.0 — 2026-10-19

- **Security:**
  - A backoffice change made with a browser session must come from the site
    itself, which blocks forged requests from other sites. API tokens are
    unaffected.
  - Member sign-in and registration refuse posts from other origins.
  - With `allowLocalLogin: false`, password and two-factor sign-in are refused,
    not just hidden.
  - Two-factor sign-in must be turned off, with a code, before another
    authenticator app can be set up.
  - Draft previews show only to editors who can read the page.
  - Patching a page needs Update. Pages a user may not read are left out of
    list views, and version reads check permissions.
- **Migrations:** none.
- **Upgrade notes:**
  - Behind a proxy that ends TLS, set `applicationUrl` or forward the host
    header.
  - Password sign-in through the API stops working when local login is off.
