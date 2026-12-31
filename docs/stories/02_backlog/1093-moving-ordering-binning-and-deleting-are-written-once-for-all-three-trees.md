# 1093 — Moving, ordering, binning and deleting are written once for all three trees

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1092, 1202

## Story

As a developer, I want one piece of code to move, order, bin, restore, delete and copy a page, a media item or a Library item, so that a fix reaches all three.

## Context

Part 2 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). `1092` lists what the three do differently and which differences are meant. This story makes the rest one.

Each kind keeps what is its own: a page its addresses and redirects, whether it is live and who may see it; a media item its files, kept for some days after a deletion, and its work in the background; the Library its folders.

Read in the code of the 0.118.0 branch, nothing run:

- `operations.ts` (2,473 lines), `media-operations.ts` (1,780) and `element-operations.ts` (884) are three sets over one repository. The Library goes through `ElementStore` (`packages/server/src/adapters/elements.ts`), and has a second set for folders.
- There are three types of event (`DocumentEvent`, `MediaEvent`, `ElementEvent`) and three functions each for the log and for webhooks. A publish raises only the first, and `asMediaEvent` and `asElementEvent` (`content-events.ts`) turn it into the others.
- Restoring is a change for all three already (`1151`): what they share is `RestoreAsChange`.
- After `1119` moving, ordering, binning and copying are reached in a workspace only. Deleting for good and emptying the bin stay in Main, at once.
- `1202` leaves the tree and bin methods of `documents.ts` to this story (`moveToRecycleBin`, `delete`, `deleteNodes`, `move`, `copy`, `sort`, `sortChildrenBy`, `restore`). They are one for all kinds already, so for them it is only a move into modules.

## What it waits for

`1092`, for the table, and `1202`, for the shape of a module of `documents.ts`. Better after `1088` too: a place is then asked for once and not in three files. Steps 2 to 5 are firm in shape. How much a kind does for itself waits for the table.

## To decide

Each is a difference `1092` found that people can see.

### 1. What webhooks hear when `crombolo recycle-bin empty` deletes media

It deletes the items one after another. For pages each raises `Crombolo.ContentDelete`. For the Library one `Crombolo.ElementEmptiedRecycleBin` names them all. For media nothing is raised, so a system that mirrors media never hears of it. The back office's *Empty* does say so, once.

| | Means | For | Against |
|---|---|---|---|
| **A, media raises `Crombolo.MediaDelete` for each** | As pages do, and as media that goes from the bin by itself does | Nothing that is raised today changes. The gap is closed | Pages and the Library still differ |
| **B, all three raise one event with the keys** | `…EmptiedRecycleBin`, once | One rule, and few deliveries | A site that hears `ContentDelete` from the command stops hearing it, so it needs a notice and a route |
| **C, as it is** | It is written in `docs/webhooks.md` | Nothing changes | Media goes without a word |

I recommend A.

### 2. What the audit log says when the Library's bin is emptied

For pages and media there is an entry for each item, and one for the emptying. For the Library there is one entry, which names nothing.

| | Means | For | Against |
|---|---|---|---|
| **A, an entry for each, as for pages** | *Delete* with the item's name, then the emptying | Who deleted an item for good can be found | A large bin makes many entries, as a page bin does |
| **B, as it is** | One entry | A short log | An item is gone and the log doesn't say which |

I recommend A. The webhook stays one event, with the keys.

### 3. Several Library items moved or binned in one command

`crombolo content move library:/A library:/B --to library:/Menus` moves them one at a time, and `content delete` bins them so. Where `B` is refused, `A` has moved, and the refusal says so. For pages and media none moves, and each that can't is named.

| | Means | For | Against |
|---|---|---|---|
| **A, all or none** | As pages and media | A refusal leaves nothing half done. The dry run and the command ask one thing | A script that relied on the first ones being done finds none done. The refusal lists each |
| **B, as it is** | One at a time | Nothing changes | The Library stays apart |

I recommend A, in the release notes. Folders are changed in Main and items in the workspace, so in a workspace a command that names both checks both before either is written.

**Settled in the plan and not asked:** several deleted from the bin. Something gone already, or restored since, is passed over for every kind, which the command does before it asks. Anything else that is refused is refused before the first goes. Media still goes in chunks, as one transaction for thousands of files would hold Main.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Once `1092` and `1202` are in, read the table again** and correct steps 2 to 6 to it.
2. **Tests first.** `tests/tree-operations.test.ts`: a table of cases that runs each operation for each kind it has, in a workspace and where it stays in Main: done, refused for each reason, tried as a dry run, and what was recorded. It passes on today's code but for the three accidents above, whose cases fail. The payload of each supported event is held by name in it, from `webhook-events-440.test.ts` and `media-announced-as-media.test.ts`.
3. **`packages/content/src/tree-operations.ts`:** `createTreeOperations(kind, own)`. It keeps the order: read, ask, decide, write, record. What it decides (what is refused, what is passed over, in which order things go) is a function in `tree-decisions.ts`, with a table of cases and no site. `own` is a small object for each kind: its rights, its words, what else refuses, and what follows the write (redirects, files, a job).
4. **One kind at a time,** each a commit that passes alone: the Library and its folders, media, pages. The three files keep the operations they export and hand them on, so no handler or command changes.
5. **One event of the tree,** `TreeEvent`, with the kind in it, and what it was moved from and the order before in one shape. `treeWebhookFor` and `treeAuditFor` turn it into the names there are now. `asMediaEvent` and `asElementEvent` lose the cases of the tree.
6. **The three decisions,** a commit each, with the case that failed.
7. **The tree and bin methods of `documents.ts`** move into modules, as `1202` moved the others. Nothing else changes in this commit.
8. **`tests/tree-operations-once.test.ts`:** reads the source, and fails where one of the three files calls the repository's `move`, `sort`, `moveToRecycleBin`, `delete`, `deleteNodes`, `restore` or `copy` itself.

**What is risky, and how it is tried**

- A refusal that comes after something is written: the cases compare the rows before and after each refusal.
- The words of a refusal, which scripts and tests read: they stay, by kind, in `own`.
- Media's work in the background: a branch of more than 5,000 is binned, and a bin emptied, with the chunk made small (`emptyBinChunk`), as today's tests do.
- Speed: the large benchmark, for a branch binned and a bin emptied.

**Several servers and an upgrade.** Nothing is stored differently. An event waiting to be sent across the upgrade is sent as it was.

**Size:** L. `1119` takes the direct writes away but not the three sets. If it has to be shorter, step 7 is a story of its own: nobody waits for it.

## Acceptance criteria

- [ ] Moving, ordering, binning, restoring, deleting, deleting from the bin, emptying the bin and copying are one set of operations that is told the kind. A test fails where `operations.ts`, `media-operations.ts` or `element-operations.ts` writes one of them itself.
- [ ] What they decide is in functions of what was read, each with a table of cases. No function of 150 lines or more has arrived or grown.
- [ ] They raise one shape of event, and write the log through one function. Each event that `1092` lists as supported keeps its name and shape: `bun run generate` changes nothing in the supported API.
- [ ] The three decisions are recorded here with the maintainer's answers and built so, each with a test that failed first and a line in the release notes.
- [ ] Each other difference `1092` marked as an accident is gone.
- [ ] `tests/tree-operations.test.ts` runs each operation for each kind on SQLite and Postgres.
- [ ] The tree and bin methods of `documents.ts` are modules, and the class's public methods are the same.
- [ ] The pairs and the kept sequences of `938` and `1049` pass unchanged on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] The commands that do these (`crombolo content` for pages and the Library, `media` and `recycle-bin`) answer as before but for the decisions: their tests pass unchanged otherwise.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] The three files are shorter together than at 0.117.0, with the figures here.
- [ ] `docs/tree-operations.md` has one column where the kinds are now one, and `docs/webhooks.md` and `docs/audit-log.md` say what the decisions change.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`. There is no migration.
