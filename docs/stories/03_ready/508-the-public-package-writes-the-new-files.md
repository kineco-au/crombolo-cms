# 508 — The public package writes the new files

**Epic:** T — Types and templates · **Priority:** should · **Size:** M
**Depends on:** 496, 499, 502, 503, 504

## Story

As the author of a tool that writes a Crombolo site, I want the public package's writers
to produce the new files, so that what my tool makes still loads.

## Context

The Umbraco converter left this repository in 279 and writes through
`@crombolo/crombolo/transfer` (278). The subpath has a compatibility promise.

## What to build

- **The same exports write TypeScript,** in the new folders, and a scaffolded template is
  typed from its type.
- **A fixture of converter-shaped output** is kept here, so the writers cannot break it
  unnoticed.
- **What changes for a caller** is listed in the release notes.

## Found when planning (2026-12-05)

- **The subpath's writers write TOML, a file at a time:** `writeContentType`,
  `writeDataType`, `writeMediaType`, `writeMemberType`, `writeLanguages`,
  `writeSchemaVersion` and `fileNameFor` from `@crombolo/schema`, and `writeDomainsFile`
  from `@crombolo/server`. A TypeScript definition imports what it names by its file, so
  no one file can be written without knowing where the others are.
- **`scaffoldFiles` writes TOML too:** `schema/schema.toml`, the empty `schema/content-types`
  folder 496 retired, and a Next site's webhook as `schema/webhooks/next-revalidate.toml`.
- **A typed template is written already:** `viewScaffold` and `blockScaffold` in
  `scaffold.ts`, given `beside`, import the type and type the props by it.
- **Content travels as a bundle,** through `writeBundle` and `writeBundlePackage`, not as
  content files; a node's `template` goes with 505's format change, not here.

## Decided when planning (2026-12-05)

- **One writer for the whole site:** `siteFiles(set, options)` returns every file of a
  schema set, `{ path, text }`, in its folder with its imports resolved: page types,
  block types and compositions under `components/`, each with a typed template where
  `options` gives none; data, media and member types, `schema.ts`, `languages.ts`,
  `domains.ts`, user groups, webhooks, forms and workflows under `schema/`. 507's
  converter is built on it, so the public and the internal path cannot drift. Not chosen:
  the same names writing TypeScript, or per-kind writers given the places.
- **The TOML writers are removed, as an exception to the promise:** 508 marks them
  `@deprecated` pointing at `siteFiles`; 509 removes them with the TOML reader, and
  `docs/api.md` records the exception as 0.35's is recorded. In the release they would
  only write a site that does not start.

## Plan

1. **`siteFiles`** in `@crombolo/schema`: the places of every definition worked out from
   the set first (`definitionPath`, each type's `folder`), then each written with
   `printDefinition` or `setupText` against them; a type whose template the caller does
   not give gets `viewScaffold` or `blockScaffold` with `beside`. It refuses a set
   `validateSchemaSet` refuses. Exported from `@crombolo/crombolo/transfer` with its
   options' type.
2. **`scaffoldFiles`** writes `schema/schema.ts`, no `schema/content-types`, and the Next
   webhook as `schema/webhooks/nextRevalidate.ts`.
3. **The old writers** marked `@deprecated`, naming `siteFiles`.
4. **A converter-shaped fixture** in `tests/fixtures/`: a schema set as a converter builds
   one (types with tabs and groups, compositions, block lists, pickers, a media type, a
   member type, two languages, a domain, a form and a workflow) and a small bundle,
   written through the public package alone into a site that `loadSchemaDirectory`
   loads with no problems, that `types check --static` passes, and that applies the
   bundle.
5. **Docs:** `docs/api.md`'s row and its exception, the release note listing what changes
   for a caller, and the API snapshot.

## Not in this story

- The converter's own change, which is made where it lives.
- Removing the TOML writers: `509`.

## Acceptance criteria

- [ ] A site written through the public package loads on the new format.
- [ ] A template it scaffolds passes `types check`.
- [ ] The converter-shaped fixture is written and loaded in the suite.
- [ ] The API snapshot and the release notes show what changed.
