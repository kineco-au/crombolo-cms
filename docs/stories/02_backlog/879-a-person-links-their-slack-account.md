# 879 — A person links their Slack account

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 870, 878

## Story

As someone who works on a site, I want to link my Slack account to mine, so that what I do in Slack is done as me and nobody else can do it.

## Context

Accepted by the maintainer, 2026-12-26, from [the proposal](../../proposals/slack.md), which has the design, Slack's rules and the alternatives.

A button that approves is as good as a sign-in, so an e-mail address that matches is not enough.

**Decided** (2026-12-26): each person links their own. An administrator can only remove a link.

## Plan

1. **What is kept** (one migration): a Slack account and a person, each once, and the links offered: a hash, the Slack account, and ten minutes.
2. **From Slack:** a press by someone not linked is answered, to them alone, with *Link account* (board 30). It opens the back office at its own page, signed in
   as always, with both accounts named (board 26). The offer is spent when it is answered, either way.
3. **From *Your profile*:** *Link* sends the person to Slack to press *Link account* in a message from the app, so the Slack account is always proved in Slack.
4. **Who is acting** is one function, asked at every press: linked, active, not locked out, their groups as they are now. Nothing is remembered between presses.
5. **Taken away** with the person's account, by *Unlink* on their profile, or by an administrator on their page under Users (board 27).
6. **`crombolo slack link`** prints the address to open and waits; `unlink` takes one's own, or anyone's for an administrator. There is no way to name another
   person when linking, in the command, the API or the protocol.

## Acceptance criteria

- [x] The design is approved: boards 24 to 31, 2026-12-26.
- [ ] From Slack or from *Your profile*, a person links their account, signed in to the back office, after being asked. Both accounts are named.
- [ ] The link offered in Slack works once, for a short time, and only for the Slack account it was given to.
- [ ] Nobody can link someone else's, an administrator included, on any screen, by a command or over the remote protocol.
- [ ] A Slack account is linked to one person, and a person to one Slack account.
- [ ] *Your profile* shows it, and unlinks it. An administrator can unlink anyone's.
- [ ] Someone disabled or deleted on the site can do nothing from Slack from then on.
- [ ] Linking and unlinking are in the audit log.
- [ ] `crombolo slack link` and `unlink`, here and with `--profile`, each run by a test. Linking ends in the browser.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
