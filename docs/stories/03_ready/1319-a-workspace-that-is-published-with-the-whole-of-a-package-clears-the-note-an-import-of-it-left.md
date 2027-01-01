# 1319 — A workspace that is published with the whole of a package clears the note an import of it left

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1119

## Story

As someone who hosts a site that was upgraded, I want an import that was cut short before the upgrade to be cleared by importing its package again, so that `crombolo health` stops naming it.

## Context

**The site it happens to:** one upgraded from 0.117 or earlier, where an import that wasn't a whole replace was killed once its content was in, and the folder that held its files is gone, as in a container of its own. Its content is there and its files aren't.

**What is said of it:** a note in the database says that there is something left. `crombolo health` names it under "Work cut short": "The import X was cut short: its content is in, and not all of its files. Start the server that has the folder .crombolo/transfer/X, which finishes it." Each server logs an error every minute. That folder is gone, so no server can.

**What no longer helps, and why:** story 1295 lets an import of the same package clear the note, as its files are in with the later import's. Only an import that is written to Main does so. Since story 1119 an ordinary import goes into a workspace. It leaves no note and clears none, and neither does publishing that workspace (by reading).

**What is left:** replacing the whole site, which takes everything else on it too.

**Undoing the import** doesn't clear its note either, by reading: only the import's own finish deletes it. This is being tried, on 0.117.1 too, with the folder gone, there, and back after the undo. Where a server then puts in files of an import that was undone, this story mends that as well, and its priority changes.

**Read with story 1295.** Its part D is undecided: a command that clears such a note, if the maintainer takes it. That would be one more way out, for someone who doesn't want to import again. The two are to be read together.

## Plan

1. A workspace that an import filled remembers which package it came from already (`ChangeSourceRepository.bundleOf`), until it is published.
2. It doesn't remember whether the whole of the package went in. Member types and workflows are left out of every change, and so is a site's code where its host delivers it. The staging knows which files it left out (`leftOut`), and keeps in the same row whether there were any.
3. Publishing a workspace that holds the whole clears the notes of earlier imports of that package, in the publish's own transaction, by story 1295's rule (`overtakes`, `import-overtaken.ts`) with what the later one brought. It remembers each one cleared, as 1295 does, so that a folder that comes back puts no file over the newer ones.
4. What people changed in the workspace before they published it doesn't matter: what they published is what they want there.
5. An import that finds everything here already opens no workspace, so there is nothing to publish. It clears the note itself, as nothing is left to put in.
6. An import that somebody is still finishing is left alone.

**To be settled as the story starts:** a package with member types or workflows that differ from the site's is never whole in a workspace. Its note stays, unless what was left out is the same here by then. What is said of it has to name what is missing.

## Acceptance criteria

- [ ] A site has the note of an import of 0.117.1, as that release wrote it, and no folder. The same package is imported into a workspace, and that is published. Its files are in, and `crombolo health` no longer names the import. The test fails first.
- [ ] Until it is published the note stays, and so it does where the workspace is discarded or its publish is refused or cut short.
- [ ] A workspace of another package doesn't clear it, nor one that left something of the package out that differs here.
- [ ] An import that changes nothing here clears the note, and says so.
- [ ] A publish that clears a note says so in its answer and in the log, in the words that story 1295 has.
- [ ] A server on which the earlier import's folder comes back puts none of its files in place.
- [ ] Undoing the publish puts back what it changed, and doesn't bring the note back.
- [ ] By command: `crombolo site apply`, then `crombolo workspace publish`; and `crombolo site deploy`, which publishes its own change.
- [ ] `docs/content-transfer.md`, "Cut short", says so, in place of naming the replace alone.
- [ ] SQLite and Postgres.

## Until then

The docs and 0.118.0's upgrade note name the way there is. Provisional words for the release notes, under *Upgrading*:

> If `crombolo health` names an import that was cut short before the upgrade, and the folder it names is gone, importing the same package again no longer clears it, as an import goes into a workspace now. Importing it again and publishing the workspace puts its files in, but `crombolo health` goes on naming it. Only replacing the whole site clears it (1319).
