# Slack: approve, release and comment without leaving it

**Status:** accepted, stories `878`–`885` (notifications and approvals); the rest proposed · **Date:** 2026-12-26

Connect a site to a Slack workspace, so the people who work on the site are told there what waits on them, and can answer there:
approve or reject a workspace, make and schedule a release, and take part in comments. Everything done in Slack is done by the site, as
the person who pressed the button, with their permissions there and no others.

Builds on [workflows](../workflows.md), [releases](../workspaces.md#releases-story-790), [comments](../comments.md) and the events
[webhooks](../webhooks.md) hear. In this doc *workspace* is always Crombolo's; Slack's is a *Slack workspace*.

## The problem

- **An approval waits on someone who isn't looking.** Approvers are often not editors. They open the back office only when an e-mail
  asks them to, and a request waits until they do.
- **The talk is elsewhere.** A team discusses a change in Slack, and the reason it was sent back never reaches the page's comments.
- **A release concerns people with no account.** Marketing and support want to know that it is scheduled, that it went live, or that
  it couldn't.
- **A webhook only gets part of the way.** One can call a service that posts to Slack, but it carries facts only, by design: no
  comment, no reason and no release's workspaces by name. Nothing comes back the other way.

## The proposal

**Connecting.**

- *Settings → Slack*, for someone with Settings. It opens Slack with the app already described (Slack takes an app's manifest in a link),
  the administrator there creates it, and its keys are pasted back or set in the environment. The site keeps them encrypted, as it does
  other secrets, and never shows them again. Taking the connection off forgets them.
- **How Slack reaches the site.** By default the site opens the connection itself (Slack's Socket Mode), so a site on a laptop, behind a
  sign-in or on a private network works with no public address. A site with a public address can have Slack call it instead, each call
  checked against Slack's signature and refused when older than five minutes.

**Who someone is.**

- A person links their own Slack account once: a button in Slack opens the back office, they sign in as they always do, and it asks
  *Link this Slack account to yours?* It is listed in *Your profile* (story `870`), where they unlink it.
- An account is **never matched by e-mail address alone**: a button that approves is as good as a sign-in.
- Each press is checked as if they had made it in the back office: still active, still in the approver group, still allowed. The audit
  log names them, *in Slack*. Someone not linked is offered the link, and nothing happens.

**Approvals.**

- **When a stage starts waiting,** each of its linked approvers gets a direct message, or a channel chosen for the workflow gets one: the
  workspace, who sent it, their note, what it changes by name, and what it takes away.
- **Buttons:** *Approve*, *Reject* and *Review*, which opens the request in the back office. *Reject* asks what is wrong, sends the
  workspace back, and the reason is the note the sender reads.
- **One item can be rejected** from *See changes*, which lists them. That starts the item's thread, as in the back office (story `849`).
- **What it takes away** has to be accepted before it is approved (story `842`). Slack lists each loss to accept; past a handful, it
  offers *Review* alone.
- **The message keeps up.** Decided by anyone, anywhere, it says who and when, and its buttons go. A press on an old one answers *Ada
  Lovelace approved this already.*
- **Not in Slack:** publishing without approval. It passes over other people, with a reason, and is an administrator's, signed in to the
  site for themselves.

**Releases.**

- **`/crombolo release`,** or a shortcut, opens a form: its name, the workspaces to put in it, and when it goes live, which can be left empty.
  Those offered are the ones the person may publish.
- **A release has one message** in its channel, brought up to date in place: each workspace and where it stands, and its time. For
  whoever may, it has *Add a workspace*, *Schedule*, *Take the time off* and *Publish*, which asks first.
- **A conflict between two workspaces** is said, with a link: settling one needs both values side by side.
- **Told as they happen:** scheduled, can't be published and why, published, not published at its time. Several people can be told by
  putting them in the channel, with no account on the site.

**Comments.**

- **A mention or a reply** reaches the person as a direct message, as the e-mail does now, with *Reply*, *Resolve* and *Open*.
- **A Slack thread can be a comment thread.** A comment thread on something in a request gets a Slack thread of its own in the
  workflow's channel: a comment on the site appears there, and a reply there by someone linked is written on the site as theirs.
- **A reply by someone not linked,** or who may not open the page, stays in Slack, and they alone are told so.
- A mention in Slack of a linked person becomes a mention on the site, by their handle (story `869`).
- **Edited or deleted** on either side, it is on the other. Resolved on the site, the Slack thread says so.

**What a channel is shown.**

- Anyone in a channel reads what is posted there, whatever they may open on the site. Each channel is therefore given its detail by whoever connects it:
  *Names only*, or *Names and comments*. A direct message carries what that person may open.
- A page's own text is never sent, only names, notes and comments. A release never names a workspace to a channel set to
  *Names only* that someone reading the release on the site could be refused.
- What is posted is kept by Slack, under that company's settings. The screen that connects it says so.

**Choosing what is told where.**

- A workflow has a channel; releases have one; both can be left out. Each person chooses in *Your profile* what reaches them in Slack,
  beside what reaches them by e-mail.

**From the command line,** as every operation has one: `crombolo slack connect`, `status`, `test` and `disconnect`; `crombolo slack channel` to say
what is told where; `crombolo slack link` for one's own account and `unlink` for anyone's; each here and with `--profile`.

## How it would be built

- **A person's action in Slack calls the same function** as the back office's route and the command, never a copy of its rules:
  `WorkspaceRequests`, `releases.ts` and `page-comments.ts`. What they refuse is what Slack says.
- **What is sent goes through the queue** webhooks use: recorded with the change, sent by one server, tried again, and shown by
  `crombolo events status`. Slack down never holds up a publish. It takes about one message a second for each channel, so several
  events about one thing become one update of its message.
- **What arrives is acknowledged at once and done after,** since Slack gives three seconds, and a publish can take longer. Slack repeats what it
  thinks was lost, so each press and message is recorded by its id and done once.
- **On several servers,** any may receive a press. Slack allows ten connections for an app and gives each payload to one of them.
- **Three tables:** the connection and its channels, the linked accounts, and which Slack message stands for which request, release or
  comment. None is carried to another site by an export, a push or a copy: a copy of a site must not post as the original.
- **A preview, a rehearsal and a site opened beside its live one** post nothing.

## Alternatives considered

- **An extension.** What we would ask of anyone else, and the wrong shape today: an extension reaches no release, even for someone; acts for
  a person only while they are using it in the back office; and is stopped after five idle minutes, where this has to listen. Each could be
  opened up, and *acts as any linked person, unasked* is a permission we would rather not have to offer.
- **A recipe over webhooks,** with an automation service in between. Costs nothing here and tells a channel that something happened. It
  can't say what, and nobody can answer.
- **Incoming webhooks of Slack's.** One pasted address and no app. Told only, in one channel, with no buttons that act.
- **One Crombolo app in Slack's Marketplace.** One press to connect. It needs a service in the middle that every site's approvals pass through,
  Slack's review, and can't use Socket Mode. A site run by its owner should not depend on that.
- **An agent in Slack over MCP** (story `643`). Works today for asking about a site. It isn't a button, and doesn't start the conversation.

## For and against

| For | Against |
|---|---|
| Approvals are answered where people already are | A second place that can publish, to be kept as safe as the first |
| Those with no account follow a release | Names, notes and comments leave the site, to be kept by Slack |
| No new rules: Slack is another way in to the same functions | Slack's limits and changes are ours to follow |
| Works on a private network, with no public address | Each company creates its own app: about ten minutes, by a Slack administrator |
| Most of it would carry over to Microsoft Teams | Comments kept the same on both sides are the largest part, and the easiest to get wrong |

## Recommendation

Build it in the CMS, off until a site connects it, in four steps that are each worth having alone: told, then approvals, then releases, then
comments. The first is a third of the work and shows whether people use it. Keep comments in both directions for last.

**Decided** (maintainer, 2026-12-26): the first version is notifications and approvals, steps 1 to 5 below. Releases made in Slack and
comments in both directions come after, if at all.

One risk to accept before any of it: **Slack's terms**, below.

## The Marketplace, or an app of each company's own

[Slack's API terms](https://slack.com/terms-of-service/api) (in force since 2025-10-10) forbid distributing an app commercially without a separate agreement,
which usually means its Marketplace. They count as commercial a free app that connects to a paid product, and a template given to customers to make their own
app, which is what this proposes. They don't mention open source or software people run themselves. If nobody could pay for anything, the
definition seems not to apply; paid hosting, support or features would probably bring it in. Nothing technical
stands in the way of an app of each company's own: what is left is the risk that Slack reads its terms that way, which the maintainer accepted 2026-12-26.

| | Each company's own app | One app in the Marketplace |
|---|---|---|
| Connecting | About ten minutes, by a Slack administrator | One press |
| What passes through us | Nothing | Every approval and reply, of every site |
| What we run | Nothing | A service that must always be up: Slack calls one address for an app, so it has to pass each call to the right site |
| A site on a private network | Works | Needs a connection of its own out to that service |
| Listing | None | Ten active Slack workspaces first; a review of up to ten weeks, and up to six for each change of features or permissions; no fee |
| We also need | Nothing | A privacy policy, a support page answered in two working days, a page for the app, and a security review |
| Comments in both directions | Allowed by the app's owner | At risk: apps that export message data are refused, and broad reading of channels is restricted |

The review's times and conditions are from its [guidelines](https://docs.slack.dev/slack-marketplace/slack-marketplace-app-guidelines-and-requirements) and
[review guide](https://docs.slack.dev/slack-marketplace/slack-marketplace-review-guide), read 2026-12-26.

## Open decisions

1. **Where it lives.** a. In the CMS, off until connected (recommended). b. An extension, once extensions may do what it needs.
2. **How far the first release goes.** Decided: told, and approvals.
3. **Approving in Slack.** a. On for every workflow once connected, with a switch on each to turn it off (recommended). b. Off until a workflow
   allows it. c. Told in Slack, decided only in the back office.
4. **Publishing a release from Slack.** a. Yes, asking first (recommended). b. Schedule only. c. Neither.
5. **How comments go.** a. Both ways, in threads under a message Crombolo posted (recommended). b. To Slack, answered there with *Reply*
   alone, which needs no permission to read a channel. c. To Slack only.
6. **What a channel is shown** unless changed. a. Names only (recommended). b. Names and comments.
7. **How someone is linked.** a. By themselves, signed in to the back office (recommended). b. An administrator may also link people, for a site where
   everyone signs in through one provider.
8. **Which app.** Decided (maintainer, 2026-12-26): each company's own. No Marketplace listing and no agreement with Slack: if it can't be
   built without them, it isn't built.
9. **Teams.** a. Slack alone, with what isn't Slack's kept apart so that Teams can follow (recommended). b. Both designed together.

## Outline of the work

| Step | What | Size |
|---|---|---|
| 1 | A trial of the connection, both ways in, on a site with two servers | S |
| 2 | Connecting a site: the screen, the app's manifest, keys, `crombolo slack connect`, `status`, `test`, `disconnect` | L |
| 3 | Linking a person's account, in *Your profile* and from the command line | M |
| 4 | Told: approvals, releases and mentions, to channels and people, with one message kept up to date | L |
| 5 | Approve, reject and accept what is taken away | L |
| 6 | Releases made, filled, scheduled and published | L |
| 7 | Comments: *Reply* and *Resolve* | M |
| 8 | Comments: threads the same on both sides, edits and deletions included | L |
| 9 | A guide and a walkthrough, and a security review of steps 3, 5 and 6 | M |

The screens in Settings and *Your profile* and the messages themselves need a design board, approved before step 2.
Steps 3 to 8 are tested against a stand-in for Slack; nothing in the suite calls the real one.

## Slack's rules this rests on

Read 2026-12-26 in its developer docs:

- A press or a command is acknowledged within [3 seconds](https://docs.slack.dev/interactivity/handling-user-interaction/), and a form must
  be opened within 3 seconds of it. An [event](https://docs.slack.dev/apis/events-api/) not acknowledged is sent again up to three times.
- [Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/) allows 10 connections, renewed every few hours, and no
  Marketplace listing.
- An app is created from a [manifest](https://docs.slack.dev/app-manifests/configuring-apps-with-app-manifests/), which a link can carry.
- About [one message a second](https://docs.slack.dev/apis/web-api/rate-limits/) for each channel. The
  [2025 limits](https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps/) are on reading a channel's
  history, which this never does, and spare an app a company makes for itself.
- Reading replies needs `channels:history`, and `groups:history` for a [private channel](https://docs.slack.dev/reference/events/message.groups).
  Slack doesn't state that the app must be in the channel; its docs imply it. The trial checks.
- Whether a company's limit on editing messages also stops an app from [updating its own](https://docs.slack.dev/reference/methods/chat.update/) isn't said.
  If it does, a new message is posted instead.
