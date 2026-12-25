# 821 — The server takes less memory to load

**Epic:** M — Running at scale · **Priority:** should · **Size:** S · **Release:** 0.113.0
**Depends on:** 698

## Story

As whoever runs a site on a small instance, I want the server to take less memory before it does anything, so that
there is more for the site.

## Context

Some code is loaded by every server though few sites use it. Loading the server and nothing else, on a Mac (arm64),
2026-12-25, three times each, with a part replaced by an empty one:

| Left out | Memory of its own | Most resident |
| --- | --- | --- |
| nothing | 158 to 163 MB | 181 MB |
| Tailwind (`tailwind.ts`) | 152 MB | 171 MB |
| package signatures (`provenance.ts`) | 153 MB | 174 MB |
| the assistant's tools (`@crombolo/mcp`) | 141 MB | 159 MB |
| all three | 137 MB | 155 MB |

It has to be measured in the 512 MB container too. Telemetry's exporters are already loaded only when asked for.

## Decided

Maintainer, 2026-12-25: **load these three when they are first needed.** Not chosen: publishing the packages built. Tried
one file a package, that took 132 MB, about as much saved, but it reverses a choice made on purpose
([`packaging-and-upgrades.md`](../../packaging-and-upgrades.md), "Packages"): the source is what is shipped, so there is
no build step, and types and error lines need nothing more.

Maintainer, 2026-12-25, planning it: **Tailwind is loaded when needed, and no more.** It is on unless a site turns it off
(`styles.tailwind`), and the server builds the stylesheet at every start, so only a site with it off saves its 7 MB or
so. Not chosen: keeping the built stylesheet and reusing it while nothing has changed, which would save an ordinary
site that and about 15 MB more as it starts, but shows old styles if anything it was made from is missed.

Taken as a default, not asked: each stays loaded once it has been used.

## Plan

Planned 2026-12-25. Built just before `819`, as both lower the same test's budgets.

1. **Measure in the 512 MB container,** three runs, each part on its own.
2. **The assistant's tools:** `server.ts` takes `setsAllowed` from `@crombolo/mcp`'s `tools.ts`, which imports nothing, by
   an export of its own. `mcp-endpoint.ts` loads the rest at an agent's first request.
3. **Signatures:** what checks a Sigstore signature moves out of `provenance.ts` to a file of its own. A package signed
   with a key never loads it.
4. **Tailwind:** `tailwind.ts` loads the compiler at the first build or class list.
5. **Upgrading a site's packages while its server runs:** a part loaded later could be the new version's. Try it; where
   the versions differ, the request says the server needs a restart.
6. **Measure again,** lower the budgets, and update `operations.md` and `development.md`.

## Acceptance criteria

- [ ] In the 512 MB container, a quiet site that uses none of the three holds at least 15 MB less, and the test's budgets
      are lowered to match. (Closed at about 12 MB less, all there is to gain from the three; budgets lowered.)
- [x] A server that has started has loaded neither the assistant's tools nor signature checks, nor Tailwind where it is
      off, held by a test.
- [x] The assistant, a Tailwind site's styles and signature checks work as they did, the first use included, and two first
      uses at once.
- [x] One that cannot be loaded fails the request that needed it, not the server, and a signature that could not be
      checked never counts as good.
- [x] No command: it adds no operation. Release notes.

## Implementation

- **`laterPart`** (`packages/server/src/later-part.ts`) loads a part once, for two first uses at once too, and keeps
  it. One that fails is logged and tried again the next time it is asked for.
- **The assistant's tools:** `@crombolo/mcp/tools` is an export of its own, all the server loads as it starts.
  `mcp-endpoint.ts` loads the rest once an agent's token has been accepted; a request without one loads nothing.
- **Signatures:** `sigstore.ts` holds the certificate, the trusted root and the check. Where it cannot be loaded the
  answer is `unchecked`, which every policy refuses, whatever a key's signature beside it says. `sourceOf` is no longer
  exported by `@crombolo/server`; it was never in the supported API.
- **Tailwind:** loaded by the first build or class list. A build that cannot load it is not blamed on the site's
  stylesheet, and the last good one stays.
- **Upgraded under a running server:** the release on disk is compared with the one running, before a part is loaded
  and after. Tried on the 512 MB test's image, its packages replaced by `bun install` with the next version's while the
  server ran. Without the check the old server loaded the new release's code, and the assistant answered `500`. With it,
  the assistant and the class list answer `503`, and a package signed in CI is refused, each saying the server needs a
  restart. The site and back office went on answering. One already loaded goes on working.

### Measured

In the 512 MB container, arm64, 2026-12-25, MB held by a quiet site (20 seconds after a restart and one page), three
starts each:

| Left out | Tailwind off | Tailwind on |
| --- | --- | --- |
| nothing | 154, 155, 158 | 167, 169, 164 |
| the assistant's tools | 145, 143, 145 | 156, 157, 160 |
| signatures | 155, 155, 156 | 169, 166, 164 |
| Tailwind | 151, 155, 154 | — |
| all three | 142, 143, 142 | — |
| **as built** | **144, 144, 142** | **154, 155, 154** |

- **12 MB less, not 15,** with Tailwind off or on, so the first criterion is not met. It is all that leaving the three
  out gives there. The Mac's 26 MB does not carry over: `crombolo start` sizes the heap for a small instance, so it
  collects more often, and the signature checks cost nothing that shows.
- **The 512 MB test,** three runs before and six after, is in `docs/testing.md`. The back office step holds 24 MB less
  at its most, a restart 14, serving pages 13; the first start and the import 3 less and 3 more, within what varies.
- **Budgets lowered** where the test's rule gives less than it was: held for the back office (445 to 430), a
  workspace's page (395 to 390) and `crombolo restart` (490 to 435); the server's resident memory for the first start
  and the back office; its heap for the back office and the cache rebuild. The others would have gone up, or come from
  CI's slower runners, and are as they were.
