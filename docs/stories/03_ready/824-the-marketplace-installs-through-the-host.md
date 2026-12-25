# 824 — The Marketplace installs through the host

**Epic:** G — Trusting and extending bundles · **Priority:** should · **Size:** L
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

## Proposed

1. **A handler in the config,** in code, beside `installsElsewhere`. It takes *install* (name, exact version, integrity),
   *upgrade* (the same) and *remove* (name), each with who asked, and answers accepted, or refused with reasons shown as they are.
2. **The host moves files and nothing else. The CMS keeps the rest:**
   - Before the call it checks the person's rights, the package, its signature and the consent, as now.
   - It keeps what was agreed: the permissions, the version, the layout and other settings, and whether to add the content.
   - Once the files are there it checks that they are what was agreed to, then grants exactly that and starts the extension.
     Anything else that arrived is left ungranted, and the screen says why.
   - Removing does its own steps, as now, with the host's in place of deleting the files.
3. **Accepting is not finishing.** The work may take minutes and outlive the request or the server. What is under way is kept in the
   database, and the CMS asks the host how it stands: working, with a line of text; done; or failed, with reasons. Everyone who opens the
   screens sees it, after a reload and on any node.
4. **With a handler,** *Install*, *Upgrade* and *Uninstall* are shown though `runtimeInstalls` is off, with the same consent, upgrade
   preview and words about what removing does. Neither the `bun add` line nor the link is.
5. **One way in:** the remote's `bundle-manage` and the command line against a running site go through the same handler.
6. **The audit log** names the person, and says that the host carried it out.
7. **Optional:** a short line for each installed extension, given by the host and shown on Installed.

**Not in it:** an extension for one workspace (454 stays abandoned), and any change for a site with `runtimeInstalls` on, or with
it off and no handler.

## To decide when it is planned

- **Who records the grant.** Proposed above: the CMS, from what the person agreed to. The request had the host do it, which
  would need a new public function for granting, and would trust the host to grant no more than was agreed.
- **How a removal is ordered** when the host fails after the content is put back and the grant is gone: ask the host first, or
  leave the extension stopped and say so.
- **Whether two may be under way at once,** and whether one can be cancelled.
- **How long the CMS goes on asking** a host that says nothing, and what it says then.
- **A file (`.tgz`)** uploaded in place of a package's name: passed to the host, or refused with a handler.
- **Settings of an extension with server code.** They are kept in the database, but are read when its process starts, and the notice
  of a restart is a file on the one node that saved them (`restart-pending.ts`). So on several nodes the others are not told.
  Turning one off and on does reach every node. Mend it here, or in a story of its own.
- **The design board** for what is under way, refused and failed, before any of it is built.

## Acceptance criteria

- [ ] With a handler and `runtimeInstalls` off, someone with the right to installs, upgrades and removes an extension from the back
      office, and the handler is given the name, the exact version, the integrity and who asked.
- [ ] Without the right, or without the consent, the handler is never called.
- [ ] What is granted is exactly what was agreed. Another version, or one asking for more, is not granted.
- [ ] What is under way is seen by another person, on another node, after a reload and after a restart.
- [ ] A refusal and a failure show the host's reasons as given, as text and never as markup.
- [ ] The CMS writes nothing to the site's folder for any of these.
- [ ] Removing says and does what it does now, its choices about content and data included.
- [ ] **The command line:** `crombolo extension install`, `upgrade` and `uninstall` with `--profile` go through the handler, wait for
      it and say how it ended, with `-o json`. A command that shows what is under way. In the CLI reference, each run by a test.
- [ ] In a site's own folder those commands install there, as now.
- [ ] A site without a handler behaves as before, and an older command line against a site with one is told something it can show.
- [ ] The audit log names the person and the host.
- [ ] The handler and its types are part of the supported API, with an example in `docs/bundles.md`; `docs/remote-protocol.md`
      and the release notes say it.
- [ ] Tests on SQLite and Postgres, with two nodes on one database, and a browser test.
