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

## Acceptance criteria

- [ ] `crombolo site import` and `site apply` of a package with a changed `package.json`, config and a route stage all three in the change, and name none as left out.
- [ ] Publishing that change (`crombolo changes publish`, `workspace publish`) installs the packages and says a restart is needed; `crombolo status` says so until the site has started again.
- [ ] Undoing it (`crombolo revert`) puts the files and the installed packages back, and says a restart is needed.
- [ ] Where packages can't be installed, the publish is refused with nothing written.
- [ ] A package that doesn't exist, and a lockfile that doesn't match, refuse the publish with the reason and nothing written; a scheduled publish refused so tells whoever set it.
- [ ] A failed install leaves the site as it was, or is finished by the journal: a test stops it half way.
- [ ] Someone who is no administrator, with *Install code* and the right to publish, puts such a file in a workspace, publishes it and undoes it; an administrator does without *Install code*.
- [ ] Someone without *Install code* is refused, in words; a CI rule that may deploy publishes a change holding `package.json`.
- [ ] An undo installs an extension's own folder again as well as the site's.
- [ ] What decision 1 adds is held and published the same way.
- [ ] A site whose host installs its code: as decision 3 says, with a test of an import, a push and a workspace's own `site/` file.
- [ ] Several servers without a shared folder: as decision 2 says, with a test.
- [ ] The pairs and sequences of `938` publish and undo a change with a start-up file in it.
- [ ] `docs/workspaces.md`, `docs/content-transfer.md`, the release notes and their upgrade note say it.
