# 484 — The command line trusts a remote only for itself

**Epic:** I — Hardening · **Priority:** must · **Size:** M
**Depends on:** —

## Story

As a developer or a CI job working with several sites, I want what one site says about itself to be believed only for that site, so that a compromised staging site cannot borrow my sign-in to production.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), findings S2026-12-02-04, S2026-12-02-05.

`discover()` never checks that `api` and `auth.*` are on the profile's origin (`client.ts:100-140`). The saved sign-in is read by `discovery.api` (`client.ts:266`), so site A naming site B's API gets B's bearer sent to an address A chose, or a push "to A" run on B. In CI the audience of the job's identity token and the address it is posted to both come from discovery (`ci.ts:57-75`), so A can obtain a token B accepts.

The server always answers with every address on its own origin (`remote.ts:274-293`,
`remote-ci.ts:250`), so an honest remote differs from the profile's address only when that
address redirects to another host (`example.com` to `www.example.com`).

## Decisions (2026-12-02)

- **A remote answering as another host is confirmed once, then pinned.** When the address
  in a profile redirects to, or its discovery names, another host, a person at a terminal
  is shown both and asked. A yes is saved in the profile as the host it answers as; from
  then on only that host is taken, and any other answer is refused.
- **Without a terminal it is refused, with the command that sets the pin.** In CI, or any
  run that cannot ask, the command stops, names the host the address answered as, and
  prints the command to run: for a saved profile,
  `crombolo profile add <name> <url> --answers-as <host>`; for `CROMBOLO_PROFILE_URL`, the
  address to set it to instead. A saved pin is the confirmation, so a run without a
  terminal takes a profile that already has one.
- **Every address in one answer is on one host.** `api`, the device, token and exchange
  addresses must share the origin the answer is taken for (the profile's, or its pin's);
  an answer that mixes hosts is refused outright, never offered for confirmation.
- **In CI the audience is that origin,** never a value the remote names.
- **The saved sign-in keeps its key:** `discovery.api`, which is now known to be on the
  trusted origin, so nobody signs in again.
- **Not taken:** refusing every other host with no pin, and guessing which hosts belong
  together (`www.`).

## Plan

1. **Discovery** (`packages/cli/src/remote/client.ts`): `discover(url, { answersAs? })` fetches
   without following a redirect to another origin, and returns the answer only when every
   address in it is on the trusted origin. Otherwise it throws `remote-answers-as` carrying
   the other host (one host throughout), or `remote-mixed-hosts` (refused always).
2. **Profiles** (`packages/cli/src/profiles/profiles-file.ts`): an optional `answersAs` on a
   hosted profile, read and written with the rest; `profile add --answers-as <host>` sets
   it, `profile list` shows it.
3. **Connecting** (`packages/cli/src/support/remote.ts`): on `remote-answers-as`, at a
   terminal, ask with both hosts and save the pin; otherwise refuse with the command above.
   `--yes` does not answer it.
4. **CI** (`packages/cli/src/remote/ci.ts`): the audience asked of the provider is the
   trusted origin; `exchange.audience` is ignored, and an exchange address elsewhere was
   refused in step 1. GitLab's fixed token goes only to that origin.
5. **Tests:** an answer naming another host for `api`, for the token address, and for the
   CI exchange, each refused; mixed hosts refused; a redirect confirmed and pinned, then
   taken silently, then refused when it answers as a third host; no terminal refused with
   the command in the message; a pinned profile taken with no terminal; the CI audience.
6. **Conformance and docs:** the conformance suite checks every discovery address is on the
   remote's origin; `remote-protocol.md` states it; `docs/cli/` (profiles, CI), release
   notes under Security with an upgrade note, the scan report.

No server change, no migration: the SQLite suite and the integration suite.

## Acceptance criteria

- [x] A discovery answer whose addresses are not all on one host is refused, saying which.
- [x] An answer on one other host is put to a person at a terminal once, and the host saved in the profile; after that only it is taken.
- [x] Without a terminal it is refused, naming the host and printing the command that pins it, or the address to use instead; a profile already pinned is taken.
- [x] A redirect to another origin is never followed silently.
- [x] In CI the audience asked for is the trusted origin, never a value from the remote.
- [x] A saved sign-in still works after the upgrade.
- [x] `remote-protocol.md` states that every address in discovery is on the remote's own origin, and the conformance suite checks it.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## What was built (2026-12-02)

- **Discovery** (`packages/cli/src/remote/client.ts`): `discover(url, http, answersAs)` asks
  the one origin trusted, follows no redirect to another, and takes an answer only when
  `api`, the device, token and both exchange addresses are on it. Wholly on one other
  HTTPS host, or redirected there, it throws `RemoteAnswersAs`; partly elsewhere,
  `remote-mixed-hosts`.
- **Profiles:** `answers-as` on a hosted profile (`profiles-file.ts`, `choose.ts`),
  `profile add --answers-as <host>`, shown by `profile list`.
- **Connecting** (`support/remote.ts`): `discoverSite` asks at a terminal and saves the
  host; with nobody to ask it refuses with `pinCommand`'s line, or the address to set for
  `CROMBOLO_PROFILE_URL`. A saved host is never offered a third. `profile add` asks the
  same question, or takes `--answers-as`.
- **CI** (`remote/ci.ts`): the audience is the origin of the answer's `api`, which step one
  made the trusted one.
- **The saved sign-in** keeps its key, `discovery.api`.
- **Conformance:** the discovery check holds every address, and the CI audience, to the
  remote's origin.
- **Tests:** `tests/remote-hosts.test.ts` (each address elsewhere refused; another host and
  a redirect put to a person, nothing asked of the other host; a non-HTTPS one refused;
  yes saved, then taken unasked, then a third host refused; no; nobody to ask, with the
  command; the CI audience); `tests/profiles.test.ts` for the file's wording.
- **Docs:** `remote-protocol.md` (discovery, "Which site a command reaches"), the CLI
  reference and spec regenerated, release notes with upgrade notes, the scan report.
- **A change to the protocol:** `api` on another origin than the discovery document's was
  allowed in words and is now refused.
- **Not covered by a test:** the terminal prompt itself, and `profile add`'s own asking;
  the rule both call is.
- **Left for its own look:** a person's provider token (story 364) is minted for an
  audience the remote's answer names, as CI's was.
