# 718 — `crombolo restart` fits a small instance

**Epic:** M — Running at scale · **Priority:** should · **Size:** S · **Release:** next after 0.107
**Depends on:** 698, 699

## Story

As whoever runs a site on a small instance, I want `crombolo restart` to restart it there, so that
installing an extension or new code does not get the site killed.

## Context

Found building story `698`, 2026-12-21. A restart starts the new server beside the one serving, and
stops the old one once the new one is up, so no request is missed. For that moment there are two
servers. On 512 MB they fit just after a start (up to 459 MB held), but not once the site has been
used: the system killed it. `docs/operations.md` says to stop and start such a site instead.

## Decided

Maintainer, 2026-12-21: on a small instance **the old server is stopped first, then the new one is
started**. The site is down for about two seconds.

Taken as defaults, not asked:

- **Small is 1 GB or less,** the line story `698` sizes the server's heap by. Larger instances, and
  machines with no limit, restart as they do now.
- **The old server finishes what it has in hand** before it stops, as it does on a stop.
- **A new server that does not start** leaves nothing serving: `crombolo start` exits with its code and
  says why, so whatever runs the site starts it again, and `crombolo restart` says the site is
  stopped, not that the old server is still running.
- **Every way of restarting follows it:** the command here and with `--profile`, a `SIGHUP`, and an
  install that restarts the site. Whoever asked over the server that stops still hears how it went.

## Acceptance criteria

- [ ] At 1 GB or less there is never more than one server running; the new one serves on the same port.
- [ ] A request in hand when the restart is asked for is answered.
- [ ] A new server that fails to start ends `crombolo start`, and the command, the log and
      `restart.json` say the site is stopped and why.
- [ ] `crombolo restart --profile` reports the outcome though the server it asked has gone.
- [ ] Above 1 GB, and with no limit, nothing changes.
- [ ] The 512 MB load test restarts the used site with `crombolo restart`, within its budget.
- [ ] Unit and integration tests; the command's help, `docs/operations.md` and the release notes no
      longer say to stop and start instead.
