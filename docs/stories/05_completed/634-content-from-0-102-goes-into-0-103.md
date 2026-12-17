# 634 — Content exported before data types took Umbraco 19's settings can still be imported

**Epic:** K — Moving content · **Priority:** must · **Size:** S
**Depends on:** 630

## Story

As someone moving content between sites, I want a bundle exported by 0.102 to go into a 0.103 site, so
that upgrading one of them does not stop me.

## Context

Story `630` gave a data type of one value an editor of its own: `Umbraco.MediaPicker3` with `multiple`
off is now `Umbraco.MediaPicker.Single`. A bundle names the editor each value was written with, and
`checkBundle` (`packages/transfer/src/check.ts`) compares that name with the property's editor as it
stands. So every label, dropdown, single picture, single link and range slider exported by an earlier
release, or written by a tool that uses Umbraco 18's names, is now `editor-mismatch`, which is blocking
and has no resolution.

The bundle itself says it fits: its peer range is `>=` the release that made it. And the values are
the same in both: `findConverter` already treats the two names as one, through `editorAlias18`.

**Found** by importing a site written with Umbraco 18's editor names into a 0.103 build: 592 findings,
nothing imported.

## Acceptance criteria

- [x] A value whose bundle names the editor a split one came from is not a mismatch, either way round:
      `editorAlias18` of both is compared.
- [x] A value of any other editor is still `editor-mismatch`, blocking.
- [x] `docs/content-transfer.md` says so beside the code.
- [x] Unit tests for both.

## Built

`checkBundle` compares `editorAlias18` of both names, as `findConverter` does.
