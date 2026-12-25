# 824 — The Marketplace installs through the host

**Epic:** G — Trusting and extending bundles · **Priority:** should · **Size:** L · **Release:** 0.112.0
**Depends on:** 181, 332, 346

## Story

As someone who runs a site on several servers, or on servers whose disks don't last, I want the Marketplace and
Installed screens to work as they do on one server, with my own code putting the files in place, so that people add,
upgrade and remove extensions where they already work instead of being sent somewhere else.

## Context

Read in the code at 0.112.0:

- **With `runtimeInstalls` off,** the Marketplace lists packages and installs none. It shows the `bun add` line, or
  `installsElsewhere`'s message and link (181), and Installed has no *Uninstall*. The server refuses too: `marketplace.ts`
  (`refusedHere`), and `remote.ts` with 409 `installs-elsewhere`.
- **A host can put an extension's files in place itself** with `installExtension` and `removeExtension` (332). What is
  missing is the way from the back office's buttons to the host.
- **Those two grant nothing,** on purpose (332). A grant is a row in the site's database (`bundle-grants.ts`), or the config's
  own `extensions.<id>.grant`. A host has no function that records what a person agreed to.
- **Removing is mostly the CMS's work.** `bundleAdmin.uninstall` puts content back, stops the extension, forgets its grant
  and settings, moves its items to the recycle bin and may drop its tables. Only deleting the files is the host's.
- **A granted extension starts without a restart, on every node** (346). A new version of one with server code waits for one.

## Decided (2026-12-25)

1. **Crombolo grants, the host moves files.** Crombolo keeps what the person agreed to: the permissions, the exact version and its
   integrity, the layout and other settings, and whether to add the content. When the host says it is ready, Crombolo checks what
   arrived against that, grants exactly it and starts the extension. Anything else that arrived stays ungranted, and the screen
   says why. No public function grants.
2. **A removal deletes the files first.** Crombolo turns the extension off and asks the host. Only once the host is done does it
   take back the grant and settings, and the content and data where the person chose that. If the host refuses or fails, nothing
   is lost, and the extension can be turned on again or removed again.
3. **A host that stops answering:** both.
   - The screen shows since when, and someone who may install extensions can give up on the job.
   - A job also fails by itself after 30 minutes with no answer. The host sets another limit in the config. An answer, *working*
     included, starts the time again, so a slow job that answers is never cut off.
   - Either way a later *done* grants nothing and removes nothing more.

**Chosen as usual practice:**

- **One job at a time for each extension.** Different extensions may be under way together; a host that wants one at a time refuses
  or waits.
- **No cancelling:** the host may be part-way through.
- ***Done* means ready to start:** the files are on every server, and what the host makes for it, such as the owner of its tables (321),
  is there. Crombolo grants on *done*, not when the first server finds the files. A server that has not got them yet starts it once it has.
- **A restart is the host's to do.** Where new code needs one, the host is told once the grant is recorded, and the job is finished only
  after it. The job outlives the restart.
- **Files the host changes by itself,** such as putting back an earlier set, are taken as they are found. A job they overtake ends by
  the rules above, never staying under way for ever.
- **A packed `.tgz` never reaches the host.** The back office takes none, and the command line refuses one with `--profile` already.
- **Before a removal starts,** it is checked that the content can be put back. If it still can't be once the files are gone, the
  screen says so.

## Plan

1. **The handler,** in the config beside `installsElsewhere`: install, upgrade, remove, how a job stands, and restart. Each is given the
   job's id, so asking twice for the same job is safe, and who asked. The first three answer accepted, or refused with reasons.
   How it stands is working with a line of text, done, or failed with reasons.
2. **The jobs** in a table of their own, by a migration: the extension, what was asked and agreed, who asked, where it stands, the last
   answer and when it came. One server at a time asks the host, and a change is told to every open back office.
3. **`bundleAdmin`** splits what it does before the files, the files, and what it does after, so that a site with no handler runs the
   three together as today and one with a handler runs them around the job.
4. **The routes** of the back office and of the remote's `bundle-manage` answer a job in place of a result where there is a handler.
5. **The screens:** drawn as artboards 57, 58 and 59 (on a phone), approved 2026-12-25, with working, no answer since, refused, failed and given up on, in Marketplace and Installed.
6. **The command line,** below.

**Optional, if it fits:** a short line for each installed extension, given by the host and shown on Installed.

**Not in it:** an extension for one workspace (454 stays abandoned); any change for a site with `runtimeInstalls` on, or with it off and
no handler; the restart notice after a change of settings, which is 825.

## Acceptance criteria

- [x] The design is approved, and the screens are as drawn.
- [x] On a phone the Marketplace's cards stack in one column, and in Installed the details sit under the list, with nothing cut off or scrolling sideways.
- [x] With a handler and `runtimeInstalls` off, someone with the right to installs, upgrades and removes an extension from the back
      office. The handler is given the name, the exact version, the integrity, the job's id and who asked. Neither the `bun add` line
      nor the `installsElsewhere` link is shown.
- [x] Without the right, the consent or a signature the site takes, the handler is never called.
- [x] What is granted is exactly what was agreed, and only once the host says done. Another version, or one asking for more, is not granted.
- [x] A removal the host refuses or fails leaves the grant, settings, content and data as they were, and the extension can be turned on again.
- [x] What is under way is seen by another person, on another server, after a reload and after a restart.
- [x] A job with no answer says since when, can be given up on, and fails by itself after the limit. One that answers *working* does not.
      A *done* after either grants nothing.
- [x] A second job for the same extension is refused, saying that one is under way.
- [x] A refusal and a failure show the host's reasons as given, as text and never as markup.
- [x] The CMS changes nothing in the site's folder for an install, an upgrade or the files of a removal.
- [x] **The command line,** each in the CLI reference and run by a test, with `-o json`, refusals and exit codes included:
  - `crombolo extension install`, `upgrade` and `uninstall` with `--profile` go through the handler, wait and say how it ended.
    `--timeout` stops the waiting and leaves the job.
  - `crombolo extension jobs` lists what is under way, and `crombolo extension give-up <name>` gives up on one, here and with `--profile`.
  - In a site's own folder the first three install there, as now.
- [x] An older command line against a site with a handler shows a message that makes sense.
- [x] A site without a handler behaves as before.
- [x] The audit log names the person, and says that the host carried it out; giving up is in it too.
- [x] The handler and its types are in the supported API, with an example in `docs/bundles.md`. `docs/remote-protocol.md`,
      `docs/configuration.md` and the release notes say it.
- [ ] Tests on SQLite and Postgres, with two servers on one database, and a browser test.

## Implementation

- **The handler** is `installsThrough` in the config, typed `ExtensionHost` (`extension-handler.ts`), read only while
  `runtimeInstalls` is off.
- **Migration 171** adds `extension_job`. Two unique columns, null once a job has ended, let one be under way for each extension.
- **The runner** (`extension-jobs.ts`) claims a job with a lease, asks the host outside any transaction, ten seconds a call, and
  holds each change to its claim. Every server looks every five seconds while one is under way, every 30 otherwise.
- **What is done around the files** is `host-installs.ts`; `bundleAdmin` uses it where there is a handler.
- **The settings agreed to** wait sealed with the site's secret key, and leave the job as it ends.
- **The remote** has the capability `extension-jobs`. The host's own refusal is 409 `host-refused`.
- **The latest job of each extension is kept;** one that ended 30 days ago goes when another starts.
- **On a phone** the Extensions tool takes away the back office's own least width of 920 px while it is open. "Extensions changed" sits
  at the foot of a narrow screen, so the bar at the top fits.
- **A refused removal** on a site that installs elsewhere no longer takes the grant, settings and content before refusing.
- **Open:** the browser test and the tests on Postgres run in CI. The optional line for each extension was left out.
