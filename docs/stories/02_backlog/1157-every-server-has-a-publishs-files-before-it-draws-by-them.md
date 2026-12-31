# 1157 — Every server has a publish's files before it draws by them

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1097, 1098, 1099

## Story

As someone who runs a site on several servers, I want a publish refused before anything changes where a server can't take its files, and every server to have them before it draws a page by them, so that a publish is whole on each server and not only on the one that took it.

## Context

Asked for by the maintainer, 2026-12-30, while deciding `1097`: a publish is to be all or nothing, and on servers with disks of their own it is so in the database alone.

**Decided by the maintainer, 2026-12-30:**

1. Servers confirm before the publish is made, in two steps: prepare, then make.
2. A server that doesn't answer doesn't stop the publish. One that answers that it can't does.
3. Text files come from the database, as they are kept there now. Anything larger goes through the media store by its hash, and never into the database.

**Checked against the code,** 2026-12-31, read and not run. `1098` was read on its branch.

- **The list of running servers is there.** This doc said that none is kept. The table `server` has a row for each, touched at each poll (`touchServer`, `packages/data/src/cluster.ts`), with its role, its release and, since migration 187, `place`: the id of the folder it runs in. `liveNodes` and `serverPlaces` read it. What is missing is which files a server has, and its answer to a publish.
- **Types follow already** (`schema-follow.ts`, `1066`): each server brings its own type files to the database's, and leaves and names one changed by hand.
- **Templates, components, stylesheets and scripts** are written by the server that took the publish. Another with a disk of its own has them with a deploy.
- **What the list holds** (`isListedSiteFile`): of files on disk, types, components, stylesheets and scripts, each up to 1 MB. Not the site's own code, config or packages, and not `public/`.
- **A server that starts recorded what its disk lacks,** until `1245`. `server.ts` calls `reconcileSiteFiles` with `start` unless the server is behind on types, or its config leaves the sync to a deploy step (`CROMBOLO_SYNC_SCHEMA_AT_BOOT=false`). So a container started from last week's image, with the same types and without a template published since, would record that template as deleted, *Changed outside the back office*, for every server. `1245` showed it, by a start and by a workspace's opening, and mended the recording. The server's disk is still older, which is left to this story:
  - It draws the older template until it is deployed to.
  - A workspace that changes such a file, published from that server, is refused as *changed in both the workspace and Main*, though nobody else changed it: it is compared with the older file on that disk. Once each server has the files, this ends.
  - What a folder is known to have had is in a note in it (`.crombolo/files.json`, `folder-note.ts`).
- **`1098` has the steps for one server:** `prepareFiles` writes each file beside its place under another name, the transaction commits with a `main-files` note, and `finishPublishes` renames them.
- **Several servers in production means Postgres.** SQLite's locks are held in one process. The tests use two servers in one process, with a folder each.

**Large files.** The maintainer objected to large files in SQLite. This story puts none there. A text of up to 1 MB is in `file_blob` already, for every change, whether or not other servers need it. What is added is hashes, and a row for each server's answer. Whatever is larger, or isn't text, is fetched from the media store by its hash, as `1221` is to keep public files.

### What lifts `1220`'s refusal

`1220` refuses to publish the site's own code (config, packages, routes, jobs, middleware, handlers) where servers share no folder. The refusal is `foldersRefused` and `folderShared` in `published-code.ts`, asked by `code-taken.ts`; an import leaves the code out for the same reason (`CODE_LEFT_OUT.apart`). It can go only when all four of these are so:

1. **The code's files go the same way as a template's:** prepared by each server, then put in place. They aren't in the list today, so a server that was away couldn't know what it lacks.
2. **Each server installs its own packages** (`1220`'s `installSiteCode`), and marks its own restart. An answer of *prepared* then waits for a trial install on each, which takes minutes and not seconds.
3. **A server that starts has the code before it reads its config.** The config names the database, and the database has the new config. So it starts, brings the files, installs, and starts again.
4. **Every running server is on that release and names a folder.** With an older one beside, the refusal stays, in the words it has now.

None of the four is needed for templates, and the third is a piece of work by itself. **So the refusal stays after this story, and a second story lifts it:** *Every server has a publish's own code before it runs by it*, after `1157` and `1220`. The rest of this doc is about the files the list holds, and public files.

## What it waits for

`1097`, `1098`, `1099`, and also `1220` (`place`, whose column is in) and `1221` for public files.

- **Firm:** the two steps, what each server does, what is said, the start (step 2).
- **Waits:** which functions of `prepared-files.ts` are called, and where in `workspace-merge-run.ts` the asking goes. Step 1 reads both again.
- Public files (step 8) wait for `1221`. Without it the rest can still be released.

## To decide

**1. How long a publish waits for the other servers' answers.** A server on Postgres is woken by a notification, so the usual wait should be a second or so. The time matters where one is stuck, or stopped less than a minute ago.

| | Means for a person | For | Against |
|---|---|---|---|
| **A, 10 seconds, no setting** (recommended) | A publish may take 10 seconds longer while a server is stuck. It then goes live, and says *One server hadn't answered: web-2. It gets the files when it does* | One rule, nothing to set | A very slow disk may be passed over, and catches up a moment later |
| **B, 10 seconds, with a setting** | The same, and an operator may change it | Suits an odd host | One more setting to explain |
| **C, 60 seconds** | Up to a minute of waiting whenever a server has just stopped, as in each deploy | Fewer passed over | People think the publish has hung |

**2. What a visitor gets from a server that hasn't the files yet.** It is so for a moment after each publish, and for longer on a server that didn't answer.

| | Means for a visitor | For | Against |
|---|---|---|---|
| **A, the site as it was** (recommended) | Pages go on being drawn by the old content and the old templates together. After a minute `/health` fails there, so a load balancer sends visitors elsewhere | Always whole | A server left alone shows old pages until it has caught up |
| **B, the new content with the old template** | As today | Content is never late | It is the fault this story is for |
| **C, the page waits** | A blank wait of some seconds, then the new page | Never old | One stuck server stops its visitors |

**3. How a deploy takes a file away.** Today a template missing from the disk at a start is recorded as deleted. That can't be told from an image that is only old.

| | Means for a developer | For | Against |
|---|---|---|---|
| **A, by comparing with the last deploy** (recommended) | Remove the file from the repository and deploy. It goes, as today. A file published since the last deploy isn't taken for deleted: it is brought back to the disk | Works as people expect | A server must remember what it had, or for an empty disk what the last deploy had |
| **B, never by leaving it out** | Taking a file away needs a change in a workspace | Simple, and nothing is lost by mistake | A deploy no longer makes the site what the repository says |

Where both the deploy and a publish changed one file, the deploy's stands and is recorded, as today.

**4. A site whose servers can't write their files.** Some may run on read-only disks, with every file from the repository. By decision 2 of 2026-12-30 a server that says it can't refuses the publish, so such a site could no longer publish a template from the back office through a server that can write.

| | Means for a person | For | Against |
|---|---|---|---|
| **A, refused, and `CROMBOLO_CODE=locked` leaves all of this out** (recommended) | A locked site is as today: no template is changed there. One that isn't locked is told *web-2 can't write its files*, and its operator locks it or gives the server a disk it can write | A publish is whole on every server, as asked | Somebody who publishes templates to such a site today is stopped. The upgrade notes say so |
| **B, a server that can't ever write is passed over and named** | The publish goes live, and that server draws by its old template until a deploy | Nobody is stopped | It isn't whole, and it goes back on what was decided |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

**What a publish does while a server lacks the files**

| The server | The publish | The server meanwhile |
|---|---|---|
| Prepared them | Goes ahead | Renames them, then shows the new version |
| Says it can't | Is refused before anything changes, naming the server and the file | As before |
| Doesn't answer in 10 seconds | Goes ahead and names it | Shows the site as it was until it has caught up |
| Is of an earlier release | Goes ahead | As today: it has the files with a deploy |
| Shares the publisher's folder | Isn't asked | Has them already |

Each step is a commit, with its failing test first.

1. **Read again** `prepared-files.ts`, `main-files.ts` and `workspace-merge-run.ts` once `1098`, `1099` and `1220` are in.
2. **A start records no absence that is only age.** The first test: a server started on last week's folder records nothing and has the template. `startOf(base, disk, list)` in a new `files-at-start.ts` is a pure function with a table of cases. The base is the tree this folder was last at, kept in `.crombolo/files-at.json`, or for a new folder the last tree a deploy recorded (`file_tree`). Disk the same as the base: the list's file is brought. List the same as the base: the deploy's change is recorded. Both changed: the deploy's. In the list and in neither of the others: brought. This is of use by itself and comes first. An image older than the last deploy is the risk: its files differ from the base and would be taken for a new deploy, so that case gets a test, and its answer in the builder's plan.
   - With no `schema/` folder at all, `bootSchema` takes the database's types and says nothing of the other files. The same function answers it, which `1180` needs.
3. **What a server has.** An expand migration for 0.119.0, with the next free number: `server.files_at`, the hash of the tree it has, written as it polls; and a table `publish_answer` (publish, server, `prepared` or `cannot`, why, when). Rows go once the publish has ended, or after a day.
4. **Ask.** Before the publish takes its locks, it writes the texts to `file_blob` as now, and tells the servers with a `components` instruction naming the publish and its hashes. A server of an earlier release only looks at its templates again on that, which does no harm. `whoIsAsked(servers, here)` is pure: each other folder once, those of this release alone.
5. **Prepare and answer.** Each asked server calls `prepareFiles` on its own folder. A file changed by hand there is left, and is *cannot*, naming it. A new `publish-asked.ts` waits, and `publishMay(answers, waited)` is pure: go ahead, wait or refuse. After a refusal every server removes what it prepared; so does one that hears nothing more for ten minutes (`endPrepared`).
6. **Make and put in place.** The transaction is `1098`'s. On its content instruction each server renames its files before it takes the new version, so that the two change together.
7. **Catch up.** `filesFollow`, beside `schema-follow.ts`: a server whose `files_at` isn't the list's brings what differs, from `file_blob`, before it serves at a start, and at each poll after. One file it can't bring is named and holds it back.
8. **Public files,** by `1221`'s bytes in the media store, by hash. A server fetches them as it prepares. The list doesn't hold them, so catching up reads the entries of the changes since `files_at`.
9. **Everything that writes Main's files** goes through step 4: a publish, a scheduled one, a release, an undo, and an import and a deploy, which are to be changes since `1222`.
10. **Seen.** The *Servers* check and `crombolo health` say for each server whether it has the site's files, and if not since when and which.

**Settled here:** the asking is before the locks, so that a slow server holds up nobody else's save. What was prepared is checked again under them, and a file that changed since is prepared once more on the publisher and caught up elsewhere.

**What may break.** A site of one server asks nobody, and its publish must take no longer: a benchmark before and after. A deploy that runs old and new folders at once for a minute asks the old ones like any other.

## Acceptance criteria

- [ ] A test shows each first, on SQLite and Postgres, with two servers on folders of their own.
- [ ] A publish whose files one running server can't write is refused, naming the server and the file, with nothing changed on any.
- [ ] A server that doesn't answer in 10 seconds doesn't stop the publish, and the answer names it.
- [ ] A published template, component, stylesheet and script is on each server within seconds. No page is drawn from new content with an old template, or the other way about, on any.
- [ ] A server that hasn't caught up shows the site as it was, and after a minute its `/health` fails.
- [ ] A server that starts on an older folder, or an empty one, has the published files before it serves, and records no deletion. A file a deploy took away is recorded as deleted.
- [ ] A server stopped at each step ends with the files, or with nothing prepared left over.
- [ ] No file over 1 MB is written to the database by this: a test counts what is.
- [ ] A public file published on one server is served by each.
- [ ] A 0.118.0 server beside this one neither stops a publish nor is harmed by the instruction, shown by the `beside` jobs.
- [ ] A site with `CROMBOLO_CODE=locked` is as before.
- [ ] A publish on a site of one server takes no longer, by a benchmark before and after.
- [ ] `crombolo health` says which servers lack a publish's files. No other command: nothing here is asked for by a person.
- [ ] No operation is added, so nothing joins the pairs and sequences of `938`; the stops of `bun run test:stops` gain the new steps.
- [ ] The migration is undone in every test that rewinds.
- [ ] `1220`'s refusal is unchanged, and its docs name the story that lifts it.
- [ ] `docs/operations.md`, `docs/workspaces.md` (“Stopped halfway”), `docs/architecture.md`, the release notes and the upgrade notes say it.

## Design

No new screen. The publish's answer and the *Servers* check have new sentences, approved with the build.

## Size

L, with the site's own code left to a second story. With it in, it would be two of L. If it has to be smaller still, step 2 stands alone, mends a fault people can meet today, and could be released first.
