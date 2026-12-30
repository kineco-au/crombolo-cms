# Main is read only: it changes when a workspace is published

**Status:** accepted, 2026-12-30, design approved the same day; stories `1114` to `1125`, for 0.118.0 and built first · **Date:** 2026-12-30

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
button there, where it was the change and *Save and publish*. A page taken down in a hurry is
three clicks, and waits for approval where a workflow covers it. Every site that works in Main
today works in workspaces after the upgrade.

## The design

Drawn on a design board and approved by the maintainer, 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>. Sixteen artboards:
a page in Main, live and down; a page in a workspace, and just after a save; *Scheduling* on a
workspace, as it starts, with both times and once scheduled; the same for a workspace that
takes a page down; the list of what is scheduled; a time missed or that can't be kept; and
what each person is told after the upgrade; and, added and approved later the same day, *Request to
publish*: the workspace of someone who may not publish it, once requested, in a publisher's
inbox, and opened there.

**Someone who may not publish** asks with *Request to publish* (`1138`): on the workspace's
screen a section *Notifications*, below *Scheduling*, lists every group that may publish it,
all ticked, and the person takes out those not to be told. What they took out is remembered.
Each person in a chosen group gets it in their inbox and publishes it or sends it back.

**An administrator's undo** goes through a workspace too (`1119`): *Undo <name>*, opened at
*Scheduling*.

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

## The stories

| Story | What |
|---|---|
| `1114` | What a workspace can hold opens read only in Main, with *Edit in workspace* |
| `1115` | In a workspace the bottom bar is the page's, and *Publish* is beside the workspace's name |
| `1116` | A workspace is published or given a time in *Scheduling*, on its own screen |
| `1117` | A workspace that puts a page up can be given a time to take it down |
| `1118` | *Publish…* and *Unpublish…* on a page in Main open a workspace made for it |
| `1119` | Main takes changes only from a workspace that is published |
| `1120` | From the command line a change names a workspace and never publishes |
| `1121` | At the upgrade each person's drafts in Main move into a workspace of their own |
| `1122` | A page has no times of its own, and each one waiting becomes a scheduled workspace |
| `1123` | The rules for a draft in Main are taken out |
| `1124` | The pairs and sequences of operations do their work in workspaces |
| `1125` | People are told that Main is read only before they upgrade |
| `1126` | The tests set a site up the way a site is changed |
| `1138` | Someone who may not publish a workspace asks for it with *Request to publish* |

`1126`, `1114`, `1116` and `1120` can be started together. `1087` waits for `1123`.
