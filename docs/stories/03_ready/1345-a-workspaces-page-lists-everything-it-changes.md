# 1345 — A workspace's page lists everything it changes

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** —

## Story

As somebody about to publish a workspace, I want its page to list all that it changes, so that the number beside *Changes* is the one I am told everywhere else.

## Context

Seen on 2027-01-01 on a running site, while the walkthrough *A contact form in the back office* was followed. The workspace held a page that was changed, a content type and a component.

| Where | What it said |
|---|---|
| The menu, beside the workspace's name | 3 changes |
| The workspace's page, the *Changes* tab | 1, and the page alone in the list |
| The workspace's page, the card *Last changed* | 1 change |
| The same page, under *Scheduling* | the page, 1 content type and 1 component |

Nothing says that two are missing. The tab counts the items it lists (`changes.length` in `packages/backoffice-host/plugin/workspaces-page.js`), and types, components and other files aren't among them.

## Acceptance criteria

- [ ] The *Changes* tab lists types, components and other files with the pages, media and Library items, each with whether it is new, changed or deleted.
- [ ] The tab, the card and the menu give the same number.
- [ ] *Undo change* stays where it is offered now. Whether a file gets it is decided when the story is planned.
- [ ] The release notes say it.

If a file gets *Undo change*, that operation joins the pairs and sequences of 938.
