# 1285 — A type that is broken in Main can be mended, and stops no other type being saved

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1119

## Story

As a developer on a site that an earlier release left with a broken type, I want to mend it after the upgrade, and to go on saving other types meanwhile, so that the upgrade doesn't leave the site's types shut.

## Context

Found on 2027-01-01 while 1119's tests were converted (`composed-types`).

A workspace's types are built from its files before a type is saved there (`ensureBuilt`, `workspace-schema.ts`). Where Main already holds a type that can't be built, that build is refused, so the save that would mend it never runs, and no type can be saved in any workspace of that site. Until 1119 such a type was mended by saving it in Main, which 1119 refuses.

Two cases an earlier release could leave, both seen as failing tests on 1119's branch, SQLite:

- a type with no file: "leaflet is still in use, so it can't be removed.";
- a form's type composed of a page type: "`news` is a page type, and this takes compositions".

**Read, not tried:** the mended file written into a workspace, or onto the site's disk, should get through, as the build then has it. A type's file broken by hand or pushed as code would shut the types the same way.

It is of a kind with `1283`: what was broken before stops work that brings nothing wrong.

## Plan

Each of these four was decided by the coordinator on 2027-01-01. The second changes what the story first promised, and the maintainer confirmed it the same day.

1. **What Main alone has broken is left out of a workspace's build.** The type keeps the row Main has, as `1166` does for a type whose alias can't name a file, and the answer names the file left out. A problem in a file the workspace changed, or one that its change causes in another file, is refused as now; so is a change that makes Main's broken file worse.
   *Not taken:* laying the save's own file over the workspace's before the build. That mends the broken type, but every other type stays shut until somebody does.
2. **The start stays as it is.** A problem in the definitions stops it, on purpose (`SchemaBootError`, `schema.ts`), and `crombolo upgrade check` names the file and what to take out of it. What the start does is kept in one place, so that another answer changes only that.
   *Not taken:* starting with definitions that can't be used, as the first criterion had it. A site would then run on types its files don't say.
3. **A type with no file is given none at the start.** It stays as Main has it and `upgrade check` names it. It gets its file when it is next saved and published. `upgrade check --fix` writes one only where files and database are otherwise in step.
   *Not taken:* writing the file as the site starts. A missing file is also how a deployment deletes a type, so a start could bring back one that was taken away.
4. **The rule of 1 holds at a publish too.** A publish takes all of Main's definitions in again, so a sound type is published beside a broken one, and a type with no file is not retired by somebody else's publish. `1283` has the same rule for components and routes.
   *Not taken:* leaving this to `1283`, as a type could then be saved in a workspace and never published.
5. **`crombolo health` names a type file that would stop the next start, while the site runs** (added by the maintainer, 2027-01-01). It is a warning, by the start's own check, and changes nothing. `/health` stays as it is, so that no host restarts a running site because of a file that would then keep it down.

**To be tried first, each with a failing test** (told by `1119`'s builder):

- a workspace has to have a way out with the files, and none is shown without them;
- a workspace opened before the mend stays refused, though the files on disk are right;
- the two ways through named under Context: the docs say which works.

## Acceptance criteria

- [x] A site with a type that has no file starts on this release, and a type can be saved in a workspace there. One whose definitions have a problem does not start, and `crombolo upgrade check` names the file and what to take out of it.
- [x] Each broken type is named by `crombolo upgrade check` with what to do, and then mended in a workspace and published.
- [x] A type's file broken on disk in Main stops no other type being saved in a workspace, or published, and the answer names the broken file.
- [x] A save that breaks a type is refused as now, and so is one that makes Main's broken file worse.
- [x] A type with no file that nothing uses is not retired by a publish of something else.
- [x] A type taken away by a deployment is not brought back by a start.
- [x] `upgrade check --fix` writes the file of a type that has none only where files and database are otherwise in step.
- [x] A `crombolo` command for each: `crombolo types` commands with `--workspace`, and `upgrade check`, with tests.
- [x] `crombolo health`, `-o json` too, and *Settings → Health Check* name a file that would stop the next start, with its problem and what to do, as a warning, and change nothing. The command exits 0 and `/health` answers 200. Tried on a hosted site, and on one with `CROMBOLO_SYNC_SCHEMA_AT_BOOT=false`, where such a file stops nothing and isn't named.
- [x] A save that writes over a file that can't be read says that its comments are lost.
- [x] The upgrade notes say what a site with such a type sees and does.

**As first written,** the first two criteria were: "A site as an earlier release could leave it, with each of the two cases, starts on this release, and a type can be saved in a workspace there", and "Each broken type is mended by the upgrade, or named by `crombolo upgrade check` with what to do, and then mended in a workspace and published". They were changed because a problem in the definitions stops a start on purpose, and because a file written at a start could bring back a type that was deleted (2 and 3 above).

## What the tests showed first

On `1119`'s code, SQLite:

- With a type's file that can't be read, or a form's type composed of a page type, every save of a type in a workspace was refused (409, "The workspace can't be saved"), the one that would mend it and one in a workspace opened before the file was mended on disk included. So the mended file never got through from a workspace, and only mending it on disk before the workspace was opened did.
- With a type that has no file, a type in use refused every save ("story is still in use, so it can't be removed."). One that nothing used was taken away by somebody else's publish. Deleting it in a workspace was a 404.
- `crombolo upgrade check` said nothing of a type with no file, and told of a broken one without naming its file.
- Nothing in `crombolo health` told of a file that the next start would stop at.

## What was built

- **The rule** is `besideBroken` (`packages/server/src/definitions-beside.ts`), which uses `1283`'s `brokenBefore`. `beside` (`workspace-schema.ts`) reads for it, and is asked by a workspace's build, a publish's plan and the publish itself.
- **Left out** means that the type is taken as the database has it. Leaving it out altogether would have broken every type composed of it. Only types and data types are left out: a broken file of languages, settings, user groups or workflows refuses as before, since leaving one out could take away what it says.
- **A workspace opened before the mend** kept its own copy of the broken file. A file that it hasn't changed is now read as Main has it.
- **Mending** needs only a save of the broken type, in the back office too. A file that can't be read is written afresh in the same folder, as the kind of type its text says it is. Comments in it are lost, and the save says so (`writtenAfresh`, in `Umb-Notifications`, which the back office shows). A file that can be read, such as the form's type, is changed in place and keeps them.
- **A type with no file** that is deleted in a workspace is noted by its key, as `1166` does for one whose alias can't name a file.
- **The start** is unchanged: `takenAtStart` in `schema.ts` is the one place that decides it.
- **Health** asks `nextStart`, which runs `takenAtStart` without writing: the check *Type files*, in the group *Site*. `docs/diagnostics.md` has its words, its exit code and its cost.
- **The command line** reads the site's files as a start does, so a command in the site's folder is refused while a file is broken, naming it. With a type that has no file, its commands work.

**The pairs of `938`:** none is added, for the reason `1283` gives.

**The words,** approved by the maintainer on 2027-01-01:

- *<file> is broken, so the site keeps the type as it was: <problem>* (`leftOutWords`)
- *<file> couldn’t be read, so it was written again from what you saved. Any comments in it are gone.* (`writtenAfresh`)
- `upgrade check` (`typeWithNoFileLine`): *"<name>" has no file. Run again with `--fix` to write <file>*; *"<name>" had no file: wrote <file>*; *"<name>" has no file, and `--fix` can't write it because the site's files have changed. Save the type and publish it, or delete it.*
