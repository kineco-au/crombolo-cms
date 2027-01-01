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

## Acceptance criteria

- [ ] With a file already broken in Main, a workspace with a sound new route is published, and the answer names the broken file as a warning.
- [ ] A publish that breaks a file, or makes a broken one worse, is refused as now.
- [ ] A publish that only mends the broken file is published.
- [ ] `routes-backoffice.test.ts`' case is turned back to what it said of a save in Main, for a publish.
- [ ] A `crombolo` command: `crombolo workspace publish` shows the same, with a test.
- [ ] The pairs of `938`: a publish beside a broken file in Main, or the doc says why not.

## What was built

`brokenBefore` (`packages/server/src/broken-before.ts`) decides which problems are the publish's own, and `componentProblems` (`workspace-schema.ts`) asks it. Main's components are checked a second time only where the merged ones have a problem. `docs/workspaces.md` says the rule in full.

- **Worse** means a problem more than the file had. One whose words alone changed counts as there before, as the plan has it.
- **What the broken file answered is not said to go.** The running site still answers a route whose file was broken on disk, and its files no longer hold it, so any publish would have asked to take the address away. Beside a broken file the comparison is with Main's files.
- **The live site waits.** It takes no components anew while an action, a route or a middleware file is broken. So the publish is kept, and its components show once that file is put right. The warning says so.
- **The paths in a problem** are the site's now, and no longer those of the folder the check copies it to.

**The other checks a publish makes of files it doesn't write:**

- Main's definitions, all taken in again with each publish of a type: `1285`, which has the same rule.
- A definitions file in a folder whose name can't be read stops a publish of types (story `1004`), so that it is never taken for deleted. That is by design and left.
- A component with a `?` in its path stops no publish but the one that writes it, and is not warned of (story `1166`). Left.

**The pairs of `938`:** none is added. They pair operations of the back office and the command line on a sound site, and a file broken on disk in Main is neither. The tests named here hold it.
