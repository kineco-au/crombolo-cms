# Main is read only: it changes when a workspace is published

**Status:** accepted, 2026-12-30, for 0.118.0 and built first; stories once the design is approved · **Date:** 2026-12-30

What a workspace can hold is read only in Main, on every site. All work is done in a workspace,
and Main changes in one way: a workspace is published, now or at a time. Main has no drafts, no
*Save*, no *Publish* of its own, and no page has a time.

## Why

Asked for by the maintainer on 2026-12-24, “we completely drop Umbraco's draft page system so it
doesn't cause conflicts with ours so all publish scheduling happens through workspaces”, and put
off in [scheduled releases](scheduled-releases.md). Drafts in a workspace went with story `793`.
Drafts in Main stayed.

A page in Main can be live with a newer draft saved over it: two versions of one page in one
place. A workspace is a second way to hold work that is not live yet, and the two meet.

- **About ten stories of faults** in 0.116.0 and 0.117.0 are a draft in Main meeting something
  else: `899`, `926`, `969`, `981`, `1044`, `1061`, `1075` among them.
- **Every operation is tried four times.** The tests of `926` try each operation in a workspace
  against a page of Main's that is live, never published, live with a newer draft, and down
  with a draft.
- **Each way of publishing has a question of its own** about a draft in Main that would go live
  with it (`817`, `publishes-shared-draft`): a publish, an import, a schedule, a release, an
  approval. About a third of the rules for a scheduled workspace are for this.

“Draft” is two things, and one of them is the cause. A newer draft over a live page is two
versions in Main, and goes. A page that is not live, never published or taken down, has one
version, and stays: taking a page down needs it.

## What changes

Decided by the maintainer, 2026-12-30, in this order. The first answer was that Main loses
*Save* and keeps a *Publish* of its own; the last, that Main is read only, replaced it.

1. **What a workspace can hold is read only in Main:** pages, media, Library items, types and
   code, settings. A page opens read only with *Edit in workspace*, which offers the workspaces
   that already change it and a new one named after the page. Taking a page down and putting one
   up go through a workspace too. What no workspace holds is changed in Main as now: users and
   groups, hostnames, webhooks, workflows and the like. The setting `mainWorkspaceOnly` goes: it
   is how every site works.
2. **Publishing is always asked for.** Nothing is published because it was saved, and no
   workspace is made and published unseen.
3. **At the upgrade, each person's drafts move into a workspace of their own,** named for what it
   is. Nothing goes live unasked and nothing is lost; each person publishes theirs, goes on in
   it or discards it. Those of someone no longer on the site go to an administrator. After the
   upgrade Main has no draft.
4. **A page has no times of its own.** *Publish at* and *unpublish at* both go. At the upgrade
   each time waiting becomes a workspace scheduled for that time.
5. **A time is set on a workspace and nowhere else,** on the workspace's own screen, in a
   section named *Scheduling*. There is no dialog for it, and none for publishing a workspace
   either. The section has a part for each thing that can be given a time, and all of it may
   be left as it starts:
   - ***Publish*,** where the workspace puts anything live or changes it: *Now*, as it starts,
     or *At a time*.
   - ***Unpublish*,** where the workspace puts a page up, new or brought back: *No time*, as it
     starts, or *At a time*. A workspace that only takes pages down has *Unpublish* alone,
     starting at *Now*.

   Each part says what it does, such as "1 page goes live". The button reads *Publish* or
   *Unpublish* while nothing has a time, and *Schedule* once something has.

   **A time to unpublish.** When the workspace is published, a second workspace is made that
   takes down the pages the first put up, and is scheduled for that time by whoever set it. It
   is a workspace like any other from then on. What the first one edited is left as it is: it
   takes down, it does not undo. An undo at a time was the other meaning, and may be added
   beside it. On a page a workflow covers, one approval is for both times, as both are shown
   when it is sent.
6. **The bottom bar is the page's, and the top is the workspace's.**
   - In Main: *Edit in workspace*, and beside it *Unpublish…* on a live page or *Publish…* on
     one that is down. Each makes a workspace named after the page, with the page taken down
     or brought back in it, and opens its *Scheduling*.
   - In a workspace: *Save*, and *More* with *Unpublish* or *Bring back*, as now. *Publish*
     is at the top beside the workspace's name, on every screen, with *Schedule…* beneath it.
   - A page in Main names the workspaces that change it, with their times, and leads to them.
   - For someone who looks for *Publish* where Umbraco has it, the message after a save says
     where it was saved and leads to publishing it.
7. **From the command line an edit never publishes.** `--publish` and `--to-main` both go.

   | To do this | Command |
   |---|---|
   | Edit a page | `crombolo content update <page> … --workspace <name>` |
   | Take a page down, or bring one back | `crombolo content unpublish <page> --workspace <name>`, `content bring-back` |
   | Publish that work | `crombolo workspace publish <name>` |

   A command that changes content and names no workspace is refused, saying so. `site import`
   lands in a workspace, published by `workspace publish`. An API client is held to the same.

**What it costs.** A quick fix is *Edit in workspace*, the change, *Save*, *Publish*, and the
panel's button, where it was the change and *Save and publish*. A page taken down in a hurry is
three clicks, and waits for approval where a workflow covers it. Every site that works in Main
today works in workspaces after the upgrade.

## Scheduling, to be designed

New interface, so drawn on a design board and approved before the stories are written. What a
scheduled workspace does today that the design must look at:

| Today | Here |
|---|---|
| A workspace has one time, for all of it | Fits a workspace that holds one page |
| It is read only while it waits | A scheduled edit is changed by taking the time off and setting it again |
| More than an hour late, it is not published | Wrong for a page coming down: it should come down when the site is next up |
| It is published on the rights its scheduler has at the time | Someone who has left, or lost the right, leaves the page up |
| An edit of the page in Main is not in the way of taking it down | Right: a time a month ahead outlasts edits |
| Each is a workspace in the lists | Twenty times are twenty workspaces: they must not crowd the work |
| A page a workflow covers is scheduled once approved | The menu item sends it for approval first |
| A page says little of what is scheduled for it | It says when it comes down or goes live, and leads there |

## What goes

- Every direct write to Main of what a workspace can hold, with the setting that chose between
  the two ways and the buttons that said which.
- The questions about a draft in Main: `publishes-shared-draft` and what is agreed to, the
  draft's part of what is in the way of a scheduled workspace (`817`), and `926`'s four states,
  which become two.
- A page's own times, their job and `content unschedule`.
- `--publish` and `--to-main`, and the `save-draft` of the publishing request in Main.
- The dialog that asks when a workspace is published.

## What people must be told

It takes things away. The release notes say, before anything else: Main is read only and how a
change is made now; where each person's drafts are; where a page's times went; the flags that are refused and what
to write instead; and that a site passing changes to another sees a scheduled page go live
there once the change is carried over, not at the same minute. People who host are told when
the release is announced, ahead of upgrading.

## With the rest of 0.118.0

Built before `1087`, which writes down where an item is, and `1088`, which makes one module of
it: those rules are then written once, without a state that is going. `1100`, three clear runs
of the sequences, is still the last story of the release.

## Alternatives

- **Main loses *Save* and keeps a *Publish* of its own,** so a site may still edit and publish
  in Main. The first answer. It left a page edited in Main whose edit could not be saved there,
  and a bottom bar that mixed the page's buttons with the workspace's. Replaced.
- **A publish in one step,** a workspace made and published unseen. Not chosen: a publish is
  asked for.
- **Read only for edits, with a direct *Publish* and *Unpublish* kept in Main.** Three ways for
  Main to change, not one. Not chosen.
- **One workspace for the whole site's drafts** at the upgrade. Everyone sees everyone's, and
  it goes live together. Not chosen.
- **Drafts asked about as each page is next opened.** Main keeps drafts for as long as nobody
  opens those pages, so none of the code can go. Not chosen.
- **Only *publish at* goes,** and a page keeps a time to come down. Two ways to do something at
  a time. Not chosen: the menu item gives the same with one.
- **A save to Main from the command line makes a workspace for it.** Workspaces nobody asked
  for. Not chosen.
- **`--to-main` kept as one step.** Not chosen: a publish goes through a publish command.
- **A release of its own,** or 0.119.0 after the rules are written. Not chosen.

## Outline of the stories

To be written once the design is approved, about nine: Main read only in the back office, with
*Edit in workspace*; the workspace's *Scheduling* and its *Publish* at the top; the direct writes
to Main taken out;
the upgrade that moves drafts; a page's times out, and the upgrade that moves them; the two menu
items and what a page says; what the review of scheduling changes; the command line and API
clients; the draft's rules and tests taken out; the release notes and the word to people who
host.
