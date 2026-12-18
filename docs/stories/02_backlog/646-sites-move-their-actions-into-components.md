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

Open, to be asked before building (the proposal's open decision 3):

1. **Move window:** `actions/` refused from 1.0, or still read, with a warning, until 2.0?

## Acceptance criteria

- [ ] `crombolo upgrade check` names each module in `actions/` and each view importing it.
- [ ] `crombolo upgrade check --fix` moves the modules into `components/`, rewrites the imports, drops
      `actions` from the config and `#actions/*` from `package.json`.
- [ ] Per decision 1: a site still using `actions/` is refused at boot naming the fix, or warned at
      boot until 2.0.
- [ ] Tests: the report, the move on a site with several actions and views, the boot's refusal or
      warning, a site with no actions untouched.
- [ ] `docs/packaging-and-upgrades.md` and the release notes' upgrade notes.
