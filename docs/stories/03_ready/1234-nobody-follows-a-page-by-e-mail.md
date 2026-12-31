# 1234 — Nobody follows a page by e-mail: Umbraco’s page notifications go

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As someone who works on a site, I want to hear about work through the request, the approval and the comment it belongs to, so that there isn't a second, older way of being told that nobody keeps right.

## Context

Asked for by the maintainer, 2026-12-31, as one of the Umbraco features that Crombolo carries without needing it.

Read in the 0.118.0 code, 2026-12-31, and nothing run.

**What there is.** Story `045` built Umbraco's content notifications. From a page's *Notifications* action a person asks to hear of any of eleven actions on that page and those below it (`user_notification`). Each makes a row for each person in `content_notification`, held a minute and sent by a job (`packages/server/src/content-notifications.ts`, `packages/data/src/repositories/notifications.ts` and `content-notifications.ts`).

**The reason first given for this was wrong.** The doc said that most of the eleven actions never happen where a subscription listens, now that Main is read only. They do. A workspace's publish tells of each page by itself (`recordAll`, `packages/server/src/content-events.ts`), so a subscriber still gets an e-mail when a page is made, changed, published, moved, sorted, restored or deleted, when who may see it changes, and when its permissions do. What a subscriber never hears of is a copy or a rollback made inside a workspace.

So it works, and taking it away takes something away. The reasons that hold:

- **There are newer ways of being told, and this isn't joined to them.** A request to publish tells the groups its sender chose (`1138`). An approval tells whoever asked and whoever may approve. A comment tells whoever is named or answered. Webhooks tell other systems (`886`).
- **It tells after the fact, page by page.** A workspace with 40 pages is up to 40 notices, and none names the change.
- **It is offered only in the back office, and on a site that can't send e-mail its choices are off.** No command sets one.

**What nothing else does:** tell somebody who has no part in the work that one page was published. After this only a webhook does.

**What stays.** The outbox, its job and `crombolo events status|failed|retry`: a comment's e-mails go through it (`COMMENT_MENTION`, `COMMENT_REPLY`, `packages/server/src/page-comments.ts`).

## What it waits for

Nothing. Every step is firm. After `1119` there are fewer writers in Main to take it out of, so it is better built then. `886` changes `events.ts` too; whichever is second reads it again.

## To decide

**1. Whether it goes.**

| | Means | For | Against |
|---|---|---|---|
| **A, it goes** | The action, its dialog, the routes and the working out of who asked go | The subscriptions, and working out who asked at every write, go. One way of being told, about work and not pages | Somebody who follows one page hears nothing. A webhook is for a system, not a person |
| **B, it is joined to changes** | A person asks to hear when a change touches a page: one notice for each change, with a link to its page | Keeps what is useful, and says it better | A new feature to draw and build |
| **C, kept** | Nothing changes | Nothing taken away | The older way stays, beside the newer ones |

I recommend A, as it was asked for. B is worth a story if a site says it misses this.

**2. How those who have a subscription are told.**

| | Means | For | Against |
|---|---|---|---|
| **A, one last e-mail** | "You no longer get e-mails about pages", with the pages they followed | It comes the way they are used to hearing | One e-mail to people who may have forgotten |
| **B, a notice in the back office** | Shown once when they sign in | No e-mail | Somebody who follows by e-mail may not sign in for months |
| **C, the release notes** | The operator tells them | Nothing to build | The people themselves aren't told |

I recommend A. A site that can't send e-mail sent them nothing before, so there is nobody to tell.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Tests first.** `tests/content-notifications.test.ts`: a publish tells no subscriber, and a comment's e-mails go out as before. It fails today.
2. **The back office.** `extensionRegistry.exclude('Umb.EntityAction.Document.Notifications')`, as `main-read-only.js` does for others, so the fork isn't changed. `notifications-dialog.js` and its entry in `umbraco-package.json` go.
3. **The routes.** `GetDocumentByIdNotifications` answers that nothing is chosen, and `PutDocumentByIdNotifications` is refused with a sentence (`handlers/document.ts`, the port in `adapters/documents.ts`).
4. **The writers.** `notificationFor` (`packages/content/src/events.ts`), its use in `content-events.ts`, `onPagePermissionsChanged` in `ports.ts` and what `node-operations.ts`, `core.ts` and `content-operations.ts` pass along go. A notice queued by the release before is still sent.
5. **The last e-mail.** A step at the upgrade queues one for each person with a subscription, through the outbox, and marks them told, so several servers and a second start send one.
6. **The table.** `user_notification` is read by nothing after that. A migration of the release after drops it, so that a server of the release before can run beside this one.
7. **The docs:** `docs/operations.md`, `features.md`, `configuration.md`, `workspaces.md`, `data-model.md`, `api-coverage.md`, `bun run generate`.

**What is risky.** Taking out a sender that comments use. Step 1 holds the comments' e-mails, and the outbox's repository isn't touched.

## Acceptance criteria

- [ ] A page offers no *Notifications* action, and no route sets a subscription. The API refuses one in words.
- [ ] A comment's e-mails, a request to publish and an approval tell the same people as before, on SQLite and Postgres.
- [ ] Whoever had a subscription gets one e-mail that says it has ended, once, with several servers too.
- [ ] A notice queued before the upgrade is sent.
- [ ] A server of 0.118.0 beside this one goes on working.
- [ ] No command is added or removed: none sets a subscription, and `crombolo events` stays for the outbox.
- [ ] No operation is added to the pairs and sequences of `938`.
- [ ] If the mark that somebody was told needs a migration, it is undone in every test that rewinds.
- [ ] The docs and release notes say what is taken away, and that a webhook tells of a page published.

## Size

S. No design board: an action goes, and no screen is added.
