# 1267 — A site whose signing key can't be opened says so, and has a command for each way out

**Epic:** Q — A site from the command line · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1264

## Story

As someone who runs a site whose signing key was sealed with another site's secret, I want to be told what is wrong and given a command that mends it, so that my site can make files that other sites take again.

## Context

Until 1264, a command given another site's folder used the secret key of the folder it was run in. What it sealed on the named site can't be opened there. A site can come to the same by having its `CROMBOLO_SECRET_KEY` changed.

By this fault it happens only where the command did reach the named site: on SQLite with the default file, or one named by a relative path. On Postgres the command never reached that site's database (1264).

**Tried on v0.117.1.** On SQLite the site was hit by one `pull --from`. On Postgres its key was sealed by a command given the other secret, and the ways out did the same; a delivery was seen on SQLite alone.

- `site key` and `site export` fail with "Unsupported state or unable to authenticate data". `status` and `health` don't name it, and `keys trusted` leaves the site's own key out without a word.
- The other secret lent to one command opens the key for that command. A file exported so is taken by a site that trusts this one. Nothing seals the key again under the site's own secret.
- With the key's row removed by hand, the next need makes a new key. A site that trusted the old one refuses new files until it is given the new key, and still takes files signed before.
- **A webhook's typed header:** each delivery fails, saying the secret key "is not set on this server", which is false. `webhooks update --secret-header` is refused with the same words, though a new value would replace the old. Removing the webhook and adding it again works.
- **An extension's secret setting** shows as set. Typed again, it is right.
- **The e-mail key:** the mail is sent with no key, and the command says that it is on its way.

## Plan

1. **One list of what can't be opened here**: the signing key, webhook headers, extensions' secret settings, the e-mail key, two-factor secrets, a sign-in provider's client secret and shop customers' tokens. It is a function of the rows read and the site's secret. Each entry has what it is, its name, and what to do about it.
2. `site key` on such a site says what is wrong and both ways out. `status`, `health` and `upgrade check` name what the list holds.
3. **The secret it was sealed with, given once** and read from stdin or a variable, never an argument: the key is opened with it and sealed again with the site's own. The key and everybody's trust stay as they are. The better way whenever the other secret is known.
4. **A new key made**, asked first. It says who must trust it again: the profiles and linked workspaces this site knows, with the command for each, and plainly that others may trust this site without it knowing. A site isn't told who trusts it.
5. **A webhook** says the true reason at a delivery and at a change, and a header typed in replaces one that can't be opened.
6. **A mail whose key can't be opened fails** in words, whichever command or screen sends it, and `health` says so.

The names of the two commands are settled with the back office's side of each, as the pairs of operations ask. Sealing the other kinds again in one go is story 1270.

## Acceptance criteria

- [ ] A hit site is told what is wrong, in words and with the command to run, by `site key`, `site export`, `health`, `status` and `upgrade check`.
- [ ] With the other secret, the key is sealed again: `site key` shows the same key as before, and a site that trusts it takes a new file.
- [ ] A new key is made only after asking, and what must trust it again is said.
- [ ] A wrong secret given changes nothing.
- [ ] `webhooks update --secret-header` replaces a header that can't be opened. A delivery that meets one says the true reason.
- [ ] A mail that would go without its key isn't sent, and the command fails saying why.
- [ ] What can't be opened is listed by kind and name, for every kind above.
- [ ] Each operation is in the pairs of operations or says why not.
- [ ] Tried on SQLite and Postgres.
