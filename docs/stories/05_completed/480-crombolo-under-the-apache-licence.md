# 480 — Crombolo under the Apache licence

**Epic:** B — Packaging and upgrades · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As whoever builds on or redistributes Crombolo, I want it under the Apache License 2.0, so
that the code comes with an express patent grant and a NOTICE that travels with it.

## Context

Asked for on 2026-12-02. Crombolo has been MIT since it began, `Copyright (c) 2026 Kineco`,
with a NOTICE for what it redistributes. Every commit is the copyright holder's, so it can
be relicensed; the versions already on npm stay MIT, as they were published.

## The design

- **The licence:** `LICENSE` is the Apache License 2.0, verbatim; `NOTICE` keeps the
  copyright line and the third-party notices, and says the project is under Apache 2.0.
- **Every package** declares `Apache-2.0`, except **`@crombolo/backoffice-dist`**, which
  stays MIT: it is overwhelmingly Umbraco's MIT code, and the fork's changes live in
  Umbraco's MIT repository. It ships its own MIT `LICENSE`
  (`packages/backoffice-dist/licenses/LICENSE-MIT`), which `publish-packages.ts` places in
  it instead of the root one.
- **No per-file headers:** `LICENSE`, `NOTICE` and each `license` field say it.
- **Where the licence is named:** the container image's label, the README, the demo site's
  `CREDITS.md`, and the demo home page's eyebrow, "Open source under Apache 2.0" (and the
  design canvas's Home).
- What is said of *Umbraco's* MIT licence, in NOTICE, the README and the code, is
  unchanged.

## Decided

- `@crombolo/backoffice-dist` stays MIT; everything else is Apache 2.0.
- No per-file licence headers.
- The eyebrow reads "Open source under Apache 2.0".

## Acceptance criteria

- [x] `LICENSE` is the Apache License 2.0, verbatim.
- [x] Every published package declares `Apache-2.0` but `@crombolo/backoffice-dist`, which
      declares `MIT` and ships an MIT `LICENSE`; `tests/packaging.test.ts` holds both.
- [x] NOTICE, the README, the image label, the demo site's credits and its home page say
      Apache 2.0.
- [x] The release notes say so, and that published versions stay MIT.

## Built

- `LICENSE`: the Apache License 2.0 as apache.org serves it (SHA-256 `cfc7749b…3d30`).
- `NOTICE`: the copyright line, then the Apache notice, the backoffice package's exception
  and that earlier published versions stay MIT; the third-party notices as they were.
- `packages/backoffice-dist/licenses/LICENSE-MIT`: the MIT licence the project had, which
  `scripts/publish-packages.ts` (`MIT_PACKAGES`, `licenceSource`) places as that package's
  `LICENSE`; every other package gets the root one, as before.
- Each `package.json` declares `Apache-2.0` but `@crombolo/backoffice-dist`'s, `MIT`;
  `tests/packaging.test.ts` holds both, and that LICENSE, NOTICE and the MIT file say so.
- The image label (`docker/image/Dockerfile`), the README's tree and Licence section, the demo
  site's `CREDITS.md`, and its home page's eyebrow, "Open source under Apache 2.0", with the
  design canvas's Home to match.
- The release notes, under Unreleased, "Licence".
- No per-file headers.
