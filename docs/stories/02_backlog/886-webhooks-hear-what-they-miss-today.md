# 886 — Webhooks hear what they miss today

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 918, 946, 1119

## Story

As someone who connects other systems to a site, I want a webhook for every change they could need to follow, so that none of them is left
showing something old or has to keep asking.

## Context

Asked for by the maintainer, 2026-12-26. Read again in the 0.118.0 code, 2026-12-31: `packages/api-management/src/webhook-events.ts`, `webhookFor` in `packages/content/src/events.ts`, `packages/server/src/content-events.ts`, `site-events.ts`, `packages/content/src/workspace-merge-run.ts` and `packages/next-integration/src/route-handlers.ts`. Nothing was run.

| | What happens unheard | What it leaves wrong |
|---|---|---|
| **1. What visitors see** | Who may see a page or media item is changed | A front end or CDN goes on showing a page that is now for members only |
| | A page's hostnames are changed | Its old addresses go on answering |
| | Dictionary items are changed | Old words on every page that uses them |
| | A language is added, changed or removed | Old menus of languages, old fallbacks |
| | Redirects are changed | An old address goes on answering from a cache |
| | The top level of pages or of media is put in another order | An old menu |
| | Types, templates or other code change in Main | Pages drawn by the old template |
| **2. People** | A member registers, is approved, changed, locked or deleted | A mailing list or CRM out of date |
| | A back-office user is invited, disabled, deleted or given other groups | An access review done by hand |
| | An account is locked after wrong passwords, or a change to how someone signs in is refused | Nobody is told while it goes on |
| **3. Work** | A comment is written, answered or resolved | Followed only in the Inbox and by e-mail |
| | A translation is sent, comes back or is cancelled | An agency or a project board has to ask |
| **4. The site itself** | Editing is paused or resumed | A pipeline finds out by being refused |
| | An extension is installed, upgraded, turned off or removed | No record outside the site |
| | An import, a change from another copy or a revert finishes | A pipeline has to ask |
| | A backup is made | Nothing outside can check that there is one |

**What has changed since it was written:**

- **A workspace's publish raises each item's own events.** Since `1171` each page, media item and Library item it publishes is told as if published by itself (`recordAll`). What it still doesn't tell is who may see a page, words, types, code, and a new order at the top.
- **Who may see a page** is recorded by the publish, with the rule before and after (`publicAccessChanged`), and `webhookFor` answers nothing for it. `Crombolo.ChangePublished` is raised for one changed in Main directly, which `1119` ends.
- **Also answered by nothing today:** `domainsAssigned`, `broughtBack`, and `sorted` with no parent.
- **`Crombolo.ApprovalStalled`** is still offered and raised by nothing (`619`).

**In stories of their own:** form entries (`883`), and health checks, failed jobs and failed deliveries (`884`). They use the same list.

**Left out on purpose:** reading anything, and signing in and out, which are too many and belong to the audit log's export; a temporary upload, a preview or a person's own settings; a version deleted; a page brought back, which is heard when its workspace is published.

**Decided** (maintainer, 2026-12-26): all four groups are built together.

## What it waits for

- `1119`: after it the first group happens by a workspace being published, so the events are raised there.
- `918` for words, `946` for languages, `1088` for how the publish reads an item's place.
- **In this release:** `1232` touches who may see a page, and `1233` moves hostnames from a page to a list for the site. The hostname event is raised where hostnames are written, so whichever is second keeps it.
- **Firm now:** groups 2, 3 and 4, the list's headings, and the test over the contract.

## To decide

**1. Whether an extension hears these.** `459` took away every way an extension had to hear an event, and an install refuses one that asks (`EVENTS_CONTENT_RETIRED`, `packages/backoffice-host/src/bundle-package.ts`), because nothing may work on a site with nobody behind it.

| | Means | For | Against |
|---|---|---|---|
| **A, no** | A webhook and the site's own code hear them. An extension doesn't, as today | Keeps what `459` decided. Nothing new to grant | An extension that syncs members has to be asked, or its site writes the code |
| **B, yes, with a permission for each group** | An extension that asks to read members hears of members | Useful to connectors | Opens again what `459` closed, with a new contract to keep |

I recommend A.

**2. How the pages under one that is made private are told.** They change who may see them too.

| | Means | For | Against |
|---|---|---|---|
| **A, one event naming them** | The event has the page, and the keys of up to 1,000 pages below it, and how many more | One delivery. A front end drops them all | Past 1,000 a front end must drop everything |
| **B, one event for each page** | A thousand pages are a thousand deliveries | Simple to read | Floods whoever listens |

I recommend A. The same shape serves anything changed many at once, as by an import.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Read `workspace-merge-run.ts` and `content-events.ts` again** once `1119`, `918`, `946` and `1088` are in.
2. **The contract, tested first.** `tests/webhook-contract.test.ts`: every operation that writes raises an event or is listed with why not, as `auditPlanFor` does (`packages/api-management/src/audit.ts`). What it lists as missing is the rest of this story.
3. **The names** go into `WEBHOOK_EVENTS`, each with a `subject` for its heading. The first group has the `eventType` `Content`, so it can be chosen with a page's own events, since the dialog lets a webhook hear one type only.
4. **What to say** is a function of what was recorded, one for each group, beside `webhookFor`, tried with a table. It never holds a name, an address, a password, a value, a comment's words, or which groups are let in.
5. **Group 1.** `webhookFor` answers for `publicAccessChanged`, with the pages below, for `domainsAssigned` and for an order at the top. The publish records one event for each kind it changed beside `Crombolo.WorkspacePublished`, which stays as it is. Languages, hostnames and redirects are recorded where they are written.
6. **Groups 2, 3 and 4.** Each is recorded through `ContentEventRepository.record` in the transaction of its change. A backup and a finished import have none, so they are sent at most once, and `docs/webhooks.md` says so.
7. **Front ends.** `revalidateHandler` reads `Id` and `Ancestors` and answers 400 to a payload that names no item. It also takes `Keys`, and drops the whole site for words, languages, redirects, an order at the top and code. The Delivery API's purge tags follow the same table.
8. **The dialog** groups its list by subject, as drawn. `Crombolo.ApprovalStalled` is no longer offered; one chosen already stays.
9. **The docs:** `docs/webhooks.md` lists each event with its payload. `bun run generate`.

**What is risky.** A front end of an earlier version answers 400 to the new payloads. That is logged as failed and not tried again. The release notes say to upgrade it before choosing them, and a test holds what the old handler answers. An older server beside this one delivers an event it doesn't know by the name stored with it; a test holds that too.

**The first failing test:** a page made private through a workspace, whose address the Next.js handler then drops.

## Acceptance criteria

- [ ] Each row of the table raises an event, named `Crombolo.` and what happened, once for each change, however it was made: the back office, the command line, a workspace published, an import, a schedule or site code.
- [ ] Who may see a page: the event says the page and whether it is restricted now, never which groups or members. The pages below it are named in the same event, up to 1,000, and how many more.
- [ ] The Next.js front end and the Delivery API's purge tags follow the first group, so a page made private is dropped from a front end's cache.
- [ ] An event about a person carries their key and what was done, never a name, an e-mail address, a password or a value.
- [ ] A comment's event carries where it is and who wrote it, never what it says.
- [ ] Many changed at once are one event naming up to 1,000, and how many more.
- [ ] A webhook hears none of them until someone chooses it. The dialog groups the list by subject, as approved.
- [ ] The site's own code can hear them. An extension can't, and one that asks is refused at its install as today.
- [ ] `crombolo webhooks new` and `update` take each, here and with `--profile`, and list them. No new command.
- [ ] A test fails when a new operation that writes neither raises an event nor says why not.
- [ ] An older server beside this one during an upgrade isn't stopped by an event it doesn't know.
- [ ] Tested on SQLite and Postgres. No migration is planned; if one is needed it is undone in every test that rewinds.
- [ ] No operation is added, so nothing joins the pairs and sequences of `938`.
- [ ] `docs/webhooks.md` lists each, and the release notes say what a front end must do first.

## Design

A design board is drawn and approved before the build: the dialog that chooses events, with its headings, for a new webhook and for one that has some chosen.

## Size

L, and right. If it has to be cut, group 1 goes first and alone: it is the one that leaves visitors with something wrong.
