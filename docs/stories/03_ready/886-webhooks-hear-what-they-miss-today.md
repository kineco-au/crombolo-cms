# 886 — Webhooks hear what they miss today

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** L · **Release:** the one after 0.116.0
**Depends on:** —

## Story

As someone who connects other systems to a site, I want a webhook for every change they could need to follow, so that none of them is left
showing something old or has to keep asking.

## Context

Asked for by the maintainer, 2026-12-26. Found by reading what the audit log records beside the events a webhook can hear
(`packages/api-management/src/webhook-events.ts`, and `webhookFor`, `mediaWebhookFor` and `elementWebhookFor` in `@crombolo/content`), at 0.115.0.
Pages, media, Library items, approvals, workspaces and releases are covered. These raise nothing:

| | What happens unheard | What it leaves wrong |
|---|---|---|
| **1. What visitors see** | Who may see a page or media item is changed in Main | A front end or CDN goes on showing a page that is now for members only |
| | A page's domains are changed | Its old addresses go on answering |
| | Dictionary items are changed | Old words on every page that uses them |
| | A language is added, changed or removed | Old menus of languages, old fallbacks |
| | Redirects are changed | An old address goes on answering from a cache |
| | The top level of pages or of media is put in another order: `sorted` raises an event only below a parent | An old menu |
| | Types, templates or other code are changed directly in Main | Pages drawn by the old template |
| **2. People** | A member registers, is approved, changed, locked or deleted | A mailing list or CRM out of date |
| | A back-office user is invited, disabled, deleted or given other groups | An access review done by hand |
| | An account is locked after wrong passwords, or a change to how someone signs in is refused | Nobody is told while it goes on |
| **3. Work** | A comment is written, answered or resolved | Followed only in the Inbox and by e-mail |
| | A translation is sent, comes back or is cancelled | An agency or a project board has to ask |
| **4. The site itself** | Editing is paused or resumed | A pipeline finds out by being refused |
| | An extension is installed, upgraded, turned off or removed | No record outside the site |
| | An import, a change from another copy or a revert finishes | A pipeline has to ask |
| | A backup is made | Nothing outside can check that there is one |

**In stories of their own:** form entries (`883`), and health checks, failed jobs and failed deliveries (`884`).

**Left out on purpose:** reading anything, and signing in and out, which are too many and belong to the audit log's export; a temporary upload, a preview or a
person's own settings; a version deleted; a page brought back, which happens in a workspace and is heard when that is published.

`Crombolo.ApprovalStalled` is still offered and raised by nothing (`619`).

## To decide

1. Whether all four groups are built together, or the first alone and the rest after.

## Plan

1. **The first group first:** it leaves visitors with something wrong, and a page made private is the worst of it.
2. **Each event is recorded with its change,** in the same transaction, as pages and media do. Several of these are written to the audit log after their change today, so
   those writes are moved into one transaction or the event is said to be sent at most once.
3. **A test over the whole contract,** as `auditPlanFor` has: each operation that writes raises an event or is in a list, with why not.

## Acceptance criteria

- [ ] Each row above raises an event, named `Crombolo.` and what happened, once for each change, however it was made: the back office, the command line, a
      workspace published, an import, a schedule or site code.
- [ ] Who may see a page: the event says the page and whether it is now restricted, never which groups or members. So does one inherited: the pages beneath
      it are named, up to 1,000, and how many more.
- [ ] The Next.js front end and the Delivery API's purge tags follow the first group, so a page made private is dropped from a front end's cache.
- [ ] An event about a person carries their key and what was done, never a name, an e-mail address, a password or a value.
- [ ] A comment's event carries where it is and who wrote it, never what it says.
- [ ] Many changed at once, as by an import, are one event naming up to 1,000, and how many more.
- [ ] A webhook hears none of them until someone chooses it. The back office groups the list, now longer, by subject.
- [ ] Site code and extensions can hear them. An extension needs the permission to read what the event is about.
- [ ] `crombolo webhooks new` and `update` take each, here and with `--profile`, and list them. No new command.
- [ ] A test fails when a new operation that writes neither raises an event nor says why not.
- [ ] An older server beside this one during an upgrade isn't stopped by an event it doesn't know.
- [ ] `docs/webhooks.md` lists each, with tests on SQLite and Postgres and release notes.
