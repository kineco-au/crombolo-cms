# 884 — A site says when something goes wrong

**Epic:** M — Running at scale · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** —

## Story

As someone who looks after a site, I want to be told when something goes wrong and when it is right again, so that I needn't open Settings to find out.

## Context

Asked for by the maintainer, 2026-12-26, for Slack (`885`, now 0.120.0). The maintainer said on 2026-12-30 that this one stays in 0.119.0.

**Checked against the code,** 2026-12-31, read and not run.

- **The premise holds.** The health checks (`packages/server/src/adapters/health.ts`) run only when somebody opens them or runs `crombolo health`. Webhooks hear a server short of memory, and a scheduled workspace or release that can't be published. Nothing is raised for a failed check, a webhook delivery given up on, or a background job that failed for good.
- **A page's own scheduled publish is no more.** The first version found that a refused one is said nowhere. `1122` took pages' times away in 0.118.0, and each became a scheduled change, which raises `WorkspaceCannotPublish` and `WorkspaceNotPublished`. **So `Crombolo.ScheduleFailed` is dropped from this story.**
- **Where things fail for good:** a job in `JobRepository.fail` with no time to try again, and in `releaseStale` where its server stopped on the last try (`packages/data/src/repositories/jobs.ts`); a delivery in the same two of `webhooks.ts`, and in `failCodeless`; an event in `content-events.ts`.

**Decided** (2026-12-27):

- A message says the check's own sentence, without the raw error, which can hold a server's address. It names at most five items, then how many more.
- On the first look after an upgrade, errors are raised and warnings only recorded. A recorded warning is raised if it becomes an error, or when it is put right.

## What it waits for

Nothing. `883` adds to the same list of events (`webhook-events.ts`) and `1099` to the same check, so they are merged with care and not in any order.

## To decide

**Who is told, and how.**

| | Means for whoever looks after a site | For | Against |
|---|---|---|---|
| **A, webhooks and the site's own code, nothing until one is made** (recommended) | They make a webhook and choose *Health Changed*, *Job Failed* or *Delivery Failed*. A chat or paging service that takes webhooks shows it, and site code can send it anywhere. Until then nothing is sent, and the site looks all the same | Nobody gets a message they didn't ask for. The least to build. `885` puts Slack on top | Somebody who never opens Webhooks is never told |
| **B, that, and an e-mail to those who ask** | As A, and each person with the Settings section can tick *E-mail me when something goes wrong* in their profile. Off until ticked | The simplest way to be told, for most people | A new choice in the profile, words for the e-mails, one e-mail for many problems, and nothing at all where the e-mail is what's broken. About as much again to build |
| **C, that, on for every administrator** | As B, ticked from the start | Everyone is told | Every administrator of every upgraded site gets e-mails nobody asked for |

B's e-mail is better as a story of its own, beside `885`, as both sit on what this one raises.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

**What is told**

| Event | When | Says |
|---|---|---|
| `Crombolo.HealthChanged` | A check goes to a warning or an error, or is right again, and was so twice running | The check, its state before and now, its own sentence, at most five names |
| `Crombolo.JobFailed` | A background job has failed for good | Which job, when, how many tries |
| `Crombolo.DeliveryFailed` | A webhook delivery was given up on | Which webhook, which event, how many tries |

**Off by default:** all three, as any webhook event is until a webhook chooses it. The looking is always on, so that the first webhook made hears of the next change and not of all there was.

Each step is a commit, with its failing test first.

1. **Jobs and deliveries,** with no migration for them. `fail`, `releaseStale` and `failCodeless` answer which rows failed for good, and the caller raises the event in the same transaction, through `ContentEventRepository.record`, as `site-memory.ts` does. `gathered(failures, lastSaid, now)` is pure: past five of a kind in ten minutes, one event with how many. A failed delivery of any of these three events raises nothing, so a broken webhook doesn't tell itself.
2. **The checks can be run one by one.** `run(name)` runs a group. A `look(checkId)` is taken out of it, and each check says how often it is looked at:

   | How often | Checks |
   |---|---|
   | Every five minutes | Database connection, upgrades, work cut short, servers, outgoing changes, search, e-mail, installing code |
   | Each hour | Media storage, which writes a file each time |
   | Each day | Blocks, member groups, routes and pages, workspaces, approval workflows, site settings, as they read a lot of content |
   | Never | Memory, which has events of its own |

3. **What is kept.** An expand migration for 0.119.0, with the next free number: a table `health_state` with a row for each check (its state, since when, what was last said, what was seen last and when).
4. **What is said.** `healthNews(kept, seen, now, first)` in `packages/server/src/health-news.ts`, pure, with a table of cases: the first look, seen once, seen twice, back within five minutes, a warning that becomes an error, the same error with other names (nothing), a check that is gone.
5. **The look,** a job in `jobs.ts`. One server takes the turn in the database, as `1152`'s timer does, runs what is due, and stores the state and raises the event in one transaction, so that two servers can't both say it. It waits ten minutes after a start or an upgrade, and doesn't look while a site is held for an upgrade.
6. **The sentences.** `spoken(result)` takes the check's message without its raw error: the checks pass the two apart, where today some join them (`failure(error)`).
7. **Heard by** webhooks in the back office and `crombolo webhooks new --event`, by site code and by extensions with the permission to read the site's settings. `docs/webhooks.md` has each payload.

**What may break.** A check that is slow or throws must not stop the others: each has a time limit, and one that fails to answer is an error only the second time. An outgoing-changes check that is an error because the webhook it would tell is broken: said by `DeliveryFailed` alone.

## Acceptance criteria

- [ ] A test shows each first, on SQLite and Postgres.
- [ ] A check that goes to a warning or an error, or back, raises `Crombolo.HealthChanged` once, by one server where several run. One that comes and goes within a few minutes raises nothing.
- [ ] The docs say how often each check is looked at, and a test holds every check to the list.
- [ ] A background job that fails for good raises `Crombolo.JobFailed`, and a delivery given up on `Crombolo.DeliveryFailed`, also where the server at it had stopped. Many at once raise one, with how many. A failed delivery of either raises no other.
- [ ] The first look after an upgrade raises errors and only records warnings.
- [ ] None carries a raw error, a server's address, more than five names, a secret, an answer to a form or a page's text: a test puts a word in each and looks for it.
- [ ] Nothing is sent by a site whose webhooks choose none of the three.
- [ ] A webhook can hear each, in the back office and with `crombolo webhooks`, here and with `--profile`. No new command.
- [ ] An upgrade, a restart and a server that leaves on purpose raise nothing by themselves.
- [ ] A 0.118.0 server beside this one passes over the new events and stores no state.
- [ ] No operation on content is added, so nothing joins the pairs and sequences of `938`.
- [ ] The migration is undone in every test that rewinds.
- [ ] `docs/webhooks.md`, `docs/diagnostics.md` and the release notes say it, and that a site that is down can't say so: that needs something watching from outside. They say too that an extension that didn't start is seen only by the server that looks.

## Design

None under A: the three events join a list that is there. With B, *A design board is drawn and approved before the build*, of the choice in the profile and the e-mail.

## Size

L as it says, nearer M now that the scheduled publish is out.
