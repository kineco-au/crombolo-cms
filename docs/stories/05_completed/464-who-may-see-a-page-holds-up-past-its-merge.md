# 464 — Who may see a page holds up past its merge

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 400, 403, 418, 460, 465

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
- **Built on `465`:** a template's key is derived from its alias, the same on every site.
- **A page's template is one of its fields.** Each state a change carries (`before`,
  `after`) holds its template by alias, `template`, `null` for none. A bundle from before this
  holds none, and its template is left as it is today. Staging compares it three-way as
  `@template`, as the name and `@access` are. So a change that sets an existing page's
  template moves that too. Today staging keeps the target's template whatever the change
  did. A template changed on both sides is a field conflict, with a held base (`439`),
  locked (`457`), sent back (`458`) and excused by `includes`, as any field is.
- **A template the target lacks** (a page the change makes, or one whose template it sets):
  - **The change brings it,** or the staged workspace already holds it: staging makes
    Shared's template row for the alias at once, a row with no view, so the staged page
    points at its key. The view arrives with the merge. The row's key is the derived one
    the merge would have made, so a row left by a discarded staging is harmless.
  - **Otherwise, a page the change leaves unpublished** is staged with no template, and the
    stage and check answers note it.
  - **Otherwise, a page the change leaves published** refuses the whole change, naming the
    page and the template, as a missing content type does. No page goes live blank.
- **The conflict event is tested first.** If it already holds, the story adds only the test;
  if it doesn't, the fix is part of this story.

## Acceptance criteria

- [x] A workspace's check of a page the workspace limited to a group renders it as a member
      of that group, and checks that page, not its sign-in page.
- [x] A workspace's check of a page whose groups the workspace changed renders it as a member
      of the workspace's groups; one whose rule the workspace removed renders it signed out.
      Shared's check still reads Shared's rule.
- [x] Setting, changing or removing a page's rule in Shared, against an open workspace that
      set its own rule on that page, raises `Crombolo.WorkspaceConflicted` naming the page,
      once until it is answered, including where the workspace changed nothing else on the page.
- [x] A change carries each page's template by alias in its states; staged onto another
      site, a page it makes, or whose template it changes, takes that site's template of the
      same alias. A template changed on both sides is a conflict on `@template`, settled
      either way, and locked, sent back and excused as any field is.
- [x] A template the target lacks: made as a row at staging when the change or the workspace
      brings its view; otherwise none, noted, for a page left unpublished; otherwise the
      change refused, naming the page and the template. A bundle with no `template` stages as
      it does today.
- [x] A members-only page and its sign-in page, made in a workspace on one site and staged
      onto another, render there: a visitor signed out is shown the sign-in page's own
      template.
- [x] Tests on both dialects; `changes.md` (the page's template in a change),
      `workspaces.md` (checks of a protected page), `webhooks.md` if the conflict event needed
      a fix, and the release notes.

## Plan (2026-11-30)

No migration. `465` lands first; `templateKeyFor(alias)` below is its derived key.

1. **Checks read the workspace's rule** (`server.ts`): `renderForCheck(renderer, path,
   workspace?)` passes `workspace?.id` to `PublicAccessRepository.entryFor`, which already
   lays a workspace's set or removed rule over Shared's (`460`). `createWorkspaceChecks`'s
   `render` passes its workspace; Shared's check and `sharedRoutes.render` pass none.
2. **The conflict event, tested** (`tests/workspace-events.test.ts`, story 400's file): a
   workspace sets only a page's rule; Shared then sets, changes and removes its own. Each
   raises `WorkspaceConflicted` naming the page once, and answering the conflict settles it.
   If it doesn't, the fix is in `createConflictWatch` (`holding` and the preview's conflicts
   for a page with only `access` on its `workspace_document`).
3. **A page's state carries its template** (`transfer/src/change-bundle.ts`):
   `ChangePageState.template?: string | null`, an alias. `change-transfer.ts`'s `stateOf`
   takes the site's template aliases by key (read once per export, stage or send-back from
   `ComponentRepository.all()`). It sets `template` on documents and blueprints, never on
   media or Library items. `componentKey` stays on the page for sites before this.
4. **A field like the others:** `fieldsOf` adds `@template` where `state.template !==
   undefined`, and `fieldSaid` says "its template". The staged base handed to `held`
   (`439`) is `templateKeyFor(b)`, since the merge's `@template` (`#mergePage`) compares
   keys. The send-back (`458`) compares states read through the same `stateOf`, so both
   sides are aliases.
5. **Staging resolves it** (`stagePage`): the target's `@template` now is the alias of
   `now.componentKey`. A template taken, or a made page's `after.template`, becomes the
   target's key, by alias. `here.create` uses that key, falling back to `page.componentKey`
   only where the state carries no `template`. `here.update` uses it where `@template` was
   taken, `now.componentKey` otherwise.
6. **A template the target lacks** is settled before anything is staged, beside
   `lackingIn`:
   - **Brought:** the change's files, or the staged workspace's, hold
     `components/<alias>.tsx`. Staging saves Shared's row with `templateKeyFor(alias)` and no
     view (`ComponentRepository.save` with `content: null`), so the files go untouched.
   - **Not brought, page left published:** a refusal in the 403 `lacking` shape,
     `"<page>" needs the template "<alias>", which this site does not have: stage the
     change that brings it first.`
   - **Not brought, page left unpublished:** a note in `StageOutcome.notes`, answered by
     `?check` and `?stage` as `460`'s groups are, and the page staged with none.
   
   "Left published" means the change's `after.published`, or the target's state where the
   change doesn't set it.
7. **Tests,** both dialects:
   - **Checks:** a workspace's check of a page it protected, of one whose groups it changed,
     and of one whose rule it removed, beside Shared's check (`tests/shared-check.test.ts`).
   - **The conflict event:** step 2.
   - **Templates** (`tests/change-transfer.test.ts`):
     - a made page takes the target's template by alias;
     - an existing page's template set by a change is staged;
     - `@template` changed on both sides is a conflict, settled `mine` and `theirs`;
     - a change bringing its view makes the row at staging, and the merge renders the page
       with it;
     - a missing template on an unpublished page is noted, and the page staged with none;
     - on a published page it refuses the change;
     - an old bundle with no `template` is staged as before.
   - **`460`'s journey:** the test that stages the members-only page onto a locked site now
     expects the sign-in page's own template (its comment on the source's key goes).
8. **Docs:**
   - `changes.md`: the page state's `template`, and a missing template's three outcomes;
   - `workspaces.md`: checks of a protected page read the workspace's rule;
   - `content-transfer.md`: a change carries a template by alias, as an export does;
   - `webhooks.md`, if step 2 needed a fix;
   - the release notes.

## Implementation

- **Checks** (`server.ts`): `renderForCheck(renderer, path, workspace?)` reads the rule with
  `PublicAccessRepository.entryFor(key, workspace.id)`. The workspace's checks pass their
  workspace; Shared's check passes none.
- **The conflict event already held.** A rule written in Shared goes through the watched
  content event sink, and the merge preview compares `@access`, so only the test was added.
- **The state** (`ChangePageState.template?: string | null`, `transfer/src/change-bundle.ts`):
  - `pageOf` (`change-transfer.ts`) sets it on a document's or blueprint's states from the
    site's template aliases, read once per export (`templateAliases`). That covers a
    change, a workspace and edits since a point.
  - `stateOf` is untouched, so a site snapshot's pages compare as before.
  - `fieldsOf` adds `@template` where a state carries it; `fieldSaid` says "its template".
- **Staging** (`stagePage`):
  - The target's `@template` now is the alias of its template, beside `@access`.
  - A made page takes `template(after.template)`, or the bundle's `componentKey` where
    the state carries none.
  - An existing page whose `@template` is taken is updated with the target's key for the
    alias.
  - A held base is `templateKeyFor(alias)`, since the merge compares keys.
- **A template the target lacks** (`templatesLacking`, before anything is staged):
  - It looks at each page the changes make, or whose template they change, with a
    template this site has no row for.
  - The changes' files, or the workspace's, holding `components/<alias>.tsx` (or `.ts`)
    bring it. `templateHere` then makes the row at staging (`ComponentRepository.save`, no
    view), except while only checking.
  - Otherwise, a page left published is refused with the other `lacking` refusals, and
    one left unpublished is noted in `notes` with the groups 460 names.
- **The send-back** (458) compares a found `@template` with the change's own version by key.
- **Tests,** both dialects:
  - `tests/shared-check.test.ts`: a workspace's check renders a page for the workspace's
    rule, set, regrouped and removed. Its view fails naming who it was rendered for.
  - `tests/workspace-events.test.ts`: Shared's rule against a workspace's raises
    `WorkspaceConflicted` once until answered, where the workspace set only the rule.
  - `tests/change-transfer.test.ts`, "a page's template moves with its changes": five
    tests, listed in the plan's step 7. 460's journey now expects the sign-in page's own
    template.
- **Docs:** `changes.md`, `content-transfer.md`, the release notes.

### Changed from the plan

- **A version's template:** `stateAt` reads the template a page had at that version.
  `DocumentRepository.atVersion` answers the page's current template for every version,
  so a change's `before` named the template the change had set, and no template change
  ever showed. `atVersion` itself is left as it is: version history, rollback, undo and
  notifications read it too, and changing them is its own story.
- **No test of a bundle from before this.** A bundle with no `template` takes the path a
  site bundle does, which the site-bundle tests stage.
- **`webhooks.md` and `workspaces.md` are unchanged.** The conflict event needed no fix,
  and checks are described in `changes.md`, which `workspaces.md` points to.
