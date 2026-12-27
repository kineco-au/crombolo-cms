# 937 — An import into something in the recycle bin is refused

**Epic:** K — Moving content · **Priority:** should · **Size:** XS · **Release:** 0.116.0
**Depends on:** 930

## Story

As someone importing content, I want to be told before anything is written that the place I chose is in the recycle bin, so that nothing lands where nobody finds it.

## Context

Found while testing 930, 2026-12-27.

- An import told to go under a Library folder in the recycle bin (`site apply --under <key>`) made new folders in it that weren't in the bin themselves: no list showed them.
- With a new page, media or Library item in it the import stopped, *The parent is in the recycle bin*, but its check said nothing was in the way.
- By path the place wasn't found, without saying why.

## Acceptance criteria

- [ ] The check names it as something that stops the import, for pages, media and the Library, by key and by path, also where the place is inside something in the recycle bin.
- [ ] The same answer from `site apply` and `site import`, here and with `--profile`, into Main and into a workspace, from `start --bundle`, from the back office, and for an extension being installed. No answer to a finding gets round it.
- [ ] It names the place only to someone who may open it.
- [ ] A Library folder can't be made in one that is in the recycle bin, by an import, the API or an undo, and each says so.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
