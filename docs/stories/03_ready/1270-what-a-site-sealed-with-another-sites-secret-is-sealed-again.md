# 1270 — What a site sealed with another site's secret is sealed again under its own, in one go

**Epic:** Q — A site from the command line · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1267

## Story

As someone who runs a site where several things were sealed with another secret, I want them all sealed again under the site's own with one command, so that I don't have to find each value and type it again.

## Context

Story 1267 lists everything on a site that its secret key can't open, and seals the signing key again when it is given the other secret. The rest must still be typed again one by one. For some of it nobody can: a person's two-factor secret is known to their phone alone, and a shop customer's tokens to the shop.

## Plan

The command of 1267 that takes the other secret seals again everything on its list that the secret opens:

- the signing key, as already done;
- webhooks' typed headers;
- extensions' secret settings;
- the e-mail key;
- two-factor secrets;
- a sign-in provider's client secret, set in Settings;
- shop customers' tokens.

What the given secret doesn't open is left as it was and named, as a site may have been hit from more than one folder. All of it is one transaction.

**Left out,** as each lasts only as long as the work it belongs to, and is made again by doing that work again: jobs that wait with a file's passphrase, sends under way, forms half filled in, an extension's install under way, and the rows an import leaves to finish.

## Acceptance criteria

- [ ] Each kind above, sealed with another secret, works again after one command: a delivery carries its header, a mail its key, and a person signs in with their code.
- [ ] What opens with the site's own secret already isn't changed.
- [ ] What neither secret opens is named and left as it was.
- [ ] Stopped halfway, nothing is changed.
- [ ] Tried on SQLite and Postgres.
