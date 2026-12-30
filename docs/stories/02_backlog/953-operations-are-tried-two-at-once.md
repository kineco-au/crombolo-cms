# 953 — Operations are tried two at once

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 938, 940, 1124

## Story

As one of several people working on a site, I want what I do to work while somebody else does something to the same item, so that neither of us loses work or is shown a server error.

## Context

Asked for by the maintainer, 2026-12-28, for the stability release. `938` tries one step after another. Story `081`’s load test has several writers save, publish, move,
sort and delete pages in Main at once, and then checks the tree. It doesn’t reach workspaces, their publishes, undo, imports, media or the Library, and `907`
was a fault of two servers publishing.

## Plan

1. **`938`’s pairs with both steps sent at the same moment,** by two people on one server, and on Postgres on two servers.
2. **Judged by `938`’s rules** and the damage check of `940`: each step works whole or is refused with a reason a person can act on, such as *somebody else
   changed this*, and the site is as if one had gone first.
3. **The slow ones against the rest:** a workspace’s publish, an import, an undo and emptying the bin, each while pages are saved and published.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Built after `1124`, so that it is written once, for a site whose Main is read only.

## Acceptance criteria

- [ ] Every pair that makes sense at once is tried on the same item, its parent or its child, or is on a list with why not.
- [ ] No answer is a server error, nothing is half done, and what is left is what one order of the two would leave.
- [ ] Two servers are tried on Postgres on release builds; one server on SQLite on every push for a share of the pairs.
- [ ] A failure prints its pair and can be run again by name.
- [ ] The tests are committed failing before any fix. Every fault found is fixed in 0.117.0, here or in a story of its own.
- [ ] No new `crombolo` command: nothing a site does changes. `docs/testing.md` says so, with the time it adds measured and written here.
