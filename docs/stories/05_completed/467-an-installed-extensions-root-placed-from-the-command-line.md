# 467 — An installed extension's root placed from the command line

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** 459

## Story

As a host that installs a site's extensions itself, with `installExtension` or a build of its
own rather than through Settings, I want a command that gives an installed extension its root
page, and one that checks it could, so that an extension with only code owns its part of the
site as it does when installed in the back office.

## Context

Since `459` an extension may own a root (`crombolo.root: {path, type}`), a page under the page
at its parent path. The CMS makes it in two places only: the content run of an extension that
carries content, and the back office's install of one that carries none (`placeRootAlone`,
through the Marketplace's `placeRoot`). A host that installs an extension some other way,
with `installExtension`, which places nothing, has no way to make the root of one with only
code: its routes answer (459 checks only that they sit under the root), but the page, the
protection that keeps it from being moved or deleted while installed, and the ownership the
back office shows are missing. A host also wants to know before it starts the extension
whether the root can be placed at all: a path taken, no parent, no type.

## Acceptance criteria

- [x] **`crombolo extension root <name>`** places an installed extension's root page where it
      carries no content, as the back office's install does, under the page at its parent
      path, recorded as the extension's own; run again, it keeps the page it made.
- [x] **`--check`** changes nothing and says why it could not be placed: its path answered by
      another page, a site route or another extension; no page at its parent path; no type of
      its root's alias. For an extension that carries content it only checks, since its content
      run makes the root.
- [x] **Refused, saying why,** with the same words as an install; one that owns no part of the
      site says so; one not installed is `not_found`.
- [x] **The bundle admin's `placeRoot`** does both, for any caller; audited as `Place root`.
- [x] **`--remove`** sends the root of an extension no longer installed, and what is under it,
      to the recycle bin, as removing it in Settings does, found by its bundle id in what the
      CMS recorded since its package is gone; refused while it is still installed; nothing to
      do, and success, when it owns no root there. The bundle admin's `removeRoot`, audited
      as `Remove root`.
- [x] **Tests** on both dialects: placed once under its parent, checked without placing, and
      refused with no parent or no type; the CLI reference and `docs/bundles.md`.

## Built

- **The bundle admin** (`bundle-admin.ts`). `placeRoot(actor, id, { check })` finds the
  installed extension by package name or bundle id (`not_found` when none), says when it
  owns no part of the site, and runs the install's own check, `extensionInstallProblem`, so
  a refusal has an install's words: a path another page, a site route or another extension
  has, or no page at its parent path. One that carries content stops there, since its
  content run makes the root; otherwise a missing type is refused, `check` stops, and
  `placeRootAlone` makes the page and records it as the extension's own, keeping one
  already made. Audited as `Place root`. `removeRoot(actor, id)` is refused while the
  extension is installed; otherwise `removeExtensionItems` finds what the CMS recorded for
  that bundle id and sends its root and what is under it to the recycle bin, or answers that
  it owns none. Audited as `Remove root`. Each outcome says whether a root was `placed` or
  `removed`.
- **The command**, `crombolo extension root <name> [--check | --remove]`
  (`packages/cli/src/commands/extension/root.ts`): admin only, on the local site, idempotent;
  a refusal is `refused`, a missing extension `not_found`; its output names whether it placed
  or removed anything. The CLI reference, the docs pages built from it, `docs/bundles.md` and
  the release notes describe it.
- **Tests** (`tests/extension-root.test.ts`), run on SQLite and Postgres: an extension
  installed with `installExtension` is checked with nothing placed, then placed once under
  the page at its parent, and kept on a second run; refused with no parent or no type of
  that name; one with no root, or none installed, says so; and, removed as a host removes it,
  its root goes to the recycle bin by its id once, refused while still installed.

The work was found staged in the main checkout, written outside this session, and finished
here: the outcome's `placed`/`removed` (the command had reported a placing for an only-checked
or rootless extension), `--remove` in `docs/bundles.md`, the regenerated docs pages and the
release notes.
