# 1176 — A workspace says whether a page will be live

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1088, 1123

## Story

As an editor, I want a workspace to know, for each language of a page, whether it will be live, so that what I see before publishing is what the site has after.

## Context

Item 5 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md), and the longest list of faults: `899`, `919`, `926`, `1044`, `1051`, `1055`, `1061`, `1076`, `1083`, `1143`.

**Read in the code 2026-12-31, nothing run. The premise holds.** What a page will be is worked out from these, on the page's row in the workspace and again on each language's (`workspace_document`, `workspace_document_culture`):

- whether the page was made there (`created`);
- whether it is published there (`published`);
- how it stood in Main when it was first changed there (`base_published`: yes, no, or empty for one made there);
- and, in some places, whether the publish it points at is the workspace's own (`published_event_id`), which makes four.

| Where | What it answers | From |
|---|---|---|
| `#loadInWorkspace`, `documents.ts` | The state of the page and its languages, as an editor has them | `published` and whether it is edited |
| `#workspaceCultures`, `#culturesAsSeen` | The languages, for what is mandatory and what unpublishing leaves | `published` of the language |
| `#liveHere`, `workspaceLiveness` | Whether it is live there | All three; a language counts where it is published, or the page is and the language has no base |
| `#workspacePublishedRow` | The preview and the workspace's site | A language counts where it is published or has no base, whatever the page is |
| `liveness`, `workspace-merge.ts` | What publishing does | All, with Main as it is now |
| `affected-items.ts`, `takenIn` in `change-does.ts` | What a change says it does: *takes down*, *puts back* | The columns as they are |

`change-transfer.ts`, `content-commands/publish.ts`, `language-removal.ts` and `language-setting.ts` read them too.

**Where two disagree:** a page made in a workspace has the state of a draft by the first and is live by the third and the fifth. So an editor is told *Draft* of a page that publishing puts live. A language added to a page made there and then taken down whole is live to one and not to another.

`docs/workspaces.md`, "What goes live" (`793`), has the rule the publish follows: nothing in a workspace is a draft.

## What it waits for

`1123` takes the rules for a draft in Main out, with `asPublished` and `main-drafts.ts`, and `1088` moves the reading of rows. About half of the table above changes with them. Step 1 is firm; do the rest once both are in, reading the table again. Before `1185`, which writes this through one function.

## To decide

**What a workspace says of a page before it is published.** Today it uses a site's words: *Published*, *Draft*, *Unpublished*.

| | Means | For | Against |
|---|---|---|---|
| **A, today's words, made true** (recommended) | A page made there that publishing puts live says *Published*, as one changed there does. One that won't be live says *Unpublished*. One the workspace leaves alone looks as it does in Main | Nothing to learn. What is said and what is published agree | *Published* in a workspace means *will be* |
| B, words of its own | *Will be live*, *Won't be live*, and nothing where it is as Main has it | Says exactly what it means | New words in the tree, on the page, in lists and in the API. Needs a board, and new pictures in the guides |
| C, as today | The code is joined and a page made there keeps *Draft* | No visible change | What the story is for stays wrong |

Where Main takes a page down after the workspace changed it, it stays down and the workspace says so, as `793` has it. That isn't changed.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The table of cases,** `tests/will-be-live.test.ts`: made there, made there and taken down, a language added, one language taken down, live and changed, down in Main and changed, restored, copied in, brought by an import and by a change, and Main taking it down meanwhile. For each: the state an editor is given, the preview, what the change says it does, and what publishing did. The ten faults above are each a case. Those that disagree fail.
2. **`willBe(row, page, main)`** in `packages/data/src/places/live.ts`, beside `1088`'s module: pure, gives `live`, `down` or `as-main` for the page and each language, from today's columns. The six places ask it. No migration yet, so this can land alone, and it mends what people see.
3. **The column,** `goes`, on both rows, by a migration (expand) that fills it with `willBe`. The page's own is for items without languages, and for *the whole page is down*.
4. **The writers set it:** publish and unpublish in a workspace, `bringBack`, `arrivesDown`, `arrivesLive`, `make`, a language removed, an import and a change from another site. Then `willBe` reads the column and Main, and the old facts are read nowhere else. A test over the source holds that.
5. The old columns are still written until the release after, for a server on 0.118.0 beside. A row that server wrote has no `goes`, or one that no longer agrees, and is worked out from the old columns as it is read.

`as-main` is asked of Main as it is at the publish, not as it was. That keeps *Main took it down meanwhile* right, and is why this isn't a plain yes or no.

**What may break.** The publish takes its answer from here, so a wrong row puts a page live or takes it down. In the sequences, a check compares the column with the old facts after every operation. Speed: the tree asks for many rows at once, so `willBe` is given what was read and reads nothing.

## Acceptance criteria

- [ ] For every row of the table, what the editor is told, the preview, what the change says and what publishing does agree, on SQLite and Postgres. The cases that disagree today failed first.
- [ ] Each of the ten faults above has its case.
- [ ] A page made in a workspace says *Published* or *Unpublished* as decided above, in the tree, on the page, in lists, in the API and from the command line.
- [ ] One function reads the old facts, and a test fails where another does.
- [ ] Open workspaces are carried over by the upgrade. One that can't be is named by `crombolo upgrade check`.
- [ ] Beside a server on the release before, a page changed by either is published the same.
- [ ] The migration is undone in every test that rewinds.
- [ ] What pins today passes unchanged but for the state the decision changes: `workspace-published-whole*`, `publish-says-what-goes*`, `staged-made-then-down`, `undo-leaves-down*`, `replace-takes-down*`, `live-pages`, `publish-by-mains-version`.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases, and a random run of twenty minutes on each finds nothing.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences.
- [ ] `docs/workspaces.md`, "What goes live", names the column. Release notes, with what people would notice.

**Design.** None, as the words are there already. Words of its own would need a board first.

**Size:** L, right. Steps 1 and 2 are an M that mends what people see; the column could follow.
