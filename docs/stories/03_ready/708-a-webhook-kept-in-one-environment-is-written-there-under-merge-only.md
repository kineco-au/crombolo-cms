# 708 — A webhook kept in one environment is written there, even when Main takes changes only by a merge

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** —
**Depends on:** 669, 670

## Story

As a host that subscribes to a site's events with a webhook made through the Management API, I
want to make and update that webhook on a site whose Main takes changes only by a merge, and
never have it carried to another environment, so that the host keeps hearing the site's events.

## Context

Found by another session while running 0.106.0 on a host with `mainMergeOnly` set.

- Under merge-only, `POST /webhook` and `PUT /webhook/{id}` are refused with 409:
  `{"title":"Main takes changes only by a merge","operationStatus":"Covered","covered":{"mergeOnly":true,"kind":"settings",…}}`.
- A host that registers its own webhook on each site, and puts it right once per CMS version,
  can no longer do so. A new site gets no webhook at all.
- Making it in a workspace and merging it is no answer. A webhook names one environment's
  endpoint and secret, and a release would carry it to the other environment, which would then
  call the first environment's endpoint.
- **A webhook already says where it is kept** ([`webhooks.md`](../../webhooks.md), "Where a
  webhook is kept"):
  - **With the site's files** (`schema/webhooks/<alias>.ts`): versioned and deployed with the
    site. Under merge-only it should still change only by a merge.
  - **In this environment only**, in the database, its headers sealed with
    `CROMBOLO_SECRET_KEY`. This is the store a host's webhook belongs in, and it is not carried
    by a deploy.

  So the line between the two is likely there already: a webhook kept in this environment is
  the environment's own, as its hostnames are, and the refusal should not reach it.

## To decide when planned

1. **Which webhooks are the environment's own:** those kept in this environment (the existing
   store), or a new mark such as `scope: 'environment'`. The existing store is the simpler
   answer, if it already holds the rest of what this story needs. Check first:
   - which of the two stores the merge-only refusal is raised for;
   - whether a site export or import, a site file, a release or a merge carries webhooks kept
     in the database.
2. **What a Management API `POST` does under merge-only when it names no store:** keep it in
   this environment, where that store is offered, or refuse it and say which store to name.

## Acceptance criteria

- [ ] Under merge-only, a webhook kept in this environment is made, updated and deleted
      through the Management API and the back office. A page change is still refused, and so
      is a change to a webhook kept with the files.
- [ ] A release, a merge, an export and an import carry no webhook kept in one environment.
      The other environment's own webhooks are left as they were.
- [ ] The webhook fires on the environment it was made on, as before.
- [ ] The command line can do the same (`crombolo webhooks …`) under merge-only.
- [ ] `workspaces.md` and `webhooks.md` list the settings that belong to one environment.
- [ ] The release notes carry it.
