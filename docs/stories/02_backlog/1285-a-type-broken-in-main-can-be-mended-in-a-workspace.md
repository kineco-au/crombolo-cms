# 1285 — A type that is broken in Main can be mended, and stops no other type being saved

**Epic:** T — Types and templates · **Priority:** must · **Size:** to be sized · **Release:** 0.118.0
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

1. **The upgrade mends what an earlier release left where it can:** a type that could have a file and has none is given it as the site starts. For what it can't mend, `crombolo upgrade check` names the file and what to take out of it.
2. **Try the two ways through** named above, and say in the docs which works.
3. **A save in a workspace is not stopped by a type that is broken in Main already,** where the save itself is sound: either the save's own file is laid over the workspace's before it is built, or the build leaves out what Main has broken and says so. The builder says which, with its size and what it changes in the order of a type's save, before building it.

## Acceptance criteria

- [ ] A site as an earlier release could leave it, with each of the two cases, starts on this release, and a type can be saved in a workspace there.
- [ ] Each broken type is mended by the upgrade, or named by `crombolo upgrade check` with what to do, and then mended in a workspace and published.
- [ ] A type's file broken on disk in Main stops no other type being saved in a workspace, and the answer names the broken file.
- [ ] A save that breaks a type is refused as now.
- [ ] A `crombolo` command for each: `crombolo types` commands with `--workspace`, and `upgrade check`, with tests.
- [ ] The upgrade notes say what a site with such a type sees and does.
