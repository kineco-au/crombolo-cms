# 531 — The 0.94 notes say exactly which bundles and extensions are refused

**Epic:** U — The Components tab · **Priority:** could · **Size:** S
**Depends on:** 521

## Story

As someone deciding whether my extensions and pipelines need rebuilding for 0.94, I want the
release notes to say which bundles and extensions 0.94 refuses, so that I rebuild only what
I have to and know in advance what will stop.

## Context

The 0.94.0 notes say: "Extensions and bundles made before this release are refused (521),
naming the old paths. An extension needs a version made with this release."

The code refuses by path, not by version. `oldLayoutProblems`
(`packages/server/src/extension-shape.ts`) and the bundle loader
(`packages/transfer/src/load.ts`) refuse only a bundle or extension that carries a path in
`OLD_LAYOUT_FOLDERS`: `components/pages|blocks|compositions/`, or `schema/data-types`,
`media-types`, `member-types`, `forms` or `workflows`. An extension of server code only, or
a content-only bundle, made before 0.94 is taken as it is. The bundle format is still 10, so
nothing marks a bundle as made before 0.94 otherwise.

Read literally, the note asks every extension author and every pipeline to rebuild, and
leaves operators expecting refusals that will not happen.

## Checked against the code (2026-12-07)

- **As described.** `oldLayoutProblems` (`extension-shape.ts`) lists the folders of
  `OLD_LAYOUT_FOLDERS` (`packages/core/src/old-layout.ts`) that exist and are not empty,
  and `load.ts` filters `manifest.carries` through `oldLayoutFolder`. Neither reads a
  version.
- **One more refusal is by version:** a bundle whose `formatVersion` is below
  `OLDEST_BUNDLE_FORMAT_VERSION` is refused whatever it carries (`TEMPLATES_CARRIED`,
  `OLD_LAYOUT` in `load.ts`). The notes should keep the two apart.
- **There is no `docs/upgrading.md`.** The text to correct is the 0.94.0 upgrade notes in
  `docs/release-notes.md`; `docs/bundles.md` and `docs/extensions.md` are where a
  refusal is described.

## Acceptance criteria

- [x] The next release's notes carry a correction to the 0.94.0 upgrade notes, under
      "Upgrade notes" in `## Unreleased`; the 0.94.0 section is left as published. The
      correction, `docs/bundles.md` and `docs/extensions.md` say a bundle or extension is
      refused only where it carries one of the old folders, list them, and say what is
      taken unchanged.
- [x] They keep the two refusals apart: by path (any package carrying an old folder) and by
      format (a bundle of format 9 or older, made by 0.92 or earlier, whatever it carries).
- [x] `crombolo extension check` and a bundle check on a 0.93-made package that carries
      none of them pass, and a test holds it.
- [x] Where a package is refused, the message names the release that reads it and the
      command that rebuilds it, as it does now.

## Decision (2026-12-07)

- **The 0.94.0 section stays as published; the next release corrects it.** The release
  notes are a record of what each release said, so the correction is a bullet in the next
  release's upgrade notes, with the exact rule. Rejected: rewriting the 0.94.0 bullet in
  place, with or without a note in the next release.

## Plan

1. **Release notes:** under `## Unreleased`, an "Upgrade notes" bullet correcting 0.94.0's
   "Extensions and bundles made before this release are refused (521)": a bundle,
   change or extension is refused only where it carries one of `components/pages/`,
   `components/blocks/`, `components/compositions/`, `schema/data-types/`,
   `schema/media-types/`, `schema/member-types/`, `schema/forms/` or `schema/workflows/`;
   one of server code only, or of content only, made with 0.93 is taken as it is; a
   bundle of format 9 or older is refused by its format whatever it carries (505).
2. **`docs/bundles.md`:** beside "Older bundle files are refused" (the format paragraph),
   the refusal by path, with the folders listed from `OLD_LAYOUT_FOLDERS` and what each
   is now.
3. **`docs/extensions.md`:** the same rule for an extension, where install and
   `crombolo extension check` are described.
4. **Tests** (`tests/upgrade-layout.test.ts`, beside "a bundle is refused, naming its
   files" and "an extension is refused, naming its folders"): a format 10 bundle made as
   0.93 made it, carrying content and `schema/` only, loads; an extension of server code
   only, and one with an empty `components/pages/`, pass `extensionPackageProblems` (`extension-shape.ts`).
5. **The messages** stay as they are (`OLD_LAYOUT_BUNDLE_MESSAGE`, `TEMPLATES_CARRIED`):
   each already names the release and the command that rebuilds the package.

## Implementation

- `docs/release-notes.md`, `## Unreleased`, "Upgrade notes": the correction, with the eight
  folders, what is taken unchanged, and the refusal by format kept apart.
- `docs/bundles.md`, beside the format paragraph: the refusal by path, the folders and where
  each one's definitions are now. `docs/extensions.md`, "Made before 0.94": the same rule
  for an extension.
- `tests/upgrade-layout.test.ts`, "what arrives in the old layout": a format 10 bundle
  carrying `schema/` and `components/content-types/` only loads without an old-layout
  problem; an extension of server code only, and one with an empty `components/pages/`,
  pass `extensionPackageProblems`.
- No code changed: the refusals already worked by path, and their messages already name
  the release and the command that rebuilds a package.

## Notes

Found while checking which extensions on upgraded sites would need a 0.94 build.
