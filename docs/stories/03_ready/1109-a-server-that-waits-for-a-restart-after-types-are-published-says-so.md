# 1109 — A server that waits for a restart after types are published says so

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer who published types from the command line, I want to be told the server needs a restart, so that I don’t wait for a site that says “Try again shortly” and never comes back.

## Context

Found on 2026-12-30 by the trial of `954`, which upgrades a site that has been lived in. Not new in 0.117.0.

After types are published from the command line beside a running server, that server takes no writes until it is restarted. That is meant. But it answers “Try again shortly” (`packages/server/src/staging-unavailable.ts`), and the command says nothing of a restart.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Acceptance criteria

- [ ] A test shows each fault first.
- [ ] The command that leaves a running server waiting for a restart says so as it ends, naming the servers it found, in words and in `-o json`.
- [ ] A server waiting for a restart says that it is, to the back office and to the command line, and not to try again shortly. `crombolo health` and `crombolo status` say it too.
- [ ] A server that is only busy still says to try again shortly.
- [ ] Where `1066` lets a running server take the types without a restart, nothing is said of one.
- [ ] No new `crombolo` command: it mends ones there are. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
