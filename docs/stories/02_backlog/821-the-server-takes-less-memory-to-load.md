# 821 — The server takes less memory to load

**Epic:** M — Running at scale · **Priority:** should · **Size:** L · **Release:** 0.112.0
**Depends on:** 698

## Story

As whoever runs a site on a small instance, I want the server to take less memory before it does anything, so that
there is more for the site.

## Context

The packages are published as TypeScript, which the runtime reads and translates at every start. Story `698` saw a start
take some 100 MB more than it keeps, and left publishing them built untried.

Tried 2026-12-25 on a Mac (arm64), loading the server and nothing else, three times each:

| The server's code | Memory of its own | Most resident |
| --- | --- | --- |
| as published, 1,715 modules | 152 to 161 MB | 172 to 180 MB |
| built into one file, 8.9 MB | 119 to 120 MB | 139 to 154 MB |

Only the loading was tried, not running from it. It has to be measured in the 512 MB container before it is believed.

Some code is loaded by every server though few use it. Loaded alone, each also counting what it shares with the rest:
checking package signatures 15 to 20 MB, Tailwind 10 to 20 MB, the assistant's tools (`@crombolo/mcp`) not measured.
Telemetry's exporters are already loaded only when asked for.

## To decide

1. **Build what is published (recommended):** the largest saving, for every start and every process. Each package is built
   on its own, so that a site and its extensions still share one copy of each. To settle: source maps, so that an error
   names the line in the source, and what reads the packages' source today (templates, types, `docs`).
2. **Load rarely used parts when first needed only:** smaller and safer. The first use of each is slower.

They can both be done; 2 is less worth having after 1.

## Acceptance criteria

- [ ] In the 512 MB container, a quiet site holds at least 25 MB less, and the test's budgets are lowered to match.
- [ ] A site and its extensions share one copy of each package.
- [ ] An error's stack names the source file and line.
- [ ] A site's types and its editor's completions are as they were.
- [ ] The server starts at least as fast.
- [ ] A release beside the one before it runs (`beside`), and the packaging tests pass.
- [ ] No command: it adds no operation. `docs/development.md`, `docs/packaging-and-upgrades.md`, release notes.
