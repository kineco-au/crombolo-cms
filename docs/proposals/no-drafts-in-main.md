# No drafts in Main: the workspace is the draft

**Status:** accepted, 2026-12-30, for 0.118.0 and built first; stories once the design for scheduling is approved · **Date:** 2026-12-30

Take *Save* out of Main. What is in Main is published, or is a page that is down. Unfinished work
is in a workspace, and anything that goes live or comes down at a time is a scheduled workspace.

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

Decided by the maintainer, 2026-12-30.

1. **Main has no *Save*.** What is left is *Publish*, which is asked for and never follows from a
   save, and saving into a workspace (*Save into workspace*, *Save as new workspace*, as a site
   whose Main takes changes only from a workspace has them now). A site that works in Main still
   does: it edits and publishes. Workspaces are not made the only way.
2. **At the upgrade, each person's drafts move into a workspace of their own,** named for what it
   is. Nothing goes live unasked and nothing is lost; each person publishes theirs, goes on in
   it or discards it. Those of someone no longer on the site go to an administrator. After the
   upgrade Main has no draft.
3. **A page has no times of its own.** *Publish at* and *unpublish at* both go: going live or
   coming down at a time is a scheduled workspace. At the upgrade each time waiting becomes a
   workspace scheduled for that time.
4. **A time is set on a workspace and nowhere else.** A page has no time of its own (the
   maintainer, 2026-12-30). It is set on the workspace's own screen, where any workspace is
   published or scheduled: there is no dialog for it, and none for publishing a workspace
   either.
   - **In a workspace the bottom bar is the page's:** *Save*, and *More* with *Unpublish* or
     *Bring back*, as now. What is the workspace's is at the top, beside its name, on every
     screen: *Publish*, with *Schedule…* beneath it, both leading to that screen.
   - **In Main** *Publish* stays in the bottom bar, where people who know Umbraco look for it.
     *Schedule publish…* and *Schedule unpublish…* in its menu are wrappers: they make a
     workspace named after the page, put the edit in it or take the page down in it, and open
     its screen.
   - A page in Main names the workspaces that change it, with their times, and leads to them.
   - For someone who looks for *Publish* where Umbraco has it, the message after a save in a
     workspace says where it was saved and leads to publishing it.
5. **From the command line an edit never publishes.** `--publish` and `--to-main` both go.

   | To do this | Command |
   |---|---|
   | Edit a page | `crombolo content update <page> … --workspace <name>` |
   | Publish that work | `crombolo workspace publish <name>` |
   | Put up a page that is down | `crombolo content publish <page>` |
   | Take a page down | `crombolo content unpublish <page>` |

   `content update` with no workspace is refused, saying so. `content publish` and `content
   unpublish` do what the back office's buttons do on that site. `site import` lands in a
   workspace, published by `workspace publish`. An API client is held to the same: an edit
   names a workspace, and a publish is a request of its own.

**Pages that are not live** follow from rules there already ([What goes
live](../workspaces.md#what-goes-live-story-793)): a new page is made live with *Publish* or
made in a workspace; a page that is down is edited in a workspace and stays down with the
change unless it is brought back there; a page down at the upgrade stays as it is.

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

- The questions about a draft in Main: `publishes-shared-draft` and what is agreed to, the
  draft's part of what is in the way of a scheduled workspace (`817`), and `926`'s four states,
  which become two.
- A page's own times, their job and `content unschedule`.
- `--publish` and `--to-main`, and the `save-draft` of the publishing request in Main.

## What people must be told

It takes things away. The release notes say, before anything else: *Save* in Main is gone and
where each person's drafts are; where a page's times went; the flags that are refused and what
to write instead; and that a site passing changes to another sees a scheduled page go live
there once the change is carried over, not at the same minute. People who host are told when
the release is announced, ahead of upgrading.

## With the rest of 0.118.0

Built before `1087`, which writes down where an item is, and `1088`, which makes one module of
it: those rules are then written once, without a state that is going. `1100`, three clear runs
of the sequences, is still the last story of the release.

## Alternatives

- **Workspaces always on,** nothing written to Main but by publishing one, a quick publish a
  workspace made and published unseen. Takes the same state away and every direct write with
  it. Breaks the habits of every site that works in Main, and comes near the workspace of
  one's own that story `670` took away. Not chosen; it can follow.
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

To be written once the design is approved, about eight: *Save* out of Main in the back office;
the upgrade that moves drafts; a page's times out, and the upgrade that moves them; the two menu
items and what a page says; what the review of scheduling changes; the command line and API
clients; the draft's rules and tests taken out; the release notes and the word to people who
host.
