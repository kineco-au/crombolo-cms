# 845 — Media is imported to and exported from a remote site

**Epic:** Q — A site from the command line · **Priority:** could · **Size:** M · **Release:** 0.115.0
**Depends on:** 581

## Story

As someone with a folder of photos, I want to import them straight to a site elsewhere, and to export its library, so
that I need no local copy of the site.

## Context

`crombolo media list`, `find`, `show` and `update` take `--profile`. `import` and `export` work only where the site is.
**Decided** (2026-12-26): both take it.

## Acceptance criteria

- [x] `crombolo media import <path> --profile <name>` makes folders and items as it does here, with `--under`, `--name`,
      `--alt`, `--focal`, `--culture` and `--dry-run`, and files named for a language.
- [x] Run again after a stop, what arrived is skipped by its bytes, without sending the file again.
- [x] Files are sent one at a time and never held whole, within the site's upload limit; one over it is named and the rest go on.
- [x] Where Main takes changes only from a workspace, or a workflow covers media, it goes into a workspace, as the media
      commands do.
- [x] `crombolo media export --profile <name> --out <dir>` writes the same tree as it does here, `--culture` included, and
      goes on from where it stopped.
- [x] Protected media is exported only for someone who may open it.
- [x] The person's rights and media start folder hold. A site too old refuses before anything is sent.
- [x] `-o json`, refusals and exit codes, each run by a test.
- [x] `docs/remote-protocol.md` says so, with tests on SQLite and Postgres and release notes.

The last criterion waits for the Postgres run in CI; the rest of it is done.

## Implementation

- **One set of rules** for this site and a hosted one: `createMediaImport`, `exportPage` and `exportedFile`
  (`packages/server/src/media-transfer.ts`), through the media operations the back office uses.
- **Routes** (`remote-media-transfer.ts`, capability `media-transfer`): `docs/remote-protocol.md`, "Files in and out of the
  media library". The site is asked about each file by its hash, and sent the bytes only where it needs them.
- **Checks that write nothing:** `checkCreate` and `checkSave` on the media operations, so a dry run and a file not sent yet are
  refused as the write would be.
- **Streams:** a file put in the media store is no longer read whole, S3 and Azure included, nor is an image to measure it. An
  upload the disk does not take now fails its request; it used to be an error nothing caught.
- **An export** (`packages/cli/src/support/media-export.ts`) makes every name plain, numbers those that clash, follows no link or
  redirect, and renames a file into place once it is whole.
- **Choices:** this site's own command line may still put an item where its type is not allowed, as before; a hosted site
  refuses it, as the back office does. `--without-approval` is refused with a hosted site. CI may do neither command.
- **Gaps:** what a file is goes in a request header, so an alternative text of many thousand characters may be refused by the
  server. An export reads Main, not a workspace.
