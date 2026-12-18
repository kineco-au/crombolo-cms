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

- [ ] `crombolo upgrade check` names each module in `actions/` and each view importing it.
- [ ] `crombolo upgrade check --fix` moves the modules into `components/`, rewrites the imports, drops
      `actions` from the config and `#actions/*` from `package.json`.
- [ ] A site still using `actions/`, the config's `actions` or `#actions/*` is refused at boot, naming
      the fix; a clash with a module already in `components/actions/` moves nothing and is named.
- [ ] Tests: the report, the move on a site with several actions and views, the boot's refusal, a clash, a site with no actions untouched.
- [ ] `docs/packaging-and-upgrades.md` and the release notes' upgrade notes.
