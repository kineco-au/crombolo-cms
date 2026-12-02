# 491 — The command line checks an address a remote gives it

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As a developer pulling from a site, I want an address it hands my machine to be used only as a web address somewhere public, so that a hostile site cannot reach my network or run something.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), findings S2026-12-02-12, S2026-12-02-13.

A media link outside the remote's API goes to a bare `fetch` and is stored as that media item (`remote/transfer.ts:150-161`), so the remote can have the developer's machine fetch `http://169.254.169.254/…` or `localhost` and send the answer back at the next push. `approvalUrl` and `verification_uri` go to `open`, `xdg-open` or `cmd /c start` as given (`support/remote.ts:57-70`). The low finding S2026-12-02-23 (an environment id in a file name) is the same kind and is fixed here.

## Decisions (2026-12-02)

- **A media link follows the remote** (asked). On the remote's own host it is always
  taken. Elsewhere, a public remote may give only `https` links to public addresses. A
  remote that is itself on a loopback or private address may also give links to loopback
  and private addresses, over `http` too: the person already pointed the command line at
  their own network. Link-local addresses (`169.254.…`, `fe80:…`), where cloud metadata
  lives, are never fetched, whatever the remote.
- **No redirect is followed** for a link outside the remote's API.
- **A name is looked up before it is fetched,** and every address it gives must pass. The
  fetch then looks the name up again, so a name that changes its answer in between is not
  closed by this; closing it would mean connecting by address, which `fetch` cannot do
  with a certificate checked for the name. Recorded, not fixed.
- **Opening follows the same origin, not `https` alone:** an address is opened only on the
  remote's own origin, which is `https` everywhere but a local remote. Anything else is
  printed and not opened. The story's criterion is reworded for it.

## Plan

1. **`packages/cli/src/remote/addresses.ts`** (new): what kind of address a host is
   (loopback, private, link-local, public; IPv4, IPv6 and IPv4-mapped), a lookup that
   returns every address of a name, and `mediaLinkProblem(link, remote)` on the rule above.
2. **Media** (`remote/transfer.ts`): a link is "through the API" only when it is on the
   API's origin and under its path, not by a bare prefix. Any other link is checked,
   fetched with `redirect: 'manual'`, and a refused or redirected one fails that item with
   its reason, which the pull reports.
3. **Opening** (`support/remote.ts`): `openInBrowser(url, remote, disabled)` opens only an
   address on the remote's origin, re-serialised; `approvalUrl` and `verification_uri` go
   through it. The address is printed either way.
4. **Environment id** (`support/site-copy.ts`, finding 23): refused unless a plain name
   (letters, digits, `-`, `_`, `.`, not starting with a dot) where discovery is read, so
   every later use has one.
5. **Tests:** a public remote's link to `http:`, to `169.254.169.254`, to `localhost`, to a
   private address, to a name resolving to one, and one that redirects: each that item
   failing, nothing stored; a public `https` link stored; a local remote's local link
   stored and its link-local one not; a link with the API's address as a prefix of another
   host sent no sign-in; an address off the remote's origin, and a `file:` one, printed and
   not opened; an environment id with a slash refused.
6. **Docs:** `remote-protocol.md` (media links, what a client opens), release notes under
   Security with an upgrade note for presigned links over `http`, the scan report
   (findings 12, 13 and 23).

No server change, no migration: the SQLite suite.

## Acceptance criteria

- [x] A public remote's media link is fetched only over https from a public address; a local remote's may be local; a link-local address is never fetched; no redirect is followed; a refused one is reported as that item failing.
- [x] Only an address on the remote's own origin is opened; anything else is printed, not opened.
- [x] An environment id is refused unless it is a plain name.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## What was built (2026-12-02)

- **`packages/cli/src/remote/addresses.ts`:** `addressKind` (loopback, private,
  link-local, public; IPv4, IPv6, IPv4-mapped and NAT64), `mediaLinkProblem` on the rule
  decided, `isUnder` (an API's origin and path) and `openable`.
- **Media** (`remote/transfer.ts`): the sign-in goes only to a link under the API; any
  other is checked, fetched with `redirect: 'manual'`, and a refused or redirected one
  fails that file with its reason (`problems`), which the copy prints.
- **Opening** (`support/remote.ts`): `openInBrowser(url, remote, disabled)`; the login
  and the push's approval pass the remote they asked.
- **Environment id** (`remote/client.ts`, `plainEnvironmentId`): refused where discovery
  is read (`remote-bad-environment`), so every later use has a plain name.
- **Tests:** `tests/remote-addresses.test.ts`.
- **Docs:** `remote-protocol.md`, release notes with two upgrade notes, the scan report
  (findings 12, 13 and 23).

## Left as recorded

- A name is looked up before the fetch and again by it, so one that changes its answer
  in between is not caught.
- `openInBrowser` is exported to plugins, and its arguments changed.
