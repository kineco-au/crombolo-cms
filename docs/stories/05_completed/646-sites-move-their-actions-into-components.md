# 646 — Sites move their actions into components

**Epic:** O — Building a site · **Priority:** should · **Size:** S · **Release:** 1.0
**Depends on:** 644

## Story

As a developer upgrading a site that uses server actions, I want the upgrade to move them for me, so
that the site keeps working without my rewriting its imports by hand.

## Context

From the proposal [`actions-in-components.md`](../../proposals/actions-in-components.md). Sites made
since story `219` keep actions in `actions/`, list them in `crombolo.config.ts` and import them as
`#actions/…` through a subpath import in `package.json`. Story `644` moves where they live; before 1.0
is the cheap time for every such site to move once.

## Decisions

Taken 2026-12-18.

1. **Refused from 1.0:** a site with an `actions` list in its config, an `actions/` folder or a
   `#actions/*` import does not boot, and says to run `crombolo upgrade check --fix`. 1.0 has one place
   for actions and no second loader to keep through 1.x. `upgrade check` reports it before the
   upgrade is installed.

Where the move would overwrite a module already in `components/actions/`, `--fix` moves nothing and
names the clash, for the developer to settle.

## Acceptance criteria

- [x] `crombolo upgrade check` names each module in `actions/` and each view importing it.
- [x] `crombolo upgrade check --fix` moves the modules into `components/`, rewrites the imports, drops
      `actions` from the config and `#actions/*` from `package.json`.
- [x] A site still using `actions/`, the config's `actions` or `#actions/*` is refused at boot, naming
      the fix; a clash with a module already in `components/actions/` moves nothing and is named.
- [x] Tests: the report, the move on a site with several actions and views, the boot's refusal, a clash, a site with no actions untouched.
- [x] `docs/packaging-and-upgrades.md` and the release notes' upgrade notes.

## Where it is

Built 2026-12-18.

- `actions-before.ts` in `@crombolo/server` finds the old place: the files in `actions/`, an
  `actions` key in the config as loaded, and a `#actions/…` key in `package.json`'s `imports`.
  `createServer` calls `refuseActionsBefore` first, before logging or the database, and throws
  `ActionsBeforeError`, naming what is left and `crombolo upgrade check --fix`;
  `describeBootFailure` gives `crombolo start`'s page its title, detail and remedy. A worker is not
  refused: it serves no actions.
- `upgrade-actions.ts` in the CLI plans the move (`planActionsMove`) and makes it
  (`applyActionsMove`), all or nothing. It walks the site's code (`.ts`, `.tsx`, `.js` and the like,
  outside `node_modules`, the components cache, media, logs, backups and public), rewrites each
  `#actions/…` import and each relative one into `actions/` to a relative import of the moved module,
  and a moved module's own relative imports to follow it. The config loses `actions: { … }`, a comment
  line above it that speaks of actions, and the imports nothing else in it uses; `package.json` loses
  `#actions/*`, and `imports` when it is left empty, keeping its indentation.
- What stops it, named, nothing written, exit 21 (`blocked`): a file already at the module's new
  path in `components/actions/` (a `.gitkeep` is not a clash), a moved module that would import from
  outside `components/`, and a config whose `actions` is not a plain property to take out.
- `upgrade check` prints the modules, the importers with the modules each reaches, the config and
  the `package.json` mapping, and returns them as `actions` (null when there is nothing); only a clash
  makes it blocking. `--fix` moves them after its backup and the database's fix, which carry
  `actions/`, the config and `package.json`.
- Tests: `tests/upgrade-actions.test.ts`, the report from `planActionsMove` and from `upgrade check`,
  `--fix` on a site with four modules (one in a subfolder, one shared), two views and a config, other
  subpath imports kept, a relative import from a view, a clash, an import outside `components/`, a
  site with no actions untouched, the start refused for each of the three, and the config edit.
- Docs: `docs/packaging-and-upgrades.md`, "Server actions in their old place"; the release notes'
  bullet and upgrade note.
