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

- [x] An import whose options header isn't JSON, or isn't an object, is answered 400 and nothing is imported, on SQLite and Postgres.
- [x] A header that is right does what it did: a check changes nothing and an import imports.
- [x] Every route that reads the header refuses the same way: each is listed here.
- [x] `docs/remote-protocol.md` says what is answered, and the release notes have it.

## Implementation

**The routes that read the header,** found by searching for its name:

| Route | Before |
| --- | --- |
| `PUT …/bundles` (`site apply`, `site import`, `site deploy`) | Carried out as an import with no options, whatever couldn't be read |
| `POST …/members-file/import` | Refused what wasn't JSON. A list, a text or `true` was carried out as an import |
| `POST …/users-file/import` | The same |

`null` was a server error on all three.

**One reading for all three:** `importOptions` (`packages/server/src/import-options.ts`) answers what was asked, or why it can't be read. Each route answers 400 `bad-options`, with the words the members file had where the header isn't JSON, and “Crombolo-Options is not a JSON object” where it is JSON of another kind. No header at all still means no options, as documented.

**Tests** (`tests/remote-import-options.test.ts`): `importOptions` by a table; seven headers that can't be read on each route, failing first on all seven for a bundle and four for each people file; a check and then an import on each. The command line's `--dry-run` for `site apply`, `members import` and `users import` was right already: the test reads the header as it arrives, with a letter outside ASCII in the workspace's name.

The routes are tried on a site that uses the run's database, and the test checks that it does: 35 pass on SQLite and on Postgres. The three commands reach that site by its address.

No operation is added, so there is no new command and no new pair of operations.
