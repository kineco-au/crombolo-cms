# 871 — An extension is installed at a version this site can run

**Epic:** G — Trusting and extending bundles · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** —

## Story

As someone who looks after a site, I want an extension installed at the newest version my site can run, so that being a release behind
doesn't stop me installing it.

## Context

Asked for by people who host Crombolo, 2026-12-26, who found it on 0.113.0 by reading the code and the registry. Confirmed here by
reading the code; not reproduced in a back office.

Each release of our own extensions says it needs the `@crombolo/crombolo` it was released with, or later. `declaresAt`
(`packages/server/src/extension-install.ts`) takes the registry's `latest` where no version is asked for, and the highest a range
admits where one is, and looks at no version's `peerDependencies`. `peerRangeProblem` refuses it only later. So a site on 0.113.1 that
installs `@crombolo/simple-redirects` is given 0.114.0 and refused, though 0.113.1 is there and fits.

`declares` in `packages/server/src/marketplace.ts` asks the same function what the Marketplace shows, so it describes that version too.

## Acceptance criteria

- [ ] With no version asked for, or a range, the newest stable version whose `@crombolo/crombolo` range admits the running CMS is
      installed. The same holds for an update, from the back office and the command line, and where the site's host installs it.
- [ ] The version, permissions and contents shown before agreeing are that version's.
- [ ] A newer version that needs a later CMS is mentioned as such, and not offered as an update.
- [ ] Where none fits, it is refused before anything is downloaded, naming the CMS release the newest one needs.
- [ ] An exact version asked for is taken as it is, and refused if it doesn't fit.
- [ ] A version that names no CMS range is treated as now.
- [ ] No new command: `crombolo extension install` and `upgrade` do this.
- [ ] Covering tests, and release notes.
