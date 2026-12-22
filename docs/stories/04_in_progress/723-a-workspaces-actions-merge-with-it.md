# 723 — A workspace's actions merge with it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M
**Depends on:** 722 · **Ships with:** 722, 724, in one release

## Story

As an approver, I want a change to an action shown and merged with the template change it belongs
to, so that I review the form and what it posts to together.

## Context

Stage one of the proposal [`actions-in-workspaces.md`](../../proposals/actions-in-workspaces.md),
accepted 2026-12-22. Today an action a workspace holds is left out of its merge, its diff and the
change it is sent as, and the preview says "components/actions/<file> is not merged: actions are
changed in Main." Only a change staged from another site merges an action (story `645`).

## Decisions

Taken 2026-12-22:

1. **Who may merge** is the existing rule: a merge asks each file for what changing it directly
   asks (`docs/permissions.md`), and an action file is code. So merging one needs the Code
   permission, as a template's does.
2. **Approval: as a template.** An action change needs an approval only where a workflow covers
   *Types and code*. Otherwise it rides along with whatever the workspace holds, listed first in
   the merge's preview.
3. **Save without approval** (story `672`): an administrator's bypass with a reason carries an
   action change as it carries a template's.
4. **A merge that would leave Main's actions unable to load is refused,** naming the file: a
   module that does not compile, an export that is not a function, two modules on one id, or a
   template in Main importing an action the workspace removed.
5. **No new words and no new board:** the preview's group is story `645`'s approved "A change
   lists its actions first".

## Acceptance criteria

- [x] An action module merges by line, as every other component does, and a conflict is settled in
      the conflict view.
- [x] A merge leaves alone an action Main changed and the workspace did not, and a test holds it.
- [x] The merge's preview lists actions first, under Actions, "Anyone can send to these from the
      site.", each New, Changed or Removed: the group story `645` built.
- [x] The diff, the Inbox's comparison and a change exported from the workspace carry its actions,
      and the site that takes the change lists them the same way.
- [x] `actionsLeftOut` and its words are gone.
- [x] Merging one needs the Code permission, and a refusal names it.
- [x] A workflow covering *Types and code* stops a workspace holding only an action change and
      sends it for approval; one covering only pages lets it ride along; *Save without approval*
      carries it. A test holds each.
- [x] Per decision 4, a merge that would leave Main's actions unable to load is refused, each
      case named and tested, and nothing is written.
- [x] `crombolo workspace diff` and `merge`, and the change commands, show and carry a workspace's
      actions, and a test holds it.
- [ ] Tests on SQLite and Postgres.
- [x] `docs/workspaces.md`, `docs/changes.md`, `docs/workflows.md` and the release notes.

## Implementation

- **The merge.** `plan` in `packages/server/src/workspace-schema.ts` no longer sets aside the
  action modules a workspace changed itself: they merge by line as any component (`mergeOf`), a
  conflict among the plan's `conflicts`, settled with `POST …/files/resolve` from the conflict
  view. One Main changed that the workspace did not has followed Main (story 722), so it is no
  write. `actionsLeftOut`, its note in the merge preview (`workspaces.ts`) and
  `actionLeftOutSaid` (`action-modules.ts`) are gone.
- **Refused before anything is written.** The existing check (`componentProblems`, story 377)
  already lays the merge's components over Main's in a folder of its own and runs
  `checkComponents`, which loads the actions as a generation does (`loadActions`): a module that
  does not compile or will not load, an export that is not a function and two modules on one id
  each come back naming the file, and the merge is refused "A component would break: …" with
  nothing written. A component importing a module the merge removes failed there too, but in
  Bun's words with the temporary folder's path, so `removedActionsInUse` (`action-modules.ts`,
  reading `actionImports`) says it first, "components/content-types/contentPage.tsx: imports
  components/actions/cart.ts, which this merge removes.", in place of the import error for that file.
- **Preview, diff, Inbox.** The back office's merge view already drew story 645's Actions group
  from the diff's `actions`, before *What it changes*; with nothing left out, a workspace's own
  actions show there with no new words. The Inbox's comparison of an action is the file diff
  (`changes/diff?path=`) it already used for any *Types and code* file.
- **Exported and staged.** `exportWorkspace` (`change-transfer.ts`) no longer filters out action
  paths, so `GET …/workspaces/{key}/change`, `workspace push` and `workspace diff --against
  <env>` carry them. `PUT changes?stage=true` (`remote-changes.ts`) now answers `actions` as the
  check does. As for a template, staging one on another site needs *Install code on this site*.
- **Permissions and approval.** Nothing new: an action file is `code` (`areaOfFile`), so
  `fileRefusals` asks Code at the merge, refusing with the existing "You may not change the
  site’s templates, stylesheets or scripts."; coverage counts it as *Types and code* (722).
- **Command line.** `workspace merge` (and `--dry-run`, and `--without-approval`) reads the
  diff's `actions` first and prints each as an `action` line, answering `actions`;
  `workspace push` prints and answers the `actions` the other site's check or staging gives.
  `sayActions` and `ChangedActions` moved to `support/workspace-commands.ts`, shared with
  `workspace diff`. `docs/cli` regenerated.
- **Tests.** `tests/actions-backoffice.test.ts` ("a workspace’s actions merge with it (story
  723)"): merged by line, the diff, the export and the recorded change; a conflict settled;
  Main's change left alone; the four refusals with nothing written; Code.
  `tests/workflow-kinds.test.ts`: *Types and code* stops a workspace of actions, the Inbox lists
  and compares them, approval merges them; a pages-only workflow lets them ride along; merged
  without approval. `tests/workspace-actions-cli.test.ts`: diff, merge `--dry-run`, push to a
  second site and merge there. `tests/workspace-backoffice.test.ts`: a workspace of one action and
  no page enables Merge. `tests/browser/actions.browser.ts`: the workspace's page and the bar offer
  Merge, the merge view lists the changed action first under Actions with no empty heading and no
  page count, and merging writes it to Main.
- **A workspace of files alone.** *Merge into Main*, in the bar and on the Workspaces page, and
  the bar's count, now count a workspace's files with its pages (`heldCount`, `heldIn` in
  `workspace-client.js`), so a workspace holding only an action (or a template) may be merged.
  The files are read from `GET …/workspaces/{key}/files?listed=true` (`workspaces.ts`), their
  paths alone with no merge plan; `…/changes` answers as before. The merge view leaves out
  *What it changes* when the actions listed above are all it holds, and its page count pill when
  it holds no page.
