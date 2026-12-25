# 828 — A host says a line about each extension

**Epic:** G — Trusting and extending bundles · **Priority:** could · **Size:** M · **Release:** to be decided
**Depends on:** 824

**Abandoned 2026-12-25** by the maintainer: those who asked for it show what they have to say in a list of their own.

## Story

As someone who manages a site's extensions, I want Installed to show what my host has to say about each one, so that I know where
it stands without leaving the screen.

## Context

Asked for by people who host Crombolo. Story `824` left it out as optional.

With `installsThrough`, the host's words are shown while a job is under way. Once it is done, the host has no way to say anything
lasting, such as "On this site only, not on the live one yet" or "Held at 2.1 by your administrator".

## To decide, when planned

- **Which sites:** those with `installsThrough` alone, or also those with only `installsElsewhere`.
- **Whether the host is told who is looking,** as `requestedBy` tells it for a job. It could then leave out a link that person cannot use.
- **Where the line shows:** in Installed's list or its details, and whether on an installed extension's card in the Marketplace.

A host says that its lines changed with story `829`'s signal. This story does not wait for it: without it, the lines are asked for as
the screen opens and as a job ends, and whichever of the two is built second joins them.

## Acceptance criteria

- [ ] An optional function of the host's handler answers a short line for each installed extension, asked for all of them in one
      call. A handler without it behaves as before.
- [ ] A line may carry one link with its label, under the address rules of `installsElsewhere.url`.
- [ ] The design is approved, and Installed shows the line as drawn, on a phone too.
- [ ] The line is text, never markup, and is cut at a set length.
- [ ] A host that is slow, throws or answers badly neither delays nor breaks the screen: the list shows without the lines.
- [ ] The lines are fresh when the screen opens and after a job ends.
- [ ] `crombolo extension list` gives the line with `--profile`, and in a site's own folder where the host can be asked, `-o json`
      included; it is in the CLI reference and run by a test. The remote protocol carries it, and an older client or site still works.
- [ ] Only those who can see Installed are sent it, and no permission or grant depends on it.
- [ ] It is in the supported API and `docs/bundles.md`, with `docs/remote-protocol.md` and the release notes.
- [ ] Unit tests, those of a slow, failing and malformed answer included.
