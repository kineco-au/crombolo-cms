# Upgrading to 0.118.0

What to change in scripts, API clients and extensions, and what an earlier release may have left on a site. The steps
that everybody takes are in the [release notes](release-notes.md), under *Upgrading*. Numbers in brackets are stories.

## Scripts and CI jobs

A command that used an old form stops before it changes anything.

| Before | Now |
|---|---|
| `content update /Home --set title=Hi --publish` | `content update /Home --set title=Hi --workspace Hours --new`, then `workspace publish Hours --yes` |
| `content update … --workspace Hours`, where there was none of that name | the same with `--new` |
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

- Several commands in a script: set `CROMBOLO_WORKSPACE` once, give the first `--new`, and end with `crombolo workspace publish --yes` (1120).
- `content unschedule` is refused too: use `workspace unschedule <name>` (1122).
- A CI job that runs `site deploy` still goes live by the rights its rule has (`push`, `push-protected`, `apply-types`, `install-code`). To publish any other change it needs *Apply changes*. It can set only the site's own fields with `seo set` (1120).
- An import is undone with `crombolo revert <change>`. `site revert --last` would undo the last import of an earlier release (1120). To have a reverted change back, revert the revert: `revert --to-workspace` is gone (1119).
- `types remove --retire` of a type that items are made of: `types remove <type> --retire --no-apply`, then `types sync --force-retire-types` (1120).
- Removing a member type's field that members have filled in, with `types property remove` or `--to`, needs `--accept` (1256). A field renamed in a workspace is accepted as `property-renamed:article.summary`, where it was `property-retired:…` (1242).
- `site revert` may ask about a file where it didn't: answer with `--resolve` or `--resolve-all`. It asks about every public file and code file of an import made before the upgrade, and nothing of media replaced since such an import. A hosted site takes `--resolve` once it is upgraded itself (1139, 1140).
- `content export --all` can remove files from a folder that has some. Commit it first if you want to compare (1110).
- Replacing a site no longer brings member types, workflows or user groups to a site in use: set them there. It is refused where a workflow or member type here uses a type the file lacks: change or remove that first (1222).
- In the recycle bin, an edit, or taking one item out of a branch deleted whole, is refused with 409: restore the item or the branch first (1150, 1155). A restore through the Management API names a `target` where the old place is gone (1151).
- **Exit codes:** `workspace push` without `--yes` ends with 8 where the other site would refuse it (1238); `revert` of a change that doesn't exist with 5, and `workspace publish` with a conflict with 22 (1343); `status` with 20 while a server waits for a restart (1109); `health` with 20 where a secret can't be opened (1267); a change to content on a locked site with 8 (1277); a command on a site with no database yet with 5 (1278). A command on a database that is part restored is refused (1230).
- **Output:** the JSON of `content` commands has `workspace`, and no longer `published`, `publishedToMain`, `cultures` or `scheduled` (1120). A change from another site is in `crombolo changes --state open`, no longer in `workspace list`; `--workspace` can't name one for a write (1148). `release list` says "1 page edited" where it said "1 change" (1149). Text for people says *Revert* where it said *Undo*; changes made before keep their names (1325).
- On a site with `CROMBOLO_CONTENT=locked`, change content where it is made (1277). Where the site asks for a sign-in, run `crombolo login` before `components new` and `assets new` (1227), and in the other site's folder before a command that names it (1264).
- A command that applies definitions beside a running server may take up to seven seconds longer (1109). Don't run `bun install` after publishing a change to the packages: the publish has (1220).
- Run `crombolo` of this release: an older one can call a recycle bin empty when all in it is hidden from you (1223). Keep `.crombolo/transfer` until the import has ended, if imports run in a container of their own (1295).

## API clients, extensions, webhooks and hosts

- A publish with a time is answered 409, and `scheduledPublishDate` and `scheduledUnpublishDate` are always `null` (1122).
- After publishing a workspace that makes a type, read the type again before changing it, as its groups may have other ids (1119). A field sent with a group or tab that the type doesn't have is refused with 400 (1337).
- A remote import's option of the wrong kind, `null` among them, is refused with 400: leave it out instead (1253). A script signed in as a user with start folders gets *A page you can’t open* in place of a name (1274).
- **A site with its own publishing buttons:** change the calls that `crombolo upgrade check` names. Save with `saveDraft` into a workspace, then use `publishWorkspace`. The check can't see inside installed extensions (1119).
- **Extension authors:** a call for a person that names no workspace is refused with 409. A route gets its workspace from the back office, and a job has none (1119). What an extension's own screen writes asks for a workspace (1114). Umbraco's own tree, list and actions for the recycle bin are gone, so there is nothing to add to (1154).
- **Webhooks and handlers:** media and Library items published from a workspace raise `Media` and `Element` events and no longer a page's (1171), and a blueprint raises none (1311). A restore raises `WorkspacePublished`, as its change is published, and no `ChangePublished` (1119, 1151). Nothing says `Kind: schedule`, `Schedule` or `Did: scheduled` any more (1122).
- **If you read the file store directly,** take a file's address from the value that holds it. A page's upload has a random number in its path, no longer the version's (1314).
- **Coming in 0.119.0: `crombolo start` no longer makes a new site's database.** It still does in this release. If you host Crombolo, plan a step that runs `crombolo database create` before the first `start` of each new site; it changes nothing on a site that has a database (1348).
- **If you run `crombolo-remote-conformance`,** use this release's version (1119).
- **Audit log:** media changed in a workspace before this release is under the category `content` (1165).

## More on the steps in the release notes

- **Settings that take a number (1212).** `crombolo upgrade check` lists the wrong ones, as `refusedSettings` in its JSON. A 0 or a negative number where a setting takes one above 0, and a negative number or a fraction where it takes whole days, used the default until now. `docs/configuration.md` says what each takes.
- **Times taken off at the upgrade (1122).** `crombolo upgrade check` lists those on pages in workspaces. The workspace's owner, or whoever set the time, is told. A workspace already approved or scheduled is asked about again.
- **Settings in the shell (1264).** A command that names another site uses that site's `.env`. From a folder with no site, the shell's are used for the one site named; where two are named, only for what a site's `.env` doesn't say.
- **Public files while a server of 0.117 runs (1221).** If it says that the text of `public/…` is lost, nothing is: do it again from a server of this release.
- **A command of 0.117 run just before the upgrade** is named as a server for a minute after it ends (1111).
- **The first start in each folder writes `.crombolo/files.json` (1245).** Until then an earlier text or a missing file there is logged and not recorded.
- **Where you deploy an image (1245),** delete a template in a workspace or with `crombolo site import … --delete-file`, and bring an earlier text back with `crombolo site deploy`.
- **Who may see media from another site (1225).** Who made a file isn't carried between sites, and a 0.117 site sends no setting for its media: it is taken as an upload here. `docs/rendering.md`, "Protected media".
- **Pages that answer 404 after a restart that failed (1339).** Taking the change back isn't enough by itself: mend what the restart named, and restart again.
- **A group changed on a hosted site from the command line (1255)** is in that site's own files. Bring it into the site's code before the next deploy.

## What an earlier release may have left

Look at each that touches your site.

- *SQLite:* see that what should be gone is, and revoke, disable or end it again: `crombolo tokens list --user <who>`, `crombolo users list` and `crombolo users sessions <who>` (1263).
- *Postgres named only in `crombolo.config.ts`:* once you are sure that the site is on Postgres, delete the `crombolo.sqlite` made in its folder. Then run `crombolo upgrade` and look at what it applies (1289).
- *Postgres:* an import of over a minute that said it failed may be in without its files and new media. Look in the list of changes, and run it again (1290).
- *Commands given another site's folder, 0.66.0 to 0.117.1:* look in the site you ran them from for what was meant for the other, and at a backup in the other's `backups/` folder before you restore it (1264).
- *Media folders with a setting for new files:* look at who may see files published into them from a workspace (`crombolo media access show <folder>`, and each file's *Permissions*) (1225). Do the same for media from a site file staged as a change, in a folder anyone can see; no command lists it, but `crombolo changes <id> -o json` says what a change holds (1222). `crombolo media access set <file> --back-office-only` closes one.
- *Workspaces with pages that some members may not open:* look at the copies those members made there, and those published from it (1265). `crombolo workspace publish <workspace> --dry-run` names pages moved or made under one since deleted for good; they stay open until you move them or undo the move (1272).
- *Workflows changed in Settings on a site deployed from elsewhere:* see that each one you expect is there, as a lost one isn't brought back. Bring the files the log names into the site's code, as a new version without them removes the workflow (1228).
- *Sites that were replaced:* look at the fields of their member types. Where one is missing, add it again under the same alias and the answers show again. Don't run `crombolo types purge` before you have looked (1222).
- *A site that was replaced by one at a lower schema version* is put right at its first start, or by `crombolo types sync` where it doesn't sync as it starts. Until you upgrade, deploy its files at a version above every one it has been at. Give a package such a version before you export it (1261).
- *A site that doesn't start because a user group names an owner it does not have:* take that group out of `owners` in the file the error names, in `schema/user-groups/` (1255).
- *An extension changed by an import that was then reverted:* run `bun install --frozen-lockfile` in `extensions/<id>/` and restart (1220).
- *Edits taken since a time (`changes/since`) from a site on 0.117 or before:* unpublish what is live here in a language that is unpublished there. The site that gives the edits is the one that needs this release (1216).
- *A change that another site refused over a member type:* upgrade the site that refused it, then run `crombolo workspace pull --from <site> --yes` there (1204).
- *Pages missing on another site below one that was restored:* on the site that has them all, delete that page and restore it, then take both changes on the other (1279).
- *A second import of one bundle, made before the upgrade,* still counts as the first: import it on the other site by hand (1082).
- *Editing paused for a backup or an upgrade:* look at code changed in open workspaces meanwhile (1239).
- *A workspace left half filled by a server that stopped* isn't found: discard it by hand (1257). One left approved is published by the first server of this release; if an administrator's *Publish without approval* of it didn't finish, ask for it again (1262). One under a workflow you removed or turned off can be withdrawn by whoever sent it (1306). One that failed to be approved on Postgres, as something it loses has a title over 255 characters, can be approved now (1214).
- *A workspace where one item's order was undone* is published in the order it has: look first (1159). One that says a template is *already gone from Main* goes on saying so: delete the template in a new workspace (1205).
- *Pages taken apart in the recycle bin by an undo in a workspace:* restore each, then move it to where it belongs (1275).
- *A language that an undo left down:* publish it. A change made before this release that moved a page and took one language down, without changing its text, still leaves it down when reverted (1162).
- *Values in the wrong fields after an undo of a change that swapped field names:* roll the page back to a version from before, or publish its values again (1251).
- *A value forced by `crombolo upgrade --force` in 0.117.0:* clear it, or type it again (1142).
- *A language that was deleted and came back in 0.117.1:* delete it again (1097).
