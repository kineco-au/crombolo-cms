# 1210 — A remote import whose options can’t be read is refused

**Epic:** K — Moving content · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As somebody who checks an import on a hosted site before making it, I want a request whose options can’t be read to be refused, so that a check is never carried out as an import.

## Context

Found 2026-12-31 while the long functions were read for [`decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), and read again in the code by a second reader. Not run: the first step is a test that fails.

`applyOptions` in `packages/server/src/remote.ts` (near 1286) reads the `Crombolo-Options` header of a remote import. Where the header isn't JSON it answers as if there were none. One of the options is that the request is a check and changes nothing, so a request sent as a check with a header that was cut short or mangled on the way is imported.

`remote-members-file.ts` answers 400 for the same header.

## Plan

1. A test through the remote protocol: an import with `Crombolo-Options` that isn't JSON, and one that is JSON and not an object, is answered 400 and changes nothing.
2. `applyOptions` refuses both, with the words `remote-members-file.ts` has; every caller of it is found and answers the same.
3. The command line never sends such a header; a test holds what it sends for `--dry-run`.

No operation is added.

## Acceptance criteria

- [ ] An import whose options header isn't JSON, or isn't an object, is answered 400 and nothing is imported, on SQLite and Postgres.
- [ ] A header that is right does what it did: a check changes nothing and an import imports.
- [ ] Every route that reads the header refuses the same way: each is listed here.
- [ ] `docs/remote-protocol.md` says what is answered, and the release notes have it.
