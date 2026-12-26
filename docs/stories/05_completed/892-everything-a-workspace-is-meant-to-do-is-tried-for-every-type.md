# 892 — Everything a workspace is meant to do is tried, for every type

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.116.0
**Depends on:** 375

## Story

As someone working in a workspace, I want everything it offers to work on what I made there as well as on what was there before, so that I don't
find out half way through that something can't be moved, deleted or published.

## Context

Asked for by the maintainer, 2026-12-26, after `891`: a picture added in a workspace could not be moved or deleted there, and no test had tried. One list,
`WORKSPACE_OPERATIONS`, names what a workspace supports. A test holds the operations on types to being on a list; none holds every operation to
working, and the tests there are mostly act on Main's items.

**Decided** (2026-12-26): the tests are written first, and then what fails is fixed, in this release.

**What the tests found** (2026-12-26, of 394 on SQLite, 134 failing before any fix), all to be fixed here:

- **Something is lost:** a dictionary name used again after a rename or delete, or two traded, isn't published; a component, stylesheet or script renamed to its own name
  is removed; the order media and Library items were put in isn't published. The publish says it worked.
- **Something goes astray:** a dictionary item moved under one that isn't there; `media folder new` under a folder made or renamed there makes it elsewhere.
- **What was made there can't be acted on:** media moved, binned or deleted, and a page deleted (`891`); a page type given its template; who may see a media folder;
  `forms remove`.
- **What was made there isn't found:** Library items in their tree and by path, siblings, the components tree, blueprints offered, what a type is used by and allowed under.
- **What is in use is not seen to be:** a type made there answers an error on deleting, and a data type of Main's goes without a word.
- **Late:** search and sharing settings are the old ones for up to ten seconds after a publish.

## Acceptance criteria

- [x] Every operation on the list is tried on an item made in the workspace, on one of Main's it hasn't touched and on one of Main's it has changed,
      for every type that has it.
- [x] Each is judged by what it did: read back in the workspace, Main and another workspace unchanged, and Main the same as the workspace once
      published.
- [x] The tests are committed failing, before any fix, and each failure is then fixed, or is a limit decided before that is refused with its reason.
- [x] An operation added to the list without being tried fails the suite.
- [x] The same is tried with the command line's `--workspace`.
- [x] No new command. The docs say what changed, with tests on SQLite and Postgres and release notes.
