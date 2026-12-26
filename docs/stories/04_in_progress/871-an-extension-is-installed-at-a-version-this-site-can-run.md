# 871 — An extension is installed at a version this site can run

**Epic:** G — Trusting and extending bundles · **Priority:** should · **Size:** M · **Release:** 0.116.0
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

- [x] With no version asked for, or a range, the newest stable version whose `@crombolo/crombolo` range admits the running CMS is
      installed. The same holds for an update, from the back office and the command line, and where the site's host installs it.
- [x] The version, permissions and contents shown before agreeing are that version's.
- [x] A newer version that needs a later CMS is mentioned as such, and not offered as an update.
- [x] Where none fits, it is refused before anything is downloaded, naming the CMS release the newest one needs.
- [x] An exact version asked for is taken as it is, and refused if it doesn't fit.
- [x] A version that names no CMS range is treated as now.
- [x] No new command: `crombolo extension install` and `upgrade` do this.
- [x] Covering tests, and release notes.

## Implementation

- **The fault, seen with the tests' registry:** a version for a later Crombolo was not only chosen but installed and granted, and then
  not started. `bun add` was given the bare name or the range, so it could also take another version than the one read.
- **One choice for every way in:** `chooseVersion` in `packages/server/src/extension-install.ts`, used by the Marketplace's list, check
  and install, the command line, the remote protocol, a site's host and `installExtension`. `docs/bundles.md`, "Which version".
- **With no version asked for, nothing after the publisher's `latest`** is taken, so a version held back stays so. A trial version is
  taken only where no stable one will do.
- **The version read is the version installed:** it is named exactly to `bun add` and to the host. The command line sends the version
  it read; the back office sends the one on the card; `needsGrant` carries it.
- **A hosted site chooses for itself** through `extension-offer` in the remote protocol, as this machine knows neither its Crombolo nor
  its registry. An older site is asked as before, and still takes the latest.
- **A locked site** reads the version its content site has, so what the command line shows there is what is installed.
- **`extension upgrade` never goes back,** and with nothing newer changes nothing.
- **`installExtension`** goes by the site's own copy of Crombolo where the site's folder resolves one, else by its own.
- **Gaps:** a packed file is installed whatever Crombolo it names, as before. An older hosted site has no such check. No browser test
  was added; the Marketplace was looked at in a throwaway site.
