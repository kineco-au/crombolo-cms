# 460 — Who may see a page moves with its changes

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 375, 383, 388, 414, 423

## Story

As someone who limits a page to a member group, I want that rule to be part of the page's
changes, set in a workspace and moved to another site with the page, so that a site that
takes its content only by changes can have members-only pages at all.

## Context

Who may see a page (`PostDocumentByIdPublicAccess`, `Put…`, `Delete…`) is refused in a
workspace, "Who may see a page is the site's, and is set in Shared", so it is written to Shared
at once and recorded in no change. A change's bundle carries the page, not its rule: only a
whole site's export carries rules (`transfer`'s export). A site locked to changes (`388`)
refuses the write itself, as a page write. So a rule set on one site never reaches a site
that takes its content by changes, and that site can't set one either.

Rules name member groups by name, so a rule moved to another site means the groups of that
name there, which is how a site whose members are held by another (`444`) already reads them.

## Decisions (2026-11-29)

- **A rule is part of its page.** Setting, changing or removing who may see a page is a
  change to that page: in a workspace it lands in the workspace and merges with it; in Shared,
  where a site takes direct edits, it is recorded as a change as any page edit is.
- **A change carries the rule** of each page it carries, as the site export does: the groups
  by name, and its sign-in and error pages by key. Staging a change applies it; a page whose
  rule names a sign-in or error page neither the target, the workspace nor the change has is
  refused as a missing page already is (`403`).
- **Changed on both sides, as any field is (replanned 2026-11-29):** the rule is one of the
  page's own fields, `@access`, as `@name` and `@template` are. A rule the workspace set where
  Shared's changed since is a field conflict, settled *keep mine* or *keep Shared's* like any
  other (`439`), so it is locked in a staged workspace (`457`), sent back (`458`), excused by
  `includes` and held as a staged base with nothing of its own.
- **A group the target lacks** is no refusal: the rule names it, and nobody is in it there
  until someone is, which the merge view and the staged change's preview say.

## Acceptance criteria

- [x] Setting, changing and removing a page's rule in a workspace lands there, and merging
      it puts the rule in Shared; on a site taking direct edits, in Shared, it is recorded as
      a change to the page.
- [x] A change's bundle carries each page's rule; staging it on another site applies the rule,
      refusing a missing sign-in or error page by name.
- [x] A rule changed on both sides is a conflict on the page's `@access` field, settled either
      way; in a staged workspace it is locked, sent back and excused by `includes` as any field
      is.
- [x] A rule naming a group the target lacks is applied and said in the preview.
- [x] Tests on both dialects; `workspaces.md`, `content-transfer.md` and the release notes.

## Plan (replanned 2026-11-29)

The rule rides on the page, as its name and template do: a workspace's copy of a page holds
it, a change carries it in the page's state, and every merge, conflict, staging, send-back and
`includes` rule pages already have covers it. Shared keeps enforcing rules from
`public_access`, which a merge writes.

1. **A workspace's page holds a rule** (migration 112, `release: '0.86.0'`, in every ledger
   list; renumbered if 459 lands one first): the workspace's copy of a page gains the rule it
   set (its `BundleAccess` shape: sign-in and error pages by key, groups by name), with a
   marker for one it removed and none for one it never touched, so Shared's shows through.
2. **The writes are let into a workspace:** `setPublicAccess` and `removePublicAccess`
   (`content/src/operations.ts`) write the workspace's copy where one is named, in place of
   `'forbidden'`; the three operations come off the refusals in
   `api-management/src/document-writes.ts`; `GetDocumentByIdPublicAccess` answers the
   workspace's rule there. On a locked site (388) they stay refused.
3. **A workspace's address serves its rule:** `allRules` takes the request's workspace.
4. **The page's state carries it:** `access?: BundleAccess | null` on `ChangePageState`
   (`transfer/src/change-bundle.ts`): absent leaves the target's rule as it is, `null` removes
   it; old bundles carry none and change no rule. The page's fields for merging and diffing
   (`change-transfer.ts`, beside `@name`) gain `@access`, and a direct edit in Shared
   (`content-events.ts`, on `publicAccessChanged`) records the page's state before and after
   in the person's open change and closes it, as a publish does.
5. **The merge** (`workspace-merge-run.ts`, `documents.ts`'s rebase answers): `@access` is
   compared and answered as `@template` is; the merge writes the rule into `public_access`
   (or removes it), for a whole merge and a merge of the page alone.
6. **Staging** (`change-transfer.ts`): a page's `after.access` goes on its staged copy; a
   field the target changed since keeps its base (439); a sign-in or error page the target,
   the workspace and the change all lack is refused with 403's `lacking`; a group the target
   lacks is named in the staged change's preview and the merge view.
7. **Tests,** both dialects: in a workspace (set, change, remove, read back, served on its
   address); a conflict on `@access` settled each way; a direct edit in Shared recorded; a
   bundle out and staged into a locked site; a staged workspace's `@access` conflict locked,
   sent back and applied with nothing to settle (457, 458); a missing sign-in page refused; a
   group the target lacks named; an old bundle changing nothing. A browser journey: a
   members-only page set in a workspace, merged, staged onto a second site and refused there
   to a visitor signed out.
8. **Docs:** `workspaces.md` (what a workspace holds), `content-transfer.md` and `changes.md`
   (the page state's `access`), `members.md` (public access), the release notes.

## Implementation

- **Storage** (migration 112 `AddWorkspaceAccess`, `0.86.0`): `workspace_document.access` and
  `base_access`, JSON. `access` empty is a rule the workspace never touched, `null` one it
  removed, an object one it set (`PageAccess` in `public-access.ts`: `loginNode`, `errorNode`,
  `memberGroups`, `memberUserNames`, normalised by `pageAccess`). `base_access` is Shared's rule
  when the workspace first set one (`DocumentRepository.setWorkspaceAccess`).
- **The writes:** `setPublicAccess` and `removePublicAccess` (`content/src/operations.ts`) write
  the workspace's copy where one is named, and in Shared put the rule before and after on the
  `publicAccessChanged` event. The three writes and `GetDocumentByIdPublicAccess` are in
  `WORKSPACE_OPERATIONS` and off `WORKSPACE_REFUSALS`, so the header is honoured, a locked site
  refuses the writes as page writes, a staged workspace refuses them as it refuses any edit, and a
  site requiring workspaces refuses one naming none. The port's read takes the request's
  workspace (`currentWorkspace`), and a page made in the workspace counts as a document there.
- **Its address:** `PublicAccessRepository.entryFor`, `byNodeKey` and `allRules` take a
  workspace and lay its rules (set or removed) over Shared's; `member-auth`'s `decide`, site
  search and the Delivery API's protection pass `servingWorkspace()`.
- **The merge field:** `#mergePage` adds `@access` (base: `base_access`, or Shared's now where
  untouched; mine: the workspace's or Shared's shown through; theirs: Shared's now), so
  `threeWay`, `betweenThem`, staged bases (439) and the conflict answers cover it;
  `rebaseWorkspacePage` clears the workspace's rule on `theirs` and rebases it on Shared's
  otherwise. A page touched only by its rule has no workspace event: its name and template
  are read as begun. `fieldWords('@access')` is "who may see it".
- **The merge run** (`workspace-merge-run.ts`): a page whose plan takes only `@access` is not
  saved again; once every page of the plan is in, each rule taken is written to
  `public_access` (`PublicAccessRepository.put`), raising `publicAccessChanged`, the change
  holding `access/<key>` before and after, and one cache instruction moves every ETag. A rule
  naming a sign-in or error page neither Shared nor the merge's made pages hold is a blocker.
- **The change:** `ChangePageState.access?: BundleAccess | null`. `exportChange` reads the
  `access/` items (`ACCESS_PREFIX`), `exportWorkspace` the `@access` field where the workspace
  changed it. A direct edit in Shared (`content-events.ts`) records the item in the person's
  open change with the page (`ChangeRepository.accessOf`), the page's before event being its
  head, since no save went with it.
- **Staging** (`change-transfer.ts`): `@access` is one of the page's fields (`fieldsOf`) where
  the state carries it, compared with the workspace's or the target's rule now
  (`accessHere`); taken, it is set on the staged copy, never saving the page for it; a made page
  takes its rule after it is made. `lackingIn` refuses a rule whose sign-in or error page the
  target, the workspace and the changes staged all lack (403's refusal). `groupsLacking` names
  each group the target lacks in `StageOutcome.notes`, answered by `PUT changes?check=true` and
  `?stage=true`; the merge view answers the same in `notes` (`groupNotes` in `workspaces.ts`).
  Both read the site's groups, or the other site's where it holds the members (444), and say
  nothing when those can't be read. A send-back reads a change's `access/` item for what it
  found, and `combined` keeps the first rule found and the last left across its parts.
- **Tests,** both dialects: `tests/page-access-workspaces.test.ts` (set, changed and removed in
  a workspace and merged; served on its address; a conflict settled `mine` and `theirs`; a group
  the site lacks named in the merge view; a page made in a workspace; refused on a locked site);
  `tests/change-transfer.test.ts`, "who may see a page moves with its changes" (a direct edit
  recorded; a change carrying the rule and the pages it names staged onto a locked site, where a
  visitor signed out gets the sign-in page; a missing sign-in page refused by key; a group the
  target lacks staged and said in `check` and the merge view; a change not touching the rule
  leaving the target's; a rule changed on both sites locked in the staged workspace, sent back
  and applied with nothing to settle).
- **Docs:** [`workspaces.md`](../../workspaces.md) (what a workspace holds, how it is stored,
  merging, requiring a workspace), [`changes.md`](../../changes.md) (the page state's `access`,
  a locked site), [`content-transfer.md`](../../content-transfer.md) ("Pages' rules"),
  [`operations.md`](../../operations.md) ("Members and public access"), the release notes.

### Changed from the plan

- **No `members.md`:** there is none; members and public access are in `operations.md`, which
  says it there.
- **No browser journey.** The acceptance criteria ask for tests on both dialects; the journey's
  path (set in a workspace, merged, staged onto a second, locked site, a visitor signed out
  shown the sign-in page) is a server test on both dialects instead. A journey needs two sites
  running side by side in the browser suite, which it has no harness for yet.
- **A sign-in page missing is refused with 409**, as every refusal of 403's `lacking` is over
  the remote protocol, naming the page by its key: the change carries no name for a page it
  does not carry.
- **In a person's own workspace** (a site requiring workspaces), a rule waits for the page's
  next publish, which merges the page alone, rule included; it is not merged at once as a move
  is.
- **A direct edit of a rule in Shared is passed on as a publish is:** it is live once set, so
  it closes the person's open change and raises `Crombolo.ChangePublished` with `Kind: access`
  (the user's call, 2026-11-29), as story 411's unpublish and move do.
- **The rule carries usernames readable** in a change, as a change carries values; a site
  export seals them.

