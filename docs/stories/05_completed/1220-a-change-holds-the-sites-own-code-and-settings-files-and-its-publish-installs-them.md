# 1220 — A change holds the site’s own code and settings files, and its publish installs them

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1098, 1120

## Story

As someone who moves a site's work between sites, I want its config, its packages and its server code to travel in the change with its pages, so that one publish puts all of it in place and one undo takes all of it back.

## Context

**Decided by the maintainer, 2026-12-31:** a change holds everything a site's files hold, so that an import, a push and a deploy are each one change that is published, and no command leaves files out or writes them beside the change. Leaving them out and naming them (`1120` as built) was a way round what a change couldn't hold; it goes, with `1222`. The longer build is accepted. Public files are `1221`.

Read in the code 2026-12-31, nothing run:

- A workspace has carried `package.json`, the lockfile, `crombolo.config.ts` and `routes|jobs|middleware|handlers/**` under `site/` since story `377` (`SITE_FILES` in `workspace-schema.ts`, `PUT /{key}/site-files`). An administrator publishes them.
- An import leaves them out only because a package keeps them under `code/` and `siteFileKey` (`change-transfer.ts`) has no answer for `code/`, so `stageSite` lists them in `leftOut`.
- **A publish of a changed `package.json` installs nothing and marks no restart.** The file is written and the listing says "takes effect at publish". The site can next start with packages it hasn't installed. An undo puts the text back the same way.
- A publish doesn't look at `runtimeInstalls`; an import is refused where it is off.
- Only the server that publishes writes these files, unless the servers share a folder.
- Installing and undoing an install exist for imports (`installCode`, `revertCode`), on a run's folder.

**Decisions:**

1. **Which server code a change holds beside the four folders. Decided by the maintainer, 2026-12-31: all that a package of the site carries, as proposed, and never what `isNeverCode` bars.** Binary files among them wait for `1221`. A package carries what the site's `package.json` declares as code (`crombolo.code`, story `192`). Proposed: a change holds the same list, so nothing a package carries is outside a change.
2. **Several servers that don't share a folder. Decided by the maintainer, 2026-12-31: refused there, for any of these files, until `1157`.** Each server's row records which folder it uses, with `1097`'s folder id, which needs a column. Proposed for 0.118.0: the publish is refused there for these files, with why, as an import of code is today; `1157` (0.119.0) brings them to every server.

3. **A site whose host installs its code. Decided by the maintainer, 2026-12-31: yes, as proposed.** From people who host Crombolo** (asked 2026-12-31; from reading their code, nothing run) they build and install config, packages and server code themselves, and their servers don't share the site's own root. Staged and not installed would be wrong for them: the files written would disagree with the build the servers run. Proposed: a setting of the site, in code, says its code is installed elsewhere; there these files stay out of every change and are named (`notStaged`), for a person's own import or push too, and an import isn't refused for `runtimeInstalls` being off. It is the one place a change still leaves files out. They tried it on 0.117.0 with `runtimeInstalls` off: an administrator's `PUT workspaces/{key}/site-files` with `crombolo.config.ts` and with a route was taken, and each publish wrote the file. So the setting covers that route too, refusing the file in words, and a change sent from elsewhere that holds one: left out and named, or refused before staging.

**Their position, decided by their own maintainer and sent 2026-12-31:** a change may hold these files, provided the host does the installing. For 0.118.0 the setting of decision 3 is all they need. For later, and so that this story's design needn't change again, they ask that a host can install what a change holds in place of the site: (1) a host install step, as `installsThrough` is for extensions, handed the change's config, `package.json`, lockfile and server code at publish, the site writing none of them, answering done, refused in words, or not yet; (2) asked before the commit, since a build takes minutes and can fail, and a failed one refuses the publish with nothing written; (3) a name for what was installed, which the host returns, kept with the change and sent with it, so that another site's host is asked for the same and an undo asks for the one before. Where a host installs, the site marks no restart of its own, and who may publish such a change stays as it is.

None of that is decided here, and it is not built in this story. What this story does for it: the install, its undo and the mark of a restart sit behind one function that takes a change's files and answers done, refused or not yet, so that a host's own can take its place later without the publish changing. It is story `1226`, for 0.120.0, written at the maintainer's word the same day.

**Decided by the maintainer, 2026-12-31: packages are tried before the change goes live.** A publish that changes packages first installs them in a temporary folder, outside any lock. Where that fails the publish is refused, saying why, with nothing written. Where it works the change is published, and the real install follows the commit. It finds what can't be installed, not what breaks once the site runs.

## Plan

An outline; the builder brings a plan before building.

1. **An import stages them.** `stageSite` maps `code/<path>` to `site/<path>` where the rule takes it. `leftOut` is empty for a package's code.
2. **A publish that changes packages installs them,** after the commit (`1098`), from the lockfile, with the install an import uses, taking a change's files. A failed install is finished or put back by the journal (`1097`).
3. **It marks a restart as needed,** in the answer of the publish and on the site (`changes publish`, the back office's publish, `/health`), until a server has started since. It restarts nothing itself.
4. **Where packages can't be installed** (`runtimeInstalls` off, with nothing that installs elsewhere), a publish that changes them is refused before anything is written, in words. A host's own import (`1119`) says for itself that it installs.
5. **An undo** puts the files back, installs what they then name and marks the restart.
6. **Who may publish them, decided by the maintainer 2026-12-31:** an administrator, or whoever has *Install code* and what the publish itself asks. The same for a workspace, an import, an undo and `PUT workspaces/{key}/site-files`, so that a CI rule that may deploy publishes its own deploy (`1120`, decided 2026-12-31). `docs/workspaces.md` says an administrator publishes them, which is enforced where a file is put into a workspace: a test settles what a publish asks today. A workflow is asked as it is for a component.
7. **Extensions' own folders.** `installCode` installs each extension's folder from its own lockfile, and `revertCode` only the site's: the undo covers both. It looks like a fault in undoing an import today, not tried; the builder shows it with a test first.
8. **Edited on disk.** The site's list of its files leaves these out, so a `package.json` edited by hand is recorded nowhere, and a workspace doesn't follow Main's; a conflict is still found against the file as it stands. The builder's plan says whether they are listed.
9. `1120`'s docs stop saying no change holds these files.

### The builder's plan for what is still to come

Read in the code, nothing of it built. It waits for `1097` and `1098`.

**The install.** One function, `installSiteCode(files)`, takes each file's text before and after, and answers done, refused or not yet; an undo is the same call with the two swapped. It installs the site's folder and each `extensions/<id>/` whose packages changed. After the commit it is a kind of work on `1097`'s journal, `site-packages`, with a mark that somebody is at it, the folder it needs, and a lock of its own, so that no other publish waits for it. A failed one isn't taken back by itself: it is tried again each minute, `crombolo health` and `status` say not to restart yet, and a person undoes it with `crombolo revert`. A small file in `.crombolo/` says it too, so that `crombolo start` finishes the install before it reads the config. Files edited on disk stay unlisted, as now.

**The trial before the commit,** in a temporary folder, outside any lock, ten minutes at most; past that the publish is refused with that as the reason.

**A scheduled publish that changes packages** is tried at three moments:

1. As the time is set. A failure refuses the scheduling.
2. With the rehearsal an hour before (`TRIED_BEFORE_MS`), beside the timer's loop. A failure is told as *cannot publish*, and it is tried at each look until it passes.
3. At its time, before the commit, whether or not 2 passed.

- *The claim* is renewed each minute for as long as the trial runs, as for any publish (`keepingClaim`), so no other server takes it after five minutes. The trial is a process of its own, so the timer that renews goes on.
- *Others due on that server.* Today they are published one after another, and one due later waits for every one due before it, on whichever server (`othersOf`). Were the trial in the loop, all of them would wait ten minutes for each such publish before them. So the trial at the time runs beside the loop too: the run takes the claim, starts the trial and goes on, and the publish follows when the trial ends. One due later passes one being tried where the two change nothing in common (`betweenScheduled` finds no conflict and no shared address) and it changes no packages: it is live at the next look, a minute late at most. One that touches the same things keeps its order and waits: ten minutes at most for each before it that is being tried.
- *Past an hour late* a publish is refused as *the site was down*. For one that waited behind trials that is untrue, so its hour counts from when nothing before it was being tried.
- *Told:* refused at its time, *not published*, with the install's reason. Live and late, nobody is sent anything; the change's line says how late. That is worked out after the trial, not as the run starts, as now.
- *A release* has one trial, of the packages as they stand with all of its workspaces published.

**Servers without a shared folder.** Each server's row says its folder's id (`placeOf`, `1097`), in a column of its own: migration `187`. A publish holding one of these files is refused where the servers now running name more than one folder. A server not seen within the time `liveNodes` uses doesn't count. One of an earlier release, or a `web` server, names no folder: what that means is to be settled with the tests for it.

**A deploy to servers that don't share a folder** publishes the rest and leaves the code out, named, as under `codeFromHost`. Built: see Implementation, part two.

**All the code a package carries** (decision 1) comes with the install, since extensions' `package.json` files are among it.

**The sentences are approved by the maintainer, 2026-12-31:** those of `published-code.ts`, of an import and a deploy that leave code out, and of a trial that refuses a publish. The one for servers that share no folder now ends “Put it on each server, as you do the rest of the site’s code.”

## Acceptance criteria

- [x] `crombolo site import` and `site apply` of a package with a changed `package.json`, config and a route stage all three in the change, and name none as left out. (`all-site-code-in-change`)
- [x] Publishing that change (`crombolo changes publish`, `workspace publish`) installs the packages and says a restart is needed; `crombolo status` says so until the site has started again. (`packages-installed`)
- [x] Undoing it (`crombolo revert`) puts the files and the installed packages back, and says a restart is needed. (`packages-installed`, `site-deploy-packages-cli`)
- [x] Where packages can't be installed, the publish is refused with nothing written. (`site-code-in-change`)
- [x] A package that doesn't exist, and a lockfile that doesn't match, refuse the publish with the reason and nothing written; a scheduled publish refused so tells whoever set it. (`packages-tried`, `packages-tried-at-their-time`)
- [x] A failed install leaves the site as it was, or is finished by the journal: a test stops it half way. (`packages-installed`; `restart.integration` for one finished before a real start)
- [x] Someone who is no administrator, with *Install code* and the right to publish, puts such a file in a workspace, publishes it and undoes it; an administrator does without *Install code*. (`site-code-in-change`, `one-set-of-permissions`)
- [x] Someone without *Install code* is refused, in words; a CI rule that may deploy publishes a change holding `package.json`. (`site-code-in-change`, `site-deploy-packages-cli`)
- [x] An undo installs an extension's own folder again as well as the site's. (`all-site-code-in-change`)
- [x] What decision 1 adds is held and published the same way. (`all-site-code-in-change`; files that aren't text are `1259`'s)
- [x] A site whose host installs its code: as decision 3 says, with a test of an import, a push and a workspace's own `site/` file. (`code-from-host`: an import, a deploy, a workspace pushed, a change sent, a workspace's file, and one held from before)
- [x] Several servers without a shared folder: as decision 2 says, with a test. (`servers-without-a-shared-folder`, `site-deploy-cli`)
- [x] The pairs and sequences of `938` publish and undo a change with a start-up file in it. (`operation-pairs-types-workspace`, `operation-sequences`)
- [x] `docs/workspaces.md`, `docs/content-transfer.md`, the release notes and their upgrade note say it.

## Implementation

**Part one.** What rests on neither `1097` nor `1098`. The criteria left open are part two's.

- **An import stages the config and `routes|jobs|middleware|handlers`** (`siteFileKey` in `change-transfer.ts`). `package.json` and the lockfile stay left out and named until a publish installs them: `isPackageFile` in that function is the one line to take out.
- **What a publish asks of these files** is decided in `published-code.ts`, from their texts before and after, with a table of cases (`tests/published-code.test.ts`). It is asked by a publish and its rehearsal (`node-operations.ts`) and by an undo (`changes-api.ts`).
- **A restart** is marked after the commit, as a step of the note the publish or undo leaves on `1097`'s journal (`code` in `main-files.ts`): a server that stopped first has it marked by another, and one that is starting reads the files as they are and marks nothing. The files themselves are still written before the commit, under `publish-journal.ts`, until `1098`. It is said by the publish, the undo, `crombolo health` and `crombolo status` (`restartPendingSays`).
- **Packages where `runtimeInstalls` is off:** a publish and an undo are refused with nothing written. A `package.json` changed only where no install reads it is not.
- **An import where `runtimeInstalls` is off** is refused only for what it would install itself: nothing for one left in a workspace, and all of its code for a deploy, one that publishes itself, or one written straight to the site (`installsRefused`). A deploy was refused only for what no change holds until `1119` put it back as 0.117.1 had it.
- **`codeFromHost`,** in code only. `installsElsewhere` couldn't mean it: it is a message and a link, set from the environment too, on sites that publish a config from a workspace today. A sent change is refused and not trimmed, because it is applied whole and recorded as applied. `crombolo push`, which replaces a site, writes none of this code on any site, so it needed nothing.
- **Who may** is an area of its own, `siteCode`, in `CHANGE_NEEDS`. The site's `schema.ts` and its user groups stay an administrator's.
- **An extension's own folder.** The test written first showed the fault: after `site revert`, the folder's `package.json` named the earlier package and the import's was still installed. The install and its undo now share `installFolders` (`bundle-code-install.ts`). It has been so since `326` (0.61.0). A change's own undo comes with the install.

**What a publish asked before,** tested before anything was changed: an administrator in a workspace, *Apply changes* and *Install code* for an import left as it came, and a CI rule published its own deploy with the config in it. An undo asked for an administrator.

**Part two.**

- **Migration `187`,** `server.place`: the id of the folder each server runs in. `serverPlaces` reads it apart from `liveNodes`, which `crombolo upgrade` calls before the column is there.
- **Servers that share no folder.** `folderShared` in `published-code.ts` says `shared`, `apart` or `unsaid` of the servers seen in the last minute. One of this release that names no folder counts as another folder; one of an earlier release makes it `unsaid`. A publish, its rehearsal and an undo that hold the site's own code are refused in the last two (`codeNotTaken`), each in its own words.
- **An import, an apply and a deploy** leave the code out where it is `apart` and publish the rest (`codeLeftOut` in `code-taken.ts`): `package.json` and all else under `code/` with it, as under `codeFromHost`. The answer has `codeLeftOut`, the files and the reason, on a dry run too. Beside a server of an earlier release (`unsaid`) nothing is left out and the publish refuses: it passes within minutes, and a file left out then would be missed by a deploy that says it succeeded.
- **The command** names each file and says why, and ends with success as it does with `codeFromHost`. A deploy that published said nothing of files left out under `codeFromHost` before this; it does now.
- **A change sent from another copy** is refused as a whole, since it is recorded there as applied whole, and so is a workspace someone put such a file in.
- **`crombolo workspace push` to a linked workspace, without `--yes`,** says what is held elsewhere: user groups and the site's own code (`heldElsewhere`). The check answered 200 before, where the push was then refused.

*What the tests written first showed:* publishes beside a server in another folder answered 200 and wrote the file; the linked check answered 200; a deploy there made a change that could not be published, its pages with it. A deploy whose code is already on the server that takes it was published before too (`servers-without-a-shared-folder`).
- **The trial.** `tryPackages` in `package-trial.ts` installs the package files as they would be after the publish in `.crombolo/trying/<id>/`, beside links to what an install reads of the site: `.npmrc`, `bunfig.toml`, folders named by `file:`, patches, and copies of its workspaces' `package.json`. `package-trials.ts` says which packages some workspaces change together, and in the publish's transaction that they are still those tried (`since`). A publish rehearses itself first, so that what else refuses it is said without the wait.
- **At its time.** The trial is beside the timer's loop (`trials-beside.ts`): who passes, who waits and who was missed are functions of their own, with tables. How late it was is worked out after the trial. One that passes and is refused waits for those before it, as what stops it may be that they aren't live yet.
- **A request that waits for a trial** isn't cut off: none from somebody signed in is, while it is answered (`1237`). The trial has a limit of its own.
- **An undo isn't tried** before it is made; the install answers for it.

*What the tests written first showed:* a package the registry hasn't, and a lockfile that doesn't match, were published and written; a time was given to one that could never be installed; at its time it went live.

**Part three: the install, and all the code a package carries.**

- **The install** is `installPackages` (`site-packages.ts`), behind which a host's own can come (`1226`). The publish and the undo note the folders in their transaction, as `site-packages` on the journal. It has no lock of the database, so no other publish waits for it. A lock file in the folder keeps two processes apart.
- **What follows a publish at once** (its audit entry, the workspace closed, mail) is done before the install (`made` in `node-operations.ts`): an install takes minutes, and a server stopped in it lost the entry. How late a scheduled publish was is worked out there too.
- **`crombolo start`** installs before each server it spawns, from `.crombolo/packages-wait.json`, as it has no database open and the config itself may import a package. It starts all the same where that fails.
- **A deploy** is told by the site that its packages aren't installed (`notInstalled`), and ends without restarting it.
- **All the code a package carries** is decided in `held-code.ts`: whatever isn't barred by `isNeverCode`, for what comes in a package; the site's fixed names and what its `crombolo.code` names, for one put in by hand.
- **Files edited on disk** are still listed nowhere, as planned.
- **What a start looks through.** For a stopped publish's files: the top of the site's folder, the four folders, and those `.crombolo/prepared-in.json` names, each without the folders in it. As first built it walked all of the site's folder.
  - *Timed* in docker with this repository as the site's folder: 3.9 s the first time and 2.2 s after, now 15 ms and 1 ms. A development start, by the `dashboard` test that makes one: 9.1 s, now 1.1 s.
  - *The note* is written before the first file, names only folders of the site a change may hold code in, whatever is written in it by hand, and goes when a look finds nothing left prepared.
  - *The same look before the files are compared with the site's list* is needed there, not only at a start: a second server in the folder would otherwise record the old files as changed by hand. It costs the same millisecond.
  - A server that ran this release's code from before the note leaves none. No release has that code, so an upgrade has no step for it.
- **A change from another site that takes a start-up file away** took it as nothing to do: a workspace was thought to have no such file. It is read from Main now (`change-transfer.ts`).
- **A package kept in the site** (`bundles/*.tgz`, named with `file:`) isn't text, so `1259` holds it. Until then, where `package.json` names one the site doesn't have, the trial refuses the publish, a deploy's too, as nothing held the file. In 0.117.0 the deploy wrote it.
- **`node_modules`** keeps what nothing asks for any more after an undo, as `bun install` leaves it.

*What the tests written first showed:* a publish of new packages wrote the files and installed nothing, and its undo too; an import left `package.json` and `src/` out and named them; the undo of a route, taken to a second site, left the route there; a deploy went on to restart a site whose packages weren't installed.

No migration in this part, and no new command: `changes publish`, `workspace publish`, `revert`, `site deploy` and `start` do it.
