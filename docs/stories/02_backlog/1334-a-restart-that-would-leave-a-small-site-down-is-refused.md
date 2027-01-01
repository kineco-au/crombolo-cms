# 1334 — A restart that would leave a small site down is refused

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** 0.119.0
**Depends on:** 1285, 1328

## Story

As whoever looks after a small site, I want a restart to be refused when the site wouldn't come up again, with what is wrong, so that the site stays up while I put it right.

## Context

Decided by the maintainer on 2027-01-01, in two parts: a restart is refused while a route needs a package that can't be installed, and, on a site with 1 GB of memory or less, while a type file is broken. Both can be forced. Until then the first answer a person got was a site that was down.

**What `1328` measured,** on a real site whose package can't be installed:

| What needs the package | The server that was running | One that starts |
| --- | --- | --- |
| Nothing | Serves | Starts and serves |
| A page's own code | Takes the new code, and that page answers 500 | Starts, and that page answers 500 |
| A route | Keeps the code it had, and serves | Doesn't come up: it answers 503 and tries again |

**Which sites it reaches.** Read in the code (`supervise.ts`, `bootForRestart` in `serve.ts`) and, for a route's package, run on a real site on 2027-01-01 (`tests/integration/restart.integration.ts`). A broken type file was only read.

- **With more than 1 GB,** a restart starts the new server beside the old one. That one is started in a way of its own: it boots before it listens, answers no 503 and doesn't try again. If it fails, it is stopped, the old server goes on, and `crombolo restart` says so with the last lines the new one wrote. Those name the file. So they are meant to be safe with no check.
  - **They are not yet.** In the run the old server was still there and `/health` answered 200, but the home page answered 404. As a server starts it empties the folder that the components are drawn from (`prepare`, `snapshots.ts`), which the old server is still drawing from. `386` mended that for commands run beside a site, and a restart's new server isn't told that it is beside one. This is a fault of its own, to be mended where it is: a check here would only hide it.
  - A broken type file stops the new server before it gets that far (`core.ts`), so the old one should go on whole.
- **With 1 GB or less** (`stopsFirst`, story `718`), the old server stops first. If the new one fails, nothing serves, `crombolo start` exits, and whatever runs the site starts it again, into the 503.

So the check is for small sites only, once that fault is mended.

**What there is today.** Nothing looks before the old server is stopped. The one check there is belongs to `crombolo site deploy`, which doesn't restart a site whose packages aren't installed.

**The ways to restart:**

- `crombolo restart` in the site's folder, which sends SIGHUP to `crombolo start`. So does anybody else's SIGHUP.
- `crombolo restart --profile`, and a deploy, which ask the hosted site (`POST environments/<env>/restart`). Its server asks the `crombolo start` it runs under.
- The back office has no way to restart a site.
- A site short of memory stops by itself, to be started again (`memory-watch.ts`). See the question below.
- A container or a machine that restarts by itself has no running server left to protect, and no check can help there.

## Plan

1. **One check,** asked of the server that is running, just before it would be stopped, and only where there is no room for two. It has the database and the settings, and loads nothing twice. The `crombolo start` above it loads nothing of the site (`supervise.ts`), so it asks and is answered.
   - **Type files:** `nextStart` (`schema.ts`), which *Health Check* and `crombolo health` use, so that all name the same files.
   - **A route's package:** the routes read as a start reads them (`loadRoutes`). A package that has been installed since the server last looked must not refuse.
2. What to do is a function of what was read, with a table of cases: refuse, and with what, or go on.
3. **The refusal** comes before anything is stopped. It names the file and what is wrong with it, and for a route the package and the file that imports it. The site stays up. A hosted site answers it as a refusal and not as a failed restart.
4. **Forcing it:** `crombolo restart --force`, here and with `--profile`. A signal carries no word with it, so how the command says it to `crombolo start` is to be settled. A plain SIGHUP is checked too, and what it refused is in the log and in `.crombolo/restart.json`.
5. **A page's import refuses nothing,** as the page fails on the running server too. `1335` changes that reason: see its questions.
6. **If the check itself fails,** or the server doesn't answer it in time, the restart goes on as now. A server that is stuck is a reason to restart.
7. **A larger site** keeps what it has. Where its reason is hard to read, it is said in the same words.

## To be decided

**A small site that is short of memory stops by itself, and would be down afterwards for the same reasons.** Nobody asked for that restart, so nobody can force it.

- **A.** It makes the same check, and goes on serving, short of memory, with the reason in the log and in *Health Check*. It may then be killed by its host, which leaves it no worse off.
- **B.** It stays as it is, and the site can go down by itself while a type file is broken.

## Acceptance criteria

- [ ] On 1 GB or less, `crombolo restart` is refused while a route imports a package that isn't installed. It names the package and the file, and the site answers 200 throughout.
- [ ] The same while a type file is broken, naming the files that *Health Check* names, in its words.
- [ ] An action and middleware that import such a package are tried first. Each is refused in the same way only if it stops a start as a route does, and the doc says what was seen.
- [ ] `--force` restarts all the same, here and on a hosted site.
- [ ] A page's import, and a site with nothing wrong, refuse nothing. Nor does a package that has been installed since.
- [ ] A larger site isn't checked: a test shows the old server serving after a failed restart, for a route's package and for a broken type file, with the file named and its pages answering 200.
- [ ] A check that fails or takes too long doesn't stop the restart.
- [ ] Real restarts are tested on both sizes, and a hosted site's.
- [ ] `docs/operations.md` ("Restarting"), `docs/remote-protocol.md`, the command's reference and the release notes say it. The words are provisional until the maintainer has approved them.
