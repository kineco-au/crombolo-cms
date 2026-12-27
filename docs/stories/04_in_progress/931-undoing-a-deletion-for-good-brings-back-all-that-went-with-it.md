# 931 — Undoing a deletion for good brings back all that went with it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 895, 926

## Story

As someone who undoes a deletion, I want everything that was below what was deleted to come back with it,
so that undoing it leaves the site as it was.

## Context

Found by `926`: a page deleted for good by a workspace's publish came back on its own when the publish was undone, and the pages below it were lost, unsaid.
A change kept only the item at the top. A Library item deleted straight in Main makes no change at all, which is `930`'s.

## Acceptance criteria

- [ ] Tests first. A page, and a media folder, with items two levels below, deleted for good: by a workspace's publish; straight in Main from outside the
      bin, from the bin, and by emptying it, as far as each is a change today; by an import or `site apply` that deletes. The undo, in Main and in a
      workspace, brings every item back under its own key, in its place and order, live or a draft as each was, in each language, with a newer draft beside,
      and with as much of its access rules, domains, schedule, template and file as the one at the top has back today.
- [ ] What was in the bin by itself, or has since been made again elsewhere under its key, is left and said.
- [ ] Someone who may not open or restore one of them is refused the undo, as for one item today, naming only what they may see.
- [ ] A change from before this release kept the top item alone: its undo does as before, and says that what was below doesn't come back.
- [ ] The change says how many it holds. 2,000 pages are tried, and the publish and the size of the change measured. An item whose file is gone isn't made
      without it, and the undo says so.
- [ ] A change sent to, or received from, a site of 0.115.0 still works.
- [ ] `crombolo revert` does and says the same. No new command. SQLite and Postgres, docs, and release notes with an upgrading note.
