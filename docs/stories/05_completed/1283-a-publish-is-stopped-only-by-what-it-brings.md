# 1283 — A publish is stopped by what it breaks, not by a file that was broken before it

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1119

## Story

As someone who publishes a workspace, I want my publish to be refused only for a problem it brings or makes worse, so that a file somebody else left broken in Main doesn't stop my sound work.

## Context

Found on 2027-01-01 while converting 1119's tests. Older than 1119, but since 1119 a publish is the only way into Main, so it now stops everybody.

A save in Main went through as long as it added no new problem (`routes-backoffice.test.ts`, "a problem another file already has does not stop a sound save"). A publish checks the whole components folder as it would be and reports every problem in it (`componentProblems`, `workspace-schema.ts`); only one with no module loaded from it is left out.

**Seen on 1119's branch, SQLite:** Main has `components/routes/helpers.ts` holding `export const format = String`, put on disk, and the site goes on answering. A sound new route, `components/routes/b.ts`, is saved in a workspace and published. It is refused with 409, "It cannot be published as it is.", naming `helpers.ts`: "format" is not a route.

**By reading, to be shown by a test:** a publish that mends the broken file and nothing else gets through, so nobody is locked out.

## Plan

1. Where the check finds problems, Main's folder is checked as it is as well, and the publish is refused only for a problem that is new or is on a file this publish writes.
2. A problem that was there before is still said, as a warning beside the publish, naming the file, so it is not lost from sight.
3. Care for a file broken before whose words change because of the publish: it counts as there before where the file itself is unchanged.
4. The same rule for the other checks a publish makes of files it doesn't write, where there are any: the builder lists them.

5. **A publish is all or nothing** (the maintainer's rule, 2027-01-01). While an action, a route or middleware is broken, the live site takes none of its code anew. So a workspace that brings code is refused whole beside one, naming the broken file, its problem, and that it can be put right in the same workspace. One that brings none of it is published.
   *Not taken:* publishing it with a warning that its code waits, as first built. Its pages would be live at once, without the components they need, until somebody else mended their file.
   *Asked as well:* whether the live site could take the good files beside a broken route, which would end the refusal. By reading, not tried: the views are taken as one generation, and refused as one (`ViewSnapshots`, its `check` in `core.ts`). The generation would have to keep the broken module as the generation before had it, with what it imports, for routes, actions and middleware alike. A server that has just started has no generation before, and refuses to start on a broken route now, so what it then serves has to be decided. That is an M of its own, and is not built here.

## Acceptance criteria

- [x] With a route, action or middleware file already broken in Main, a workspace that brings no code is published, and the answer names the broken file as a warning.
- [x] With such a file broken, one that brings code is refused with nothing changed, naming the file, its problem and how to go on. Once the workspace mends that file, both are published.
- [x] With any other component broken, a workspace that brings code is published, and the answer names it.
- [x] A publish that breaks a file, or makes a broken one worse, is refused as now.
- [x] A publish that only mends the broken file is published.
- [x] `routes-backoffice.test.ts`' case says what a publish does beside a broken route.
- [x] A `crombolo` command: `crombolo workspace publish` shows the same, in its dry run too, with a test.
- [x] The pairs of `938`: a publish beside a broken file in Main, or the doc says why not.

**As first written,** the first criterion was "With a file already broken in Main, a workspace with a sound new route is published, and the answer names the broken file as a warning", and the fourth of the rest turned the test back to what it said of a save in Main. Both would have published half of a workspace (5 above).

## What the tests showed first

On `1119`'s code, SQLite: beside a route file broken in Main, a type and a sound route were both refused with "A component would break: components/routes/helpers.ts: "format" is not a route…". So was a route beside a broken `components/shared/box.tsx`. Nothing said that the file was broken before, or that it could be put right in the workspace. In the site's folder no `crombolo workspace` command ran at all: each stopped with "These views cannot serve", as a start does.

## What was built

`brokenBefore` (`packages/server/src/broken-before.ts`) decides which problems are the publish's own, and `componentProblems` (`workspace-schema.ts`) asks it. Main's components are checked a second time only where the merged ones have a problem. `docs/workspaces.md` says the rule in full.

- **Worse** means a problem more than the file had. One whose words alone changed counts as there before, as the plan has it.
- **What the broken file answered is not said to go.** The running site still answers a route whose file was broken on disk, and its files no longer hold it, so any publish would have asked to take the address away. Beside a broken file the comparison is with Main's files.
- **What is left of the old behaviour:** a site with a broken route, action or middleware file still can't publish code until that file is mended, in the same workspace or by itself. Everything else it can. `heldBackWords` decides it, and leaves out middleware where the site's config doesn't run it.
- **The command line** in the site's folder starts a server of its own, which refused broken actions, routes and middleware as the site's start does, so the workspace that mends such a file could not be published there. The commands of workspaces and changes now go on (`besideBroken`, `work-site.ts`; `showsNothing`, `core.ts`): `crombolo workspace` but for `render` and its comments, `workspaces`, `changes`, `release`, `revert`, `translation merge`, and `workflows on` and `off`. All others that open the site stop as before, since they may run its code: `start`, `components intercept`, `workspace render`, and `entries approve`, whose form may have an action of its own.
- **The paths in a problem** are the site's now, and no longer those of the folder the check copies it to.

**The other checks a publish makes of files it doesn't write:**

- Main's definitions, all taken in again with each publish of a type: `1285`, which has the same rule.
- A definitions file in a folder whose name can't be read stops a publish of types (story `1004`), so that it is never taken for deleted. That is by design and left.
- A component with a `?` in its path stops no publish but the one that writes it, and is not warned of (story `1166`). Left.

**The pairs of `938`:** none is added. They pair operations of the back office and the command line on a sound site, and a file broken on disk in Main is neither. The tests named here hold it.

**The words,** approved by the maintainer on 2027-01-01:

- *<file> was broken before this was published: <problem>*
- *<file> is broken, so no code can be published until it's fixed: <problem> Fix it in this workspace, then publish.* The last sentence is left out where the change has no workspace to work in, where the reader may not change the site's code, and where a publish goes live by itself.
