# 935 — What left a binned branch in a workspace can be published

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 930

## Story

As someone working in a workspace, I want an item I took out of something in the recycle bin to publish, so that my work on it isn't stuck.

## Context

Found while building 930, 2026-12-26.

1. A page, media or Library item in the recycle bin by itself can be moved or restored out of it in a workspace, and publishes. One inside a binned branch can be moved there too, but the publish is refused:
   *"Winter" is no longer in Main.*
2. The recycle bin's list is empty for someone limited to part of the site. `GetRecycleBin…Siblings`, which lists what is beside one item in it, doesn't ask, for documents and media.
3. A publish's summary links every deleted item to the content recycle bin, a media or Library item too.

## Acceptance criteria

- [ ] A page, media or Library item two levels down in a binned branch, moved or restored out of it in a workspace, publishes with what is below it.
- [ ] The same with the branch restored or emptied in Main meanwhile: refused by name. One moved in the workspace before Main binned the branch is still refused by name.
- [ ] The publish can be undone.
- [ ] Someone limited to a folder is told nothing of what is beside an item in any recycle bin.
- [ ] The summary links each deleted item to its own recycle bin, and has no link where there is none or the person may not open it.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
