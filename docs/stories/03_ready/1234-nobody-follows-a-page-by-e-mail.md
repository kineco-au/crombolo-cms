# 1234 — Nobody follows a page by e-mail: Umbraco’s page notifications go

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** —

## Story

As someone who works on a site, I want to hear about work through the request, the approval and the comment it belongs to, so that there isn't a second, older way of being told that nobody keeps right.

## Context

Asked for by the maintainer, 2026-12-31, as one of the Umbraco features that Crombolo carries without needing it.

**What there is.** Story `045` built Umbraco's content notifications: from a page's *Notifications* action a person asks to hear of any of eleven actions (published, moved, sorted, rolled back and the rest) on that page and those below it. Each change makes a row for each person in `content_notification`, held a minute and sent by a job (`packages/server/src/content-notifications.ts`, 416 lines; its repository, 243).

**What has come since.** A request to publish tells the groups its sender chose (`1138`). An approval tells whoever asked and whoever may approve. A comment tells whoever is named or answered. Webhooks tell other systems (`886`), a site says when something goes wrong (`884`), and Slack is planned for 0.120.0.

**It no longer fits.** With Main read only (`1119`), a page changes in Main only when a workspace is published, so most of the eleven actions never happen where a subscription listens, and what does happen is told better by the workspace's own notices.

**What is proposed.** The subscriptions go: the action and its dialog, the routes behind them, the eleven actions and the working out of who asked above a page.

**What stays.** The outbox itself: a comment's e-mails are sent through it (`COMMENT_MENTION`, `COMMENT_REPLY`, `packages/server/src/page-comments.ts`), and so is anything else found to use it.

**It takes something away:** hearing of one page, whoever changes it.

Read in the 0.118.0 code and not run. The first step counts, on the demo site and in the tests, what still sends through a subscription.

## To decide

| | Means | For | Against |
|---|---|---|---|
| **A, gone, and said once** | The action goes. Whoever had a subscription is told once in the back office that it has ended, and what tells them now | The code and a table's worth of rules go | Nothing follows a single page |
| **B, replaced by following a workspace** | A person can ask to hear when a workspace is sent, approved and published | Keeps a way to follow work | It is a new feature, and `1138` and approvals already tell the people a workspace concerns |
| **C, kept** | Nothing changes | Nothing taken away | It tells people little once Main is read only |

I recommend A. The maintainer chooses before the build.

## Plan

An outline.

1. The count first: which notices are sent through a subscription today, and which through the outbox by other means.
2. The action is taken out of the vendored client (the fork's branch is pushed before `main`), and the Management API's routes answer that nobody is subscribed and take no change.
3. The subscription rows are left unread for a release, then dropped by a migration. The outbox and its job stay.
4. The notice to whoever had one, as decided, and the docs (`docs/operations.md`, `docs/features.md`, `docs/api-coverage.md`).

## Acceptance criteria

- [ ] A page offers no *Notifications* action, and no route sets a subscription.
- [ ] A comment's e-mails, a request to publish and an approval tell the same people as before, on SQLite and Postgres.
- [ ] Whoever had a subscription is told once, as decided.
- [ ] No command is added or removed: `crombolo` has none for a subscription (checked in step 1; if it has, it goes, and says what replaces it).
- [ ] No operation is added to the pairs and sequences of `938`.
- [ ] The release notes say what is taken away, with the migration listed.
