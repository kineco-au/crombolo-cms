# 1350 — An import straight into Main is all or nothing

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1099, 1157, 1284

## Story

As someone who runs a site, I want every import to go in whole or not at all, whatever stops it, so that I never have a half-finished import to understand or repair.

## Context

Asked for by the maintainer, 2027-01-01, while the words of `1284` were decided: "Imports should also be all or nothing - writing test cases for half finished import seems unnecessary".

Since 0.118.0 most imports go into a change, with their files in the database, and are live once it is published. A publish cut short can be finished from there. Four kinds are still written straight into Main (`writtenToMain`, `packages/server/src/import-to-main.ts`):

- a new site's first content
- what of a deploy no change holds, such as member types and workflows
- an extension's own content, which goes in with its code
- a whole site put in the place of another in one act

Each commits its content first and puts its files in place after. Its files are in a folder of one server meanwhile. Stopped between the two, it is finished by a server that has that folder. Where the folder is gone nobody can finish it, and it has to be imported again or reverted.

`1284`, `1290`, `1294`, `1295` and `1322` each deal with a part of that: what was saved meanwhile, a lost lock, a folder that is gone, an undo of something half in. **Decided:** 0.118.0 has `1284` as it was built, and no more cases are added to it. This story takes away the need for them.

## Plan, provisional

1. **Nothing is committed until whoever finishes it can reach its files.** Text files go in the database and larger ones in the media store by their hash, as `1157` decided for a publish. Large files never go in the database.
2. **The four kinds are made and published as a change is,** with the one way a publish puts its files in place. What a change can't hold today is listed first, kind by kind: member types, workflows, an extension's code.
3. **Any server finishes it,** and every write that needs the files waits for that.
4. **What is left over goes:** the import's own way of finishing, its refusals for a folder that is gone, the revert of an import that is half in, and their messages and tests.
5. **An import that an earlier release left half done** is finished or ended once, at the upgrade.

## To decide

- Whether a new site's first content becomes a change, or stays one act with its files kept in the same way.
- Whether an extension's content waits to be published, as everything else does.

## Acceptance criteria

- [ ] Each of the four, stopped at each step on SQLite and Postgres: afterwards the site has all of it or none, with nothing to do by hand.
- [ ] The same where the server that began it never comes back and its folder is gone.
- [ ] A file, a type and a language saved while each runs is there afterwards.
- [ ] No message tells anybody that an import is unfinished and what to do about it, but for one that an earlier release left.
- [ ] `importing.json` and what reads it are gone, with the tests of half-finished states that can't come about any more.
- [ ] No command is added. The four are in the pairs and sequences of 938, with a stop.
- [ ] `docs/content-transfer.md`, “Cut short”, and the release notes say it.
