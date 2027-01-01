# 1311 — A blueprint that is published is not announced as a page

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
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

**The site's own code hears it too,** tried: a handler for `Crombolo.ContentSaved` or `Crombolo.ContentDelete` runs for a blueprint, with its key.

**Open back offices are told a page changed,** tried: `Umbraco:CMS:Document`. They keep a blueprint's name until told that a blueprint changed, so one renamed by a publish kept its old name in a back office somebody else had open.

## Plan

1. `tests/blueprint-announced.test.ts` is the failing test: webhooks, people, the site's own code, the audit log and open back offices.
2. In `saidOf`, a blueprint's event writes its audit entry and nothing to send. An open back office is told of a blueprint.

## Acceptance criteria

- [x] A blueprint made, renamed and deleted through a workspace's publish sends no webhook and raises no content event in the site's own code. A page published beside it still does.
- [x] An open back office is told that a blueprint changed, and not that a page did.
- [x] The audit log still has its entries, as a blueprint.
- [x] No command or operation is added or changed, so nothing joins the pairs of `938`.
- [x] The release notes say it, with the releases it was in, and that a webhook that was used to hear of blueprints no longer does.

## Question for the maintainer

Should a blueprint have events of its own, such as `Crombolo.BlueprintSaved`? It would add to what webhooks promise, so it isn't part of this. Until then nobody is told of a change to a blueprint, as it was for one saved in Main.

## Implementation

A publish already gave each event its item's kind for the audit log. `EventSink.afterCommit` is now given it as well.

- `saidOf` (`packages/server/src/content-events.ts`) answers a blueprint's event with its audit entry alone: nothing is kept to send, so webhooks, the site's own code and people hear nothing.
- `liveEventsFor` (`packages/content/src/events.ts`) names a blueprint `Umbraco:CMS:DocumentBlueprint`, which is what the back office's list of blueprints listens for.

**Tests,** on SQLite: `tests/blueprint-announced.test.ts` failed first for webhooks, the site's own code and open back offices, and passes. `tests/media-announced-as-media.test.ts` still passes, with the site's own code listening for pages, media and Library items.
