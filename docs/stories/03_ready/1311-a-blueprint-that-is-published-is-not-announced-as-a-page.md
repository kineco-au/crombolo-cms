# 1311 — A blueprint that is published is not announced as a page

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone whose own system hears of changes to a site's pages by webhook, I want to hear nothing when a blueprint is published, so that I don't fetch, index or count a page that isn't there.

## Context

Found while building `1276`, 2027-01-01, and tried on SQLite with a webhook for pages saved, published and deleted, and a person who asked to be told of a page.

**What is sent** as a workspace with a blueprint in it is published. Each holds the blueprint's key as `Id`, and nothing that says it is a blueprint:

| In the workspace, the blueprint is | Sent |
|---|---|
| made | `Crombolo.ContentSaved` |
| renamed | `Crombolo.ContentSaved` |
| deleted | `Crombolo.ContentDelete` |

`Crombolo.ContentPublish` isn't sent. Whoever asks for a page by that key finds none.

**Nobody is e-mailed.** Changes are told to those who asked about a page or one above it, and asking about a blueprint is answered 404.

**Saved straight to Main, a blueprint tells nobody,** tried on today's code.

**Cause.** The publish hands each item's event on with its kind. `saidOf` (`packages/server/src/content-events.ts`) gives media and Library items their own events, and everything else a page's; a blueprint is taken for a page. Since `1276` its entry in the audit log says `DocumentBlueprint`, and only that.

**Since 0.70.0,** by the code, the release in which a workspace first held blueprints (`392`). 0.117.1 does the same for a blueprint published from a workspace. One saved in Main told nobody there either, by the code. From 0.118.0 every blueprint reaches Main by a publish, so every change to one is announced.

**Read and not tried:** the same event goes to the site's own code that handles content events, and to open back offices as a change to a page (`liveEventsFor`, `packages/content/src/events.ts`).

## Plan

1. The try on the branch `story-1311` (`tests/blueprint-announced.test.ts`) is the failing test. Add the two that are read and not tried.
2. In `saidOf`, a blueprint's event writes its audit entry and nothing to send. An open back office is told of a blueprint, as it is when one is saved in Main.

## Acceptance criteria

- [ ] A blueprint made, renamed and deleted through a workspace's publish sends no webhook and raises no content event in the site's own code. Beside it in the same publish, a page still does.
- [ ] An open back office shows the change to the blueprint without a reload, as it does today.
- [ ] The audit log still has its entries, as a blueprint.
- [ ] No command or operation is added, so nothing joins the pairs of `938`.
- [ ] The release notes say it, under *Fixed*, with the releases it was in, and that a webhook that was used to hear of blueprints no longer does.
