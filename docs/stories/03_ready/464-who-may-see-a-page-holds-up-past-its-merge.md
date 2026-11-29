# 464 — Who may see a page holds up past its merge

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 400, 403, 418, 460

## Story

As someone who limits a page to a member group in a workspace and moves it to another site, I
want the workspace's checks to see the page as its rule says, the host to hear when Shared's
rule comes into conflict with mine, and the sign-in page to look like itself on the site it
arrives on, so that a members-only page is right everywhere it is checked or served, not just
in Shared.

## Context

These three gaps were left by `460`, which made who may see a page one of its fields (`@access`).

- **A workspace's checks read Shared's rule.** `renderForCheck` (`server.ts`, story 418)
  renders a page that only members may see as a member of the groups the rule allows. It
  finds the rule with `PublicAccessRepository.entryFor(content.key)`, which reads Shared's
  rule only. The workspace's checks (`createWorkspaceChecks`'s `render`) render through the
  workspace's site, which serves the workspace's rule (`member-auth`'s `decide` passes
  `servingWorkspace()`), so the two disagree:
  - A page the workspace protected, and Shared hasn't, is rendered signed out. The visitor
    is sent to the sign-in page, and the check checks that page instead of the one asked for.
  - A page whose groups the workspace changed is rendered as a member of Shared's groups. The
    workspace's site then refuses that member.
- **Shared's rule changing, in conflict with a workspace's, isn't shown to raise
  `Crombolo.WorkspaceConflicted` (`400`).** It looks as though it should. A rule set in
  Shared raises `publicAccessChanged` with the page's key through the content event sink,
  which `createConflictWatch` wraps. A workspace that set a rule holds the page in
  `workspace_document`. And `previewWorkspaceMerge` reaches `#mergePage`, which compares
  `@access`. But no test covers it, and a page touched only by its rule has no workspace
  event of its own (`460`), which is the case most likely to slip through.
- **A page a change makes on another site keeps the source's template key.** A change
  bundle carries each page's template as `componentKey`, the template's key on the source
  site. A template's key is random on each site (`component-templates-api.ts` makes it with
  `randomUUID`). Only its alias is the same everywhere, which is how a site export carries
  templates (`content-transfer.md`, "A template | alias only"). Staging (`change-transfer.ts`,
  `here.create`) passes the source's key through, so on another site the page points at a
  template that isn't there. The content type is resolved by alias at the same point, but
  the template isn't.
  
  `460` brought this to light: a members-only page's sign-in page, carried by the change,
  arrives on the target with no template it can render. A visitor signed out is sent to it
  (which `460`'s test checks), and then shown a page with nothing on it. The same is true of
  any page a change makes on another site, and of a change that sets a page's template there.

## Decisions (2026-11-30)

- **One story for all three.** Each is `460`'s rule failing somewhere it should hold.
- **The template fix covers every page a change carries**, not only sign-in pages, because
  the cause is the same.
- **A change carries a page's template by alias, as the site export does.** It keeps the
  key beside it, so a site the change came from still matches it.
- **Staging resolves the template by alias.** An alias the target lacks leaves the page
  with no template, as a missing alias already does for a site export (`missing-template`,
  automatic). An old bundle, which has no alias, falls back to its key, as today.
- **The conflict event is tested first.** If it already holds, the story adds only the test;
  if it doesn't, the fix is part of this story.

## Acceptance criteria

- [ ] A workspace's check of a page the workspace limited to a group renders it as a member
      of that group, and checks that page, not its sign-in page.
- [ ] A workspace's check of a page whose groups the workspace changed renders it as a member
      of the workspace's groups; one whose rule the workspace removed renders it signed out.
      Shared's check still reads Shared's rule.
- [ ] Setting, changing or removing a page's rule in Shared, against an open workspace that
      set its own rule on that page, raises `Crombolo.WorkspaceConflicted` naming the page,
      once until it is answered, including where the workspace changed nothing else on the page.
- [ ] A change carries each page's template alias alongside its key; staged onto another site,
      a page it makes, or whose template it changes, takes that site's template of the same
      alias.
- [ ] An alias the target lacks leaves the page with no template, and the staged change's
      check says so. A bundle with no alias stages as it does today.
- [ ] A members-only page and its sign-in page, made in a workspace on one site and staged
      onto another, render there: a visitor signed out is shown the sign-in page's own
      template.
- [ ] Tests on both dialects; `changes.md` (the page's template in a change),
      `workspaces.md` (checks of a protected page), `webhooks.md` if the conflict event needed
      a fix, and the release notes.
