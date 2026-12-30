# 886 — Webhooks hear what they miss today

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** L · **Release:** 0.118.0
**Depends on:** 918, 946, 1119

## Story

As someone who connects other systems to a site, I want a webhook for every change they could need to follow, so that none of them is left
showing something old or has to keep asking.

## Context

Asked for by the maintainer, 2026-12-26. Found by reading what the audit log records beside the events a webhook can hear
(`packages/api-management/src/webhook-events.ts`, and `webhookFor`, `mediaWebhookFor` and `elementWebhookFor` in `@crombolo/content`), at 0.115.0.
Pages, media, Library items, approvals, workspaces and releases are covered. These raise nothing:

| | What happens unheard | What it leaves wrong |
|---|---|---|
| **1. What visitors see** | Who may see a page or media item is changed | A front end or CDN goes on showing a page that is now for members only |
| | A page's domains are changed | Its old addresses go on answering |
| | Dictionary items are changed | Old words on every page that uses them |
| | A language is added, changed or removed | Old menus of languages, old fallbacks |
| | Redirects are changed | An old address goes on answering from a cache |
| | The top level of pages or of media is put in another order: `sorted` raises an event only below a parent | An old menu |
| | Types, templates or other code change in Main: a workspace published, a deploy, an upgrade, an undo | Pages drawn by the old template |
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

**Decided** (maintainer, 2026-12-26): all four groups are built together.

## Plan

**Today.** Since the story was written some of it is heard in part. Who may see a page, changed in Main, raises `Crombolo.ChangePublished` (`460`), and so does a dictionary file imported (`1025`). A workspace's publish raises
`Crombolo.WorkspacePublished`, which names its pages only: no media, Library items, words, types or code. After `1119` most of the first group happens by a workspace being published, so that is where its events are raised.
Languages, hostnames and redirects are still changed in Main.

1. **The first group first:** it leaves visitors with something wrong, and a page made private is the worst of it.
2. **The events** are added to `webhook-events.ts`, and `webhookFor` (`packages/content/src/events.ts`) answers for `publicAccessChanged`, `domainsAssigned` and a new order at the top. A workspace's publish (`workspace-merge-run.ts`)
   records one for each kind it changed, naming up to 1,000 and how many more, beside `WorkspacePublished`, which stays as it is.
3. **Each event is recorded with its change,** through `ContentEventRepository.record` in the same transaction. Members, users, translations, extensions, backups and pausing write to the audit log after their change today; the event
   goes in the change's transaction where there is one. A backup and a finished import have none, so `docs/webhooks.md` says those are sent at most once.
4. **Front ends:** `revalidateHandler` (`packages/next-integration/src/route-handlers.ts`) reads `Id` and `Ancestors` alone and answers 400 to a payload that names no item. It takes `Keys`, for the pages beneath, and drops the
   whole site's tag for words, languages, redirects, an order at the top and code. The Delivery API's purge tags follow the same table.
5. **The list in the back office:** Umbraco's dialog lets a webhook hear events of one `eventType` only. The first group is given `Content`, so it can be chosen with a page's own. The headings come from a `subject` of their own.
6. **A test over the contract,** as `auditPlanFor` has: each operation that writes raises an event or is in a list, with why not.
7. `Crombolo.ApprovalStalled` is raised by nothing (`619`): it is no longer offered, and one chosen already stays.

**To be decided:** whether an extension hears these. `459` took away every way an extension had to hear an event, and an install refuses one that asks (`EVENTS_CONTENT_RETIRED`). Site code hears them either way.

**A small drawing first:** the dialog that chooses events, with its headings.

**Tests, failing first:** a page made private and dropped by the Next.js handler; then `tests/webhooks.test.ts`, `webhook-events-440.test.ts`, a new `tests/webhook-contract.test.ts`, and one test for each row, by each way it is done. SQLite and Postgres.

**What may break:** a front end of an earlier version answers 400 to the new payloads, which is logged as failed and not tried again, so the release notes say to upgrade it before choosing them. An older server delivers an event it doesn't know, as it goes by the name stored with it; a test holds that.

**Order:** after `1119`, `918` (words) and `946` (languages). `883` and `884` (0.119.0) use the same list. It adds no operation, so nothing joins the pairs of `938`. Size L.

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
- [ ] Site code and extensions can hear them, extensions as decided. An extension needs the permission to read what the event is about.
- [ ] `crombolo webhooks new` and `update` take each, here and with `--profile`, and list them. No new command.
- [ ] A test fails when a new operation that writes neither raises an event nor says why not.
- [ ] An older server beside this one during an upgrade isn't stopped by an event it doesn't know.
- [ ] `docs/webhooks.md` lists each, with tests on SQLite and Postgres and release notes.
