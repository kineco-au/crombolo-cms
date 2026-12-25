# 821 — The server takes less memory to load

**Epic:** M — Running at scale · **Priority:** should · **Size:** S · **Release:** 0.112.0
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

Taken as a default, not asked: each stays loaded once it has been used.

## Plan

`server.ts` needs one small thing of `@crombolo/mcp` as it starts, `setsAllowed`: it moves to where it brings nothing with
it. The rest is loaded by the first request, install or stylesheet that needs it.

## Acceptance criteria

- [ ] In the 512 MB container, a quiet site that uses none of the three holds at least 15 MB less, and the test's budgets
      are lowered to match.
- [ ] A server that has started has loaded none of them, held by a test.
- [ ] The assistant, a Tailwind site's styles and signature checks work as they did, the first use included, and two first
      uses at once.
- [ ] One that cannot be loaded fails the request that needed it, not the server.
- [ ] No command: it adds no operation. Release notes.
