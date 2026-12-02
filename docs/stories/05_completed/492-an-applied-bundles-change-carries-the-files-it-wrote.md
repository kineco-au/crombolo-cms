# 492 — An applied bundle's change carries the files it wrote

**Epic:** K — Moving content · **Priority:** should · **Size:** M
**Depends on:** 381, 383, 399, 493

## Story

As someone who has applied a bundle to one site, I want to move that change on to another
site as I would any other change, so that a site brought in on a staging site reaches the
live one looked at and merged, with everything it needs.

## Context

Every change to a site is recorded, an applied bundle among them (story 381), and a change
moves from one site to another (story 383). The two do not meet for a bundle.

Tried on 0.91.0 between two sites, a whole site of 181 published pages applied to the
first with `content import`:

- **The change is listed** as `bundle`, holding 436 pages and **no files**. A bundle writes
  its content types, data types, components, stylesheets, scripts and dictionary straight
  to the site, and records none of them against its change. A merge and a direct edit
  record each file with its text before and after.
- **It exports.** `GET changes/{id}/bundle` answers 200 for it: the route asks nothing of
  a change's kind.
- **Nothing can take what is exported.** Staged on a site without those types, every page
  is refused: `"Home" needs the document type "homePage", which this site does not have.`
- **With the types put there by hand, it stages cleanly and its merge is refused:**
  `"Search": "Search Page" isn't allowed under "Home".` An import places a page where the
  bundle says; a merge holds it to the type's allowed children.

So an applied bundle is a change in name, and the one kind that cannot move. `docs/changes.md`
says a change holds "each file it touched, a type's or data type's file included", which
is not true of this one. The only way to carry such a site further is its site file again,
which replaces rather than merges and is looked at by nobody on the way.

`changes/from-site` (story 399) stages a site file as a change on a target, measured from a
base. It is the nearest thing, and what this story should reuse: it already works out what
a whole site means as a change, files and pages together.

## What was found when it was planned (2026-12-02)

- **The refusal is the rule.** Every merge checks each page it makes or moves against
  its parent type's allowed children and refuses the merge (`misplaced`,
  `workspace-merge-run.ts`). A bundle import checks a move and not a new page. So a site
  can hold pages its own merge would refuse elsewhere, and `changes stage` from the site
  file (story 399) meets the same refusal.
- **Measured on the site this was tried with:** 4 of 181 pages (Cart, Categories,
  Checkout, Search, each under Home), misplaced in the source system itself. The merge
  lists every refusal; only the first was read.
- **A revert already puts a bundle's files back** (`revertSections`, from the run's
  kept folders), so that needs nothing.
- **A replace already records the pages it removed** (`recycle` rows, exported as
  deletes). It records no removed files.
- **Not checked:** whether media and the dictionary come through in the export.

## The design

Two things, of which the first does not wait for story 493.

### A page where its type is not allowed is listed, not refused

- **At a merge.** A workspace that holds a staged change is locked (story 457), so every
  page in it was placed by the change. In its merge, the pages it makes or moves to a
  parent whose type does not allow them are one finding, naming each page and its
  parent, accepted once for all of them (`?accept=`, and the accept step in the back
  office). The check on staging shows it. Any other workspace's merge refuses as now.
- **At the import.** `content import` and `site apply` list each such page as a finding
  that stops nothing, so it is seen on the first site and the types can be put right
  there.
- A page a person creates or moves is checked as now, in a workspace and at its merge.

### A bundle's change carries its files

- **A bundle import writes its files through the path story 493 gives every writer,** so
  each content type, data type, component, stylesheet, script and the dictionary is an
  item of its change with its text before and after. A file the bundle carried that was
  already identical is not an item. A whole site applied (`bundle` into an empty site,
  `replace` over one holding pages) records them the same way, a `replace` with the
  files it removed.
- **Its change exports whole.** `GET changes/{id}/bundle` for a `bundle` or `replace`
  change carries its files with its pages and the media its pages use, as any change's
  bundle does, so a site with none of its types can stage it. A `replace` exports as a
  `bundle` does: what it removed is deleted in the change, each counted against the
  target and accepted there, as story 383 has it.
- **Staged and merged like any other.** A field the target changed since is a conflict.
  Its key is kept, so it is applied once.
- **What a change never carries is listed:** the site's own code, `public/` and Library
  folders, as `changes/from-site` lists them (`leftOut`).
- **A bundle applied before this story holds no files, and a bundle of content only
  rightly holds none.** They are told apart by story 493's tree: a run that names no
  tree was applied before the site kept one, and is refused at export, saying it was applied before
  changes recorded a bundle's files, and to move the site file or stage it with
  `changes stage`. Nothing is back-filled.

## Decided when planned (2026-12-02)

- **One story** (asked): the misplaced-pages rule stays here and waits for story 493
  with the rest.
- **The rule covers any workspace holding a staged change, and the import says so too**
  (asked). A page fine at the source whose type the target has since narrowed is the
  same case seen from the target, and is listed the same way.
- **One finding for all the pages,** with one id (`misplaced-pages`): a merge's findings
  are accepted by id, and a converted site may hold many.
- **A `replace` exports as a `bundle` does.**
- **Size:** the export is held to the site's upload limit (`maxUploadBytes`), and says
  that limit was met.

## Plan

1. **The merge's plan** (`packages/content/src/workspace-merge.ts`, where a plan's
   findings are made): for a workspace holding staged changes, each page the plan makes
   or moves is asked of `placementRefusal` against the types as the merge will leave
   them; those refused become the one finding `misplaced-pages`, its text naming each
   page and parent. The check on staging returns a plan's findings already.
2. **The merge** (`workspace-merge-run.ts`, `misplaced`): for such a workspace, a
   misplaced page refuses only when `misplaced-pages` is not among the accepted. Any
   other workspace as now.
3. **The back office's accept step** shows the finding as it shows any other; check its
   text reads well with many pages (the first few named, and how many more).
4. **The import's check** (`packages/transfer/src/check.ts`): a new node, or one whose
   parent the bundle changes, is asked of `placementRefusal` once the bundle's types are
   counted; a refusal is an `auto` finding, `misplaced`, which stops nothing. The move
   refusal there (`move-refused`) is unchanged.
5. **A bundle's files:** `installBundleContentAs` and `revertSections` call story 493's
   reconcile with their run after the swap. Nothing else records them.
6. **Export** (`exportChange`, `change-transfer.ts`): a `bundle` or `replace` run that
   names no tree is refused (409, `bundle-before-files`), saying why and to use the site
   file or `changes stage`. One that does exports its items as any change's. What was
   left out is listed (`leftOut`), which needs a field in the change's bundle; add it as
   optional, with no format bump, if a reader that ignores it loses nothing.
7. **The size limit** on the export, with its own refusal.
8. **Tests:** a bundle applied to one site, its change exported and staged on a site
   with none of its types, merged, and the pages served with their templates; a whole
   site applied over pages exporting its deletions; four pages misplaced, one finding,
   refused until accepted and merged once it is; a person's own workspace still refused;
   the import listing them; a second apply skipped; a bundle from before refused at
   export; media and the dictionary arriving. The conformance suite exports a bundle's
   change.
9. **Docs:** `docs/changes.md` (what a bundle's change holds, the finding),
   `docs/content-transfer.md` (the import's finding), `docs/remote-protocol.md` (the two
   refusals), release notes.

## To confirm when built

- **Media and the dictionary in the export:** neither was checked when this was found.
- **`leftOut` in the change's bundle:** whether an optional field is enough, or the
  format moves.

## Acceptance criteria

- [x] A bundle applied to a site lists its change with the files it wrote, each with its
      text before and after, and `changes <id>` counts them.
- [x] That change, exported and staged on a site with none of its types, stages with no
      conflict, and merged there the site serves its pages with their templates.
- [x] A whole site applied over a site holding pages exports as a change that deletes what
      it replaced, each deletion accepted at the merge.
- [x] Pages a staged change places where their type is not allowed arrive where they
      were: the check and the merge list every one, and one acceptance covers them all.
- [x] A bundle import lists each page it places where its type is not allowed, and
      still applies.
- [x] A page a person creates or moves where its type is not allowed is refused as now.
- [x] The same change applied twice is skipped the second time.
- [x] A change of a bundle applied before this story is refused at export, saying why and
      what to use instead.
- [x] `docs/changes.md` says what a bundle's change holds, and the conformance suite
      covers exporting one.

## What was built (2026-12-02)

- **The finding** (`misplacedIn`, `packages/server/src/node-operations.ts`): for a
  workspace holding a staged change, each page its plan makes or moves is asked of
  `placementRefusal` in the workspace's own view; those refused are one finding,
  `misplaced-pages` (`MISPLACED_PAGES`), naming the first five and how many more.
- **The merge** (`workspace-merge-run.ts`, `misplaced`): such a workspace's misplaced page
  refuses only while `misplaced-pages` is not accepted. Any other workspace as before.
- **The import** (`packages/transfer/src/check.ts`, `misplacedUnder`): a new page whose
  type the site does not allow where it lands is an `auto` finding, `misplaced`; a parent
  the bundle itself brings is read from the bundle.
- **A bundle's files** are recorded by story 493's reconcile; nothing was added here.
- **Export** (`exportChange`): a `bundle` or `replace` run naming no tree throws
  `ChangeExportRefused`, answered 409 `bundle-before-files`; a packed change over
  `remote.maxUploadBytes` is answered 413 `change-too-large`.
- **Tests** (`tests/change-transfer.test.ts`, "story 492"): a site file applied to a
  site, its change listing the stylesheet it wrote, exported, staged on a third site,
  refused at the merge until `misplaced-pages` is accepted, then merged with the page
  under its parent and the stylesheet written, held, and skipped when sent again; the
  import's finding; a run with no tree refused at export.
- **Docs:** `docs/changes.md`, `docs/content-transfer.md`, `docs/remote-protocol.md`,
  release notes.

## Added after the first push (2026-12-02)

- **The import asks the types the bundle brings** (`typesAfter`, `bundle-sections.ts`):
  the site's definitions with the bundle's over them, or the bundle's alone for a
  replace, read as a schema and given to the check by alias.
- **Tests for what had none:** a site with none of the change's types serving its page
  with its template, its media and dictionary arriving; a replace's change exporting its
  deletion and the files it wrote and removed (`tests/site-replace.test.ts`); the size
  refusal; the import asking the bundle's types both ways.
- **Two faults those tests found, fixed:** a workspace's definitions were checked against
  the templates on disk, so a type arriving with its template was refused
  (`aliasesWith`, `workspace-schema.ts`); a staged dictionary was compared with a copy
  the workspace does not hold until it changes it (`stageSite`, `change-transfer.ts`).
- **`leftOut`** (`leftOutOfChange`, `bundle-sections.ts`; `LEFT_OUT_PREFIX`): the import
  records each file it changed that the site's list does not hold, and the code it
  installed, as `left-out/<path>` items on its run. The change's detail lists them, the
  exported change carries them as an optional `leftOut` (no format change: a reader
  that ignores it loses nothing), and staging returns each as a note. Tested with a
  stylesheet over the list's size limit.
- **The conformance suite** accepts the two refusals for a change a remote cannot give.

## Not as planned

- **A person's own workspace** is covered by the tests that were there; none was added.
- **A replace's deletions accepted at a merge** rest on story 382's tests; the new test
  stops at the exported change.
