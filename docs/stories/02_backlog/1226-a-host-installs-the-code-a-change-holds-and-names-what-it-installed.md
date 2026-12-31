# 1226 — A host installs the code a change holds, and names what it installed

**Epic:** G — Trusting and extending bundles · **Priority:** should · **Size:** L · **Release:** 0.120.0
**Depends on:** 1220, 1222

## Story

As someone who hosts sites, I want a publish that changes a site's code to hand the installing to me and wait for my answer, so that content never goes live against code that isn't running, and a second site runs the build the first one tried.

## Context

Asked for by people who host Crombolo, 2026-12-31, as their own maintainer's decided position: a change may hold config, packages and server code, provided the host does the installing. **Written as a story for 0.120.0 at the maintainer's word the same day.**

In 0.118.0 a change holds these files (`1220`). On a site that installs its own code, the publish installs after it commits and says a restart is needed. A site whose host installs its code says so in a setting, and there these files stay out of every change and are named. That is enough for such hosts to go on as they do, and it leaves their sites as the one place a change doesn't hold everything.

A publish that writes and installs on the server can't work where servers are replaced, share no site directory and install nothing while running. A change that holds the files as the record, with the install handed to the host, can. `installsThrough` (story `824`) already hands a host the installing of extensions (`ExtensionHost` in `extension-handler.ts`: install, upgrade, remove, status, restart, with an answer of done, refused or not yet).

`1220` leaves the install, its undo and the mark of a restart behind one function that takes a change's files and answers done, refused or not yet, so that this story changes what answers it and not the publish.

**To be decided by the maintainer** when it is planned:

1. **Whether a publish may wait minutes for a build.** Asked before the commit, the publish stays open while the host builds. The other way is a publish in two steps: asked, then finished when the host answers.
2. **What a site does with a change whose build its host doesn't have:** refused, or handed the files to build again.
3. **Whether the setting of `1220` stays,** for a host that wants code out of changes altogether, or goes once this is in.

## Plan

An outline, to be planned with people who host Crombolo before it is built.

1. **A host install step,** in code only, beside `installsThrough`. At publish the site hands it the change's config, `package.json`, lockfile and server code, and writes none of them itself. It answers done, refused in words, or not yet.
2. **Asked before the commit.** A build that fails refuses the publish with the host's words and nothing written. A site that installs its own code goes on installing after the commit, as `1220` built it.
3. **A name for what was installed.** The host returns an identifier, kept with the change and sent with it to another site (a change file, a linked workspace, `changes/since`), where that site's host is asked for the same one. Undoing the change asks the host for the one before.
4. **The restart is the host's.** Where a host installs, the site marks no restart as needed, and `status` and `/health` say what the host last answered.
5. **Who may publish such a change** is as in `1220`.
6. **The journal** (`1097`) holds a publish that was asked and not answered, and finishes or takes it back by the host's answer.

## Acceptance criteria

- [ ] On a site with a host install step, publishing a change that holds `package.json` and a route hands both to the host and writes neither; the content goes live only after the host answers done.
- [ ] A host that refuses: the publish is refused with its words, and the site is as it was.
- [ ] A host that answers not yet: as decision 1 says, with a test of a server stopped while it waits.
- [ ] The identifier the host returns is on the change, in `crombolo changes show`, and travels in a change file, a linked workspace and `changes/since`; the receiving site's host is asked for it.
- [ ] `crombolo revert` of such a change asks the host for the identifier before it, and is refused where the host refuses.
- [ ] No restart is marked by the site where a host installs.
- [ ] A site without the step publishes as `1220` left it: a test for each.
- [ ] The step is in the supported API with its notes (`bun run generate`), and `docs/bundles.md`, where `installsThrough` is described, says it.
- [ ] The pairs and sequences of `938` publish and undo such a change against a host that answers each way.
- [ ] The release notes have it, with what a host must do to take it up.
