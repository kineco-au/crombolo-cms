# A model in six sentences: a workspace before publishing, a change after, and a short list of settings

**Status:** accepted, all of it for 0.119.0 and built first (maintainer, 2027-01-01). The sentences as accepted are in `AGENTS.md` and `docs/architecture.md`, and differ from those below · **Date:** 2027-01-01

Git is easy to hold in the head: a commit, a branch, a merge, and every file is treated alike. Crombolo asks
more of a developer or an administrator than its subject needs. This proposes to write the model down in six
sentences, hold every story to it, and take out what doesn't fit. It was **read, not run**, on the 0.118.0
branch at `93bd02cd8`. Each item can be accepted alone.

## The problem

An editor's model is nearly simple after 0.118.0: Main is live and read only, work is done in a workspace,
and publishing puts it live and can be undone. A developer's and an administrator's is not.

- **The rule has more exceptions than cases.** Story `1119`'s table of what may change Main has twenty rows,
  and in twelve the answer is "stays".
- **What isn't live yet has five names:** a workspace, a change with no workspace, an import staged as it
  came, an undo that waits to be published, a linked workspace. In the database the second and third are
  already workspaces (`change_only`, `docs/changes.md`).
- **Eleven commands move work between sites:** `push`, `pull`, `export`, `import`, `site import`,
  `site apply`, `site deploy`, `workspace push`, `workspace pull`, `workspace open --from`, `changes stage`.
  `crombolo workspace` has 33 commands and `crombolo changes` has 11, eight of which a workspace has too
  (`check`, `publish`, `discard`, `request`, `send`, `send-back`, `unschedule`, `withdraw`).
- **Two classes of thing with no sharp line between them.** Pages, media, Library items, types, files and
  the dictionary go through a workspace. Folders of the Library, of blueprints and of types, member types,
  workflows, hostnames, languages, users and groups, and webhooks don't. Each of those has its own answer
  to four questions: how it is edited, how it is undone, what an import does with it, and whether it
  travels to another site.
- **A type is in two stores,** a file and rows, kept in step by a sync.
- **It takes 8,472 lines to say:** `docs/workspaces.md`, `docs/changes.md`, `docs/content-transfer.md` and
  `docs/remote-protocol.md` together.

**What it costs.** Most questions put to the maintainer while 0.118.0 was built were about an exception,
not a case: a site's own code (`1280`), the commands that pull from another site, a type's *Source* tab, a
folder profile. Most faults found were on a line between two of these ideas: a folder a workspace can't
hold (`1273`, `1279`), a save to a file beside an import (`1284`), a change taken by a site that had deleted
what it names (`1153`, `1279`).

**What is the subject's own.** Git has files and nothing else: no live site, no rights, no approvals, no
times. Some of the difference stays whatever is done. This is about the rest.

## The proposal

### 1. The model, written down once

A page at the root of `docs/`, read before any other, and in the guides in plainer words still.

1. **Main is the live site, and nobody edits it.**
2. **Work is done in a workspace,** which is Main with that work's differences.
3. **Publishing a workspace puts all of it live at once. What was published is a change,** and nothing else
   is called one.
4. **Whatever would alter Main makes a workspace:** an undo, an import, what is brought from another site,
   something restored. Some are published in the same step, and some can't be edited until somebody chooses to.
5. **A site's settings are a short list, set directly by an administrator or a command.** They are in no
   workspace and no change, and they don't travel between sites.
6. **The site itself writes to Main:** its code, its jobs and its extensions. A person never does.

Every story's doc then says which sentence it rests on, or names the exception it adds to one list kept
beside the six. An exception nobody can justify in a line is a fault in the design, found before it is built.

### 2. One name before publishing

Sentences 3 and 4. *A change with no workspace*, *staged* and *an undo waiting* become **a workspace**,
shown locked where it can't be edited yet, with *Edit in workspace* as now. The store already has it so.

- The back office's lists and the docs say workspace before publishing and change after.
- `crombolo changes` lists what was published and `crombolo revert` undoes one, as now. The eight commands
  of `changes` that a workspace has too become that workspace's, with the old names kept as aliases for a
  release.

### 3. A sharp line between content and settings

Sentence 5. **Content is whatever a person makes on the site, and all of it goes through a workspace:**
folders of the Library, of blueprints and of types among it. **Settings are a fixed list,** printed in the
docs and by `crombolo status`: users and groups, workflows, hostnames, languages (`946`, `1233`), webhooks,
notifications, and whatever the decisions below add.

- A setting is set directly, by an administrator or a command, is not undone by a change's undo, and is
  left alone by every import, push and deploy, which name what differs. This is the maintainer's rule for
  packages of 2026-12-31, applied to every act.
- With no setting in a change, the administrator's undo "at once" for a change that holds what no
  workspace can (`1119`) has nothing left to do, and goes.
- A new site's first settings come from a file of their own (`1258`).

### 4. One rule for who writes Main directly

Sentence 6. `1119`'s table becomes three lines: a person publishes a workspace; the site itself writes
directly (its code where it names no workspace, `1280`; jobs; an extension's own content at install; what
leaves the recycle bin by itself); settings are set directly. What is left over is the list of exceptions,
which today would hold *Delete permanently* and *Empty*, a new site's first content, and a change applied on
a site whose content is locked.

### 5. Four commands between sites

`push` and `pull` between two sites, `export` and `import` for a file. Each makes a workspace on the
receiving side, named or new, and `--publish` publishes it there, with the rights and workflows of
publishing by hand. `site deploy` stays as the name for a push that publishes. `site import`, `site apply`,
`workspace push`, `workspace pull`, `workspace open --from` and `changes stage` become aliases that say what
to type instead, and go at a release named ahead.

`1222` already makes these one mechanism underneath. This makes them one thing to learn.

### 6. One store for a type

Not designed here: `workspace-types-as-changes.md` proposes it and asks for a trial first. It belongs to
the same aim, and the faults of two stores are the reason to run that trial soon (`1097`, `1284`, the
*Source* tab that no workspace can save).

## Alternatives considered

- **Leave the model and write better guides.** Cheapest. The guides would still have to teach the
  exceptions, and each new story would still add one.
- **Follow Git all the way: everything is a file in a repository, the database a cache.** The simplest
  model there is. It gives up editing by people who have no checkout, per-page rights and approvals as
  they are, and sites that run on a host with no files of their own. Not Crombolo.
- **Only rename (item 2) and leave the rest.** Helps the lists and the docs, and leaves the two classes of
  thing, which is where most faults were found.

## Pros and cons

| | For | Against |
|---|---|---|
| 1. The six sentences | Costs a page. Answers a question before it is asked. Shows an exception as one | Has to be kept true, or it misleads |
| 2. One name | Removes three ideas and eight doubled commands. No change to the store | Words change in the back office, the docs, the walkthroughs and the command line |
| 3. Content and settings | Removes a rule of its own for each kind. Folders stop being special | The largest of these: folders in a workspace is new work in a part that has had faults. Member types need a decision |
| 4. Who writes Main | A table of twenty becomes three lines | None beyond 3, which it rests on |
| 5. Four commands | Two verbs and two more to learn. Scripts get shorter | Names that scripts use today are deprecated: a notice and a release of overlap for each |
| 6. One store for a type | Removes the sync and the journal's reason for being | Large, and unproven until its trial |

## Recommendation

Item 1 now: it changes no code, and 0.118.0 already fits five of the six sentences. Items 2, 4 and 5 for
the release after 0.118.0, before the stories held for 0.119.0 are planned in detail, since they change what
several of those are about. Item 3 with them where it is a list and a rule, and its folders as stories of
their own once sized. Item 6 by its own proposal's trial. All of it before 1.0: after that a name that
changes needs a notice and a way through, as the maintainer has set for every release after 1.0.

## Open decisions

1. **Member types: content or a setting?** They are schema, and members' own data rests on them, yet no
   workspace holds them today and a workflow can cover them. As content they go through a workspace like
   any type. As a setting they are set by command and never travel.
2. **Which else is a setting:** page addresses and redirects, media's access rules, an extension's
   settings. A change holds the last three today.
3. **Whether a locked workspace looks different in the list,** or is told from another only by what it
   offers.
4. **What `crombolo changes publish` and the other seven do after a release of overlap:** go, or stay as
   aliases for good.
5. **How the six sentences are kept true:** by a line in every story's doc alone, or by a test over the
   list of exceptions too, as `tests/main-writes.test.ts` counts the ways round `1119`.

## Outline of the work

| | Work | Size |
|---|---|---|
| 1 | `docs/model.md`, the list of exceptions beside it, a line in `AGENTS.md`, the guides' first page | S |
| 2 | Names in the back office's lists and screens, the docs and walkthroughs; `changes` commands moved with aliases; the remote protocol's names kept | M |
| 3a | The list of settings in the docs and `status`; imports, pushes and deploys leave each and name what differs (most is in `1222`, `1255`, `1256`, `1258`); settings out of a change, and the undo "at once" removed | M |
| 3b | Folders of the Library, of blueprints and of types held by a workspace, published, undone and carried like anything else | L, to be sized by kind |
| 4 | `1119`'s table and `docs/workspaces.md` rewritten on the three lines; a test over the list of exceptions | S |
| 5 | Aliases and their notices; `push` and `pull` take `--workspace` and `--publish` alike; the guides, the walkthroughs and the upgrade notes | M |
| 6 | The trial in `workspace-types-as-changes.md` | by that proposal |

Not covered: rights. Who may do what has ideas of its own to count (a group's rights, start folders, a
page's own rule, a workflow, who a workspace is shared with), and `permissions-tidy-up.md` is where that
begins.
