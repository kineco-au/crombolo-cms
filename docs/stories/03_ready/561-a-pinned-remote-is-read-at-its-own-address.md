# 561 — A pinned remote is read at its own address

**Epic:** I — Hardening · **Priority:** must · **Size:** S
**Depends on:** 484

## Story

As a developer whose site's remote API is served from another host it names (a hosting
provider that serves many sites' APIs from one place), I want a profile I've pinned to that
host to keep reading my site's own discovery document, so that commands reach my site rather
than the host's own document, which names no site.

## Context

`484` trusts a remote only for its own host, and lets a person confirm once that an address
"answers as" another host, saved as the profile's `answersAs`. That covers an address that
redirects to another host (`example.com` to `www.example.com`): the document is the same
either way.

It doesn't cover a site whose own address answers its discovery document with every address
on another host, which is how a host serving many sites' remote APIs from one origin works:

- `GET https://site.example/.well-known/crombolo-remote` answers 200 with `api`
  `https://api.host/v1/remote/sites/<id>`, `auth` on `https://api.host`, and the site's
  environments.
- Without a pin, `discover()` refuses it (`remote-answers-as`), as 484 means it to.
- With the pin (`profile add … --answers-as api.host`), `discover()` builds its origin from
  the pin and fetches `https://api.host/.well-known/crombolo-remote`: the host's own
  document, which names no site and no environments. Every command then goes to
  `https://api.host/v1/remote`, and `crombolo workspace open … --env studio` answers
  `The remote answered 404`.

So a site like this can't be used from the command line at all on 0.92 and later. Its own
document is never read once pinned, and refused when not pinned.

## Acceptance criteria

- [x] With a pin, discovery is fetched at the profile's own address. A redirect is followed
      only to the profile's origin or the pinned host, as now. Every address in the answer
      must be on the pinned host, as now; an answer mixing hosts is still refused outright.
- [x] A profile pinned for an address that redirects to the pinned host behaves as it does
      today.
- [x] Without a pin nothing changes: an answer naming another host is refused, or put to a
      person at a terminal.
- [x] In CI, the audience is still the trusted origin (the pin's), never a value the remote
      names.
- [x] A test serves a document at one host naming `api` and `auth` on a second, pins the
      second, and runs a remote command that reaches the second host's site address
      (`api`), not its own document.
- [x] The conformance suite runs a remote of that shape, pinned, as well as one serving
      everything on its own origin.

## Decided in planning

- No open decisions; as the criteria say. With a pin, `discover()` fetches
  `<profile's origin>/.well-known/crombolo-remote`; a redirect is followed to the profile's
  origin or the pinned host only; every address in the answer must be on the pinned host
  (one host, never mixed); the CI audience stays the pin's origin. Unpinned is unchanged.
- A profile pinned for an address that redirects to the pinned host reads the same document
  it reads today, by following the redirect.
- Tests: `packages/cli` discovery tests with a two-host fake, and the conformance suite
  (`packages/remote-conformance`) run against a remote of that shape, pinned.

## Built

- `discover()` (`packages/cli/src/remote/client.ts`) reads the document at the profile's own
  address when pinned, follows a redirect only to it or the pinned host, and requires both to
  be HTTPS (bar this machine). Every address must be on the pinned host, as before.
- `runConformance` takes `answersAs`, the host every address is on.
- Tests: `tests/remote-hosts.test.ts` (the many-sites host pinned; redirect to a third host
  refused; mixed refused), `tests/remote-conformance.test.ts` (the suite against a site whose
  own address names the remote on another host, pinned; unpinned fails).
