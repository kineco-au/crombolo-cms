# 1178 — What only Main keeps in files is saved by one function

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1097, 946

## Story

As a maintainer, I want one function to save a file that only Main keeps, so that none of its writers leaves a step out.

## Context

Item 7 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md). Member types, workflows, languages, addresses and an extension's types are kept in files that only Main has. Each writer does some of: lock, check what is scheduled, write, raise the version, record who, tell other servers, put back on failure. Faults: `999`, `1005`, `1008`, `1046`, `1066`, `1069`.

**Read in the code 2026-12-31, nothing run. The premise held for 0.117.0 and is partly overtaken.** The first part of `1097` is in: `savedWhole` (`packages/server/src/adapters/schema-files.ts`) takes the lock, works on a copy, notes the files in the change's own transaction and has them finished by any server. That is most of the *one function* this story asks for.

| Writer | Lock | Asks what is scheduled | Whole or not at all | Recorded in *Changes* |
|---|---|---|---|---|
| A member type, designed (`adapters/content.ts`) | Yes | Yes | Yes, `savedWhole` | Yes |
| A type or a folder of them moved (`type-tree.ts`) | Yes | Yes | Yes | Yes |
| A language added or changed (`ports.ts`) | Yes | Yes | Yes | Yes |
| A language removed (`language-deletion.ts`) | Yes | Yes | Yes | Yes |
| The address settings (`url-settings.ts`) | Yes | **No** | Yes | **No** |
| A type's search engine fields (`seo.ts`) | Yes | By the file writer | Yes | **No** |
| A workflow, designed or removed (`approvals-api.ts`) | **No** | No | **No** | No, by `674` |
| A workflow's own code (`definition-source.ts`) | **No** | Yes | From memory | No, by `674` |
| Workflows turned off and on (`workflows-switch.ts`) | **No** | No | **No** | No; in the audit log |
| A definition's own code (`type-files.ts`) | **No** | Yes | From memory | Yes |
| A type made another kind (`type-kind-change.ts`) | **No** | Yes | From memory | Yes |
| *Settings → Schema*, *Import* (`schema-transfer.ts`) | Let go between the files and the sync | Yes | From memory | **No**; in the audit log |
| An extension's types, swept (`extension-root.ts`) | **No** | No | From memory | No |
| A site file's definitions (`site-schema.ts`) | Yes | No | From memory | With the import |

**The second part of `1097`** puts every *No* and *From memory* in the third and the first column on the journal. What is left for this story is what that part doesn't promise: that they are all one function, that each asks what is scheduled, that each is recorded, and a test that holds it.

The commands are `crombolo types`, `languages`, `workflows`, `domains` and `site urls`. `member-types` and `routes`, which this doc named, aren't commands.

## What it waits for

- `1097`, its second part: it rewrites seven of the rows above. **Read the table again once it is in.** If it has every writer call `savedWhole`, steps 2 and 3 are nearly nothing.
- `946`, which makes languages settings of the whole site, and `1206`, which makes each act in Main a finished change with a name.
- `1119`: a page's type is changed only in a workspace, so *a definition's own code* and *another kind* are left for member types alone.
- `1180` takes the schema store out of `savedWhole`. Either order works.

Step 1 is firm and can be done now.

## To decide

**A workflow saved, in *Changes*.** Since `674`, on purpose, it isn't: it takes effect at once and no change ever carries one. Saving one in the designer isn't in the audit log either; turning one off is.

| | Means | For | Against |
|---|---|---|---|
| **A, in the audit log** (recommended) | *Saved the workflow "Policy sign-off"*, with who and when, in *Settings → Audit log* and `crombolo audit` | Who changed an approval rule can be found. `674` stands: nothing in *Changes* that can't be passed on | Two places to look |
| B, in *Changes* | A row with who, when and the file before and after, with *Undo* for administrators | All that is done in Main is in one list | A change that is never passed to another site. Goes back on `674` |
| C, as today | Nothing is written | Nothing to build | Nobody can tell who changed who approves |

The address settings and the import of a schema gain a row in *Changes*, as `1206` has each act in Main be a change.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **The table as a test,** `tests/main-files-one-way.test.ts`: each writer against each step. That a second server sees it, that a failure puts it back, that something scheduled stops it, and that it is recorded with who. The gaps fail.
2. **`saveMainFile(what, change, by)`** in `packages/server/src/main-files-saved.ts`: `filesInTheWay`, then `savedWhole`, the version, the record and the instruction. It is built on `savedWhole`, not beside it. What to say in *Changes* comes from `what`, as a pure function with a table: *Changed the language French*, *Changed the address settings*.
3. **The writers move over,** a commit each, those with most gaps first: the address settings, workflows (designer, source, off and on), the import, the sweep, then the rest.
4. **Workflows write to the audit log** as they are saved and removed.
5. **A test over the source:** nothing else writes in `schema/` or `components/workflows/` of the site. Hostnames are in it, or are listed with why, as `domains.ts` writes its file and applies it whole at each start.

**What may break.** The sync reads the files to say whether it takes them, so for a workflow, the import and the sweep the files come first and the note says to take them back: the second shape in `docs/architecture.md`, "What the tables ask of a journal". One function has to take both. A lock held around the sync makes a second person wait where today they don't.

## Acceptance criteria

- [ ] Every writer of a file only Main keeps goes through one function, and a test fails where another writes there.
- [ ] For each, a test that a second server sees it, that a failure puts it back, that something scheduled is asked about, and that it says who. The gaps in the table failed first.
- [ ] *Changes* names the address settings and an imported schema by what was changed. A workflow saved is in the audit log.
- [ ] The random stops find no half-written file.
- [ ] The commands named above answer as before.
- [ ] What pins today passes unchanged: `definitions-*`, `workflow*`, `language*`, `schema-transfer`, `type-files`, `type-kind-change` and `types-from-two-servers`.
- [ ] The pairs and the kept sequences of `938` pass unchanged on SQLite and Postgres.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences. No migration.
- [ ] The list in `docs/architecture.md`, "Work that writes the database and files", has one row for them all.
- [ ] Release notes, with what people would notice.

**Design.** None: rows of lists that are there.

**Size:** M after `1097`, not L.
