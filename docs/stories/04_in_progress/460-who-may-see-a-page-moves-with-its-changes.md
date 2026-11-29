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

- [ ] Setting, changing and removing a page's rule in a workspace lands there, and merging
      it puts the rule in Shared; on a site taking direct edits, in Shared, it is recorded as
      a change to the page.
- [ ] A change's bundle carries each page's rule; staging it on another site applies the rule,
      refusing a missing sign-in or error page by name.
- [ ] A rule changed on both sides is a conflict on the page's `@access` field, settled either
      way; in a staged workspace it is locked, sent back and excused by `includes` as any field
      is.
- [ ] A rule naming a group the target lacks is applied and said in the preview.
- [ ] Tests on both dialects; `workspaces.md`, `content-transfer.md` and the release notes.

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
   in the person's open change, as a page edit does.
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
